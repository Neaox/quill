import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'

import type { Clock } from '@quill/application'
import { BRAND } from '@quill/brand'
import { DEFAULT_REF } from '@quill/content-store/internal'

import {
  BACKUP_FORMAT,
  BLOB_LIST_FILE,
  DATABASE_FILE,
  exists,
  MANIFEST_FILE,
  sha256OfFile,
  type BackedUpFile,
  type BackupManifest,
  type BlobsSection,
  type ContentEntry,
} from './manifest.ts'
import { databaseNameOf, postgresEnvironment, withClient, type RunProgram } from './postgres.ts'

export interface BackupOptions {
  readonly databaseUrl: string
  /** The directory holding one `<workspace id>.git` per workspace. */
  readonly contentPath: string
  /** The blob store: files under `path`, or objects that stay in a bucket. */
  readonly blobs:
    | { readonly driver: 'filesystem'; readonly path: string }
    | { readonly driver: 's3' }
  /** Where the backup directory is made. */
  readonly destination: string
  readonly clock: Clock
  readonly log: (line: string) => void
  /** Runs `pg_dump` and `git`; replaced in tests. */
  readonly run: RunProgram
}

export interface BackupResult {
  readonly directory: string
  readonly manifest: BackupManifest
}

const BLOB_NAME = /^[0-9a-f]{64}$/u
const FAN_OUT = /^[0-9a-f]{2}$/u

/**
 * Writes one backup directory: a PostgreSQL dump, a Git bundle per workspace
 * and the attachments (quill-plan §25, ADR-024). The server keeps running.
 *
 * The order is what makes that safe. The database is dumped first, then the
 * content, then the blobs, so anything the dump refers to is still there when
 * the later steps read, and what they find beyond the dump is a harmless
 * extra. A publish writes its commit, and an upload its blob, before
 * the row that refers to it, and a blob is named by its own hash and never changes.
 *
 * The directory is built as `<name>.partial` and renamed once the manifest is
 * written, so an interrupted run never leaves something that looks complete.
 */
export async function createBackup(options: BackupOptions): Promise<BackupResult> {
  const run = options.run
  const createdAt = options.clock.now().toISOString()
  const name = `${BRAND.slug}-backup-${createdAt.replaceAll(/[-:]/gu, '').replace(/\.\d+Z$/u, 'Z')}`
  const directory = join(options.destination, name)
  const partial = `${directory}.partial`
  if (await exists(directory)) {
    throw new Error(`${directory} already exists: a backup is named for the second it starts`)
  }
  await rm(partial, { recursive: true, force: true })
  await mkdir(partial, { recursive: true })

  try {
    options.log('Dumping the database')
    const database = await dumpDatabase(options.databaseUrl, partial, run)

    options.log('Bundling the content')
    const content = await bundleContent(options.contentPath, partial, run)

    options.log('Collecting the attachments')
    const blobs = await collectBlobs(options, partial)

    const manifest: BackupManifest = { format: BACKUP_FORMAT, createdAt, database, content, blobs }
    await writeFile(join(partial, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`)
    await rename(partial, directory)
    return { directory, manifest }
  } catch (error) {
    await rm(partial, { recursive: true, force: true })
    throw error
  }
}

async function dumpDatabase(
  databaseUrl: string,
  directory: string,
  run: RunProgram,
): Promise<BackupManifest['database']> {
  const environment = postgresEnvironment(databaseUrl)
  const file = join(directory, DATABASE_FILE)
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-acl', `--file=${file}`], environment)
  const serverVersion = await withClient(databaseUrl, async (client) => {
    const result = await client.query<{ server_version: string }>('SHOW server_version')
    return result.rows.map((row) => row.server_version).join('')
  })
  return {
    ...(await describeFile(directory, DATABASE_FILE)),
    name: databaseNameOf(databaseUrl),
    serverVersion,
  }
}

async function bundleContent(
  contentPath: string,
  directory: string,
  run: RunProgram,
): Promise<BackupManifest['content']> {
  const repositories: ContentEntry[] = []
  let empty = 0
  const names = (await exists(contentPath)) ? await readdir(contentPath) : []
  for (const repository of names.filter((entry) => entry.endsWith('.git')).toSorted()) {
    const repositoryPath = join(contentPath, repository)
    // A repository with no commit on the main ref has nothing to bundle.
    const head = (
      await run('git', [
        '-C',
        repositoryPath,
        'for-each-ref',
        '--format=%(objectname)',
        DEFAULT_REF,
      ])
    ).trim()
    if (head === '') {
      empty += 1
      continue
    }
    const file = `content/${repository.replace(/\.git$/u, '')}.bundle`
    await mkdir(join(directory, 'content'), { recursive: true })
    // `--all` carries every ref, so the history a restore reads is complete.
    await run('git', ['-C', repositoryPath, 'bundle', 'create', join(directory, file), '--all'])
    repositories.push({ repository, head, ...(await describeFile(directory, file)) })
  }
  return { repositories, empty }
}

async function collectBlobs(options: BackupOptions, directory: string): Promise<BlobsSection> {
  const listPath = join(directory, BLOB_LIST_FILE)
  const list = createWriteStream(listPath)
  let count = 0
  let bytes = 0
  const record = (sha256: string, size: number): void => {
    count += 1
    bytes += size
    list.write(`${JSON.stringify({ sha256, size })}\n`)
  }
  try {
    if (options.blobs.driver === 'filesystem') {
      for await (const blob of walkBlobs(options.blobs.path)) {
        const target = join(
          directory,
          'blobs',
          blob.sha256.slice(0, 2),
          blob.sha256.slice(2, 4),
          blob.sha256,
        )
        const size = await copyVerified(blob.path, target, blob.sha256)
        record(blob.sha256, size)
      }
    } else {
      await withClient(options.databaseUrl, async (client) => {
        let after = ''
        for (;;) {
          const page = await client.query<{ sha256: string; size: number }>(
            // Every row that names a blob: an attachment, and a reference
            // index's artifact (ADR-065). One object can be named by both.
            `SELECT sha256, max(size) AS size FROM (
                SELECT sha256, size FROM attachments WHERE deleted_at IS NULL
                UNION ALL
                SELECT artifact_hash, artifact_size FROM reference_snapshots
              ) AS referenced
              WHERE sha256 > $1
              GROUP BY sha256 ORDER BY sha256 LIMIT 1000`,
            [after],
          )
          for (const row of page.rows) record(row.sha256, Number(row.size))
          const last = page.rows.at(-1)
          if (last === undefined) return
          after = last.sha256
        }
      })
    }
  } finally {
    await new Promise<void>((resolve) => list.end(resolve))
  }
  return {
    storage: options.blobs.driver === 'filesystem' ? 'copied' : 'external',
    count,
    bytes,
    list: await describeFile(directory, BLOB_LIST_FILE),
  }
}

/** Every blob file under the store's `ab/cd/<sha256>` fan-out, one at a time. */
export async function* walkBlobs(root: string): AsyncGenerator<{ sha256: string; path: string }> {
  const first = (await exists(root)) ? await readdir(root) : []
  for (const a of first.filter((entry) => FAN_OUT.test(entry)).toSorted()) {
    for (const b of (await readdir(join(root, a)))
      .filter((entry) => FAN_OUT.test(entry))
      .toSorted()) {
      for (const sha256 of (await readdir(join(root, a, b)))
        .filter((entry) => BLOB_NAME.test(entry))
        .toSorted()) {
        yield { sha256, path: join(root, a, b, sha256) }
      }
    }
  }
}

/** Copies a blob, hashing as it goes: a file whose bytes do not match its name is a damaged store. */
export async function copyVerified(
  source: string,
  target: string,
  sha256: string,
): Promise<number> {
  await mkdir(dirname(target), { recursive: true })
  const hash = createHash('sha256')
  let size = 0
  const counted = async function* (chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    for await (const chunk of chunks) {
      hash.update(chunk)
      size += chunk.length
      yield chunk
    }
  }
  const temporary = `${target}.partial`
  await pipeline(createReadStream(source), counted, createWriteStream(temporary))
  if (hash.digest('hex') !== sha256) {
    await rm(temporary, { force: true })
    throw new Error(`The attachment ${sha256} does not match its own hash: ${source} is damaged`)
  }
  await rename(temporary, target)
  return size
}

async function describeFile(directory: string, file: string): Promise<BackedUpFile> {
  const path = join(directory, file)
  return { file, sha256: await sha256OfFile(path), size: (await stat(path)).size }
}
