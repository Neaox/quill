import { createReadStream } from 'node:fs'
import { mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { DEFAULT_REF } from '@quill/content-store/internal'

import { copyVerified } from './backup.ts'
import {
  BLOB_LIST_FILE,
  MANIFEST_FILE,
  parseManifest,
  sha256OfFile,
  type BackedUpFile,
  type BackupManifest,
} from './manifest.ts'
import { postgresEnvironment, runProgram, withClient, type RunProgram } from './postgres.ts'

export interface RestoreOptions {
  /** A directory `createBackup` made. */
  readonly backup: string
  readonly databaseUrl: string
  readonly contentPath: string
  /** Where the attachments go; null when they stay in a bucket. */
  readonly blobPath: string | null
  /** Drops what is in the database first, instead of refusing a database that has tables. */
  readonly replaceDatabase: boolean
  readonly log: (line: string) => void
  readonly run?: RunProgram
}

/**
 * Checks every file in a backup against the sizes and hashes in its manifest.
 * Returns the manifest, or throws on the first file that is missing or differs.
 */
export async function verifyBackup(directory: string): Promise<BackupManifest> {
  const manifest = parseManifest(
    await readFile(join(directory, MANIFEST_FILE), 'utf8').catch(() => {
      throw new Error(`${directory} has no ${MANIFEST_FILE}: it is not a complete backup`)
    }),
  )
  const files: BackedUpFile[] = [
    manifest.database,
    manifest.blobs.list,
    ...manifest.content.repositories,
  ]
  for (const file of files) await checkFile(directory, file)
  if (manifest.blobs.storage === 'copied') {
    for await (const blob of readBlobList(directory)) {
      await checkFile(directory, {
        file: blobFile(blob.sha256),
        sha256: blob.sha256,
        size: blob.size,
      })
    }
  }
  return manifest
}

/**
 * Puts a backup back: the database, one bare repository per workspace and the
 * attachments. The server must be stopped, and the content directory empty:
 * a restore never merges into a repository that exists.
 */
export async function restoreBackup(options: RestoreOptions): Promise<BackupManifest> {
  const run = options.run ?? runProgram
  options.log('Checking the backup')
  const manifest = await verifyBackup(options.backup)

  await refuseExistingContent(options.contentPath)
  if (!options.replaceDatabase) await refuseExistingTables(options.databaseUrl)

  options.log('Restoring the database')
  await run(
    'pg_restore',
    [
      '--no-owner',
      '--no-acl',
      '--exit-on-error',
      '--single-transaction',
      ...(options.replaceDatabase ? ['--clean', '--if-exists'] : []),
      '--dbname',
      postgresEnvironment(options.databaseUrl)['PGDATABASE'] ?? '',
      join(options.backup, manifest.database.file),
    ],
    postgresEnvironment(options.databaseUrl),
  )

  options.log('Restoring the content')
  await mkdir(options.contentPath, { recursive: true })
  for (const entry of manifest.content.repositories) {
    const repository = join(options.contentPath, entry.repository)
    await run('git', [
      'init',
      '--bare',
      '--quiet',
      `--initial-branch=${shortName(DEFAULT_REF)}`,
      repository,
    ])
    await run('git', [
      '-C',
      repository,
      'fetch',
      '--quiet',
      join(options.backup, entry.file),
      '+refs/*:refs/*',
    ])
    const head = (await run('git', ['-C', repository, 'rev-parse', DEFAULT_REF])).trim()
    if (head !== entry.head) {
      throw new Error(
        `${entry.repository} restored to ${head}, but the backup recorded ${entry.head}`,
      )
    }
  }

  if (manifest.blobs.storage === 'copied' && options.blobPath !== null) {
    options.log('Restoring the attachments')
    for await (const blob of readBlobList(options.backup)) {
      const target = join(
        options.blobPath,
        blob.sha256.slice(0, 2),
        blob.sha256.slice(2, 4),
        blob.sha256,
      )
      if (!(await exists(target)))
        await copyVerified(join(options.backup, blobFile(blob.sha256)), target, blob.sha256)
    }
  } else {
    options.log(
      `The ${manifest.blobs.count} attachments are in the object storage bucket and were not touched; ` +
        `${BLOB_LIST_FILE} lists the ones the database refers to.`,
    )
  }
  return manifest
}

async function* readBlobList(directory: string): AsyncGenerator<{ sha256: string; size: number }> {
  const lines = createInterface({ input: createReadStream(join(directory, BLOB_LIST_FILE)) })
  for await (const line of lines) {
    if (line.trim() === '') continue
    yield JSON.parse(line) as { sha256: string; size: number }
  }
}

function blobFile(sha256: string): string {
  return `blobs/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`
}

async function checkFile(directory: string, file: BackedUpFile): Promise<void> {
  const path = join(directory, file.file)
  const found = await stat(path).catch(() => null)
  if (found === null) throw new Error(`The backup is missing ${file.file}`)
  if (found.size !== file.size) {
    throw new Error(`${file.file} is ${found.size} bytes; the manifest says ${file.size}`)
  }
  if ((await sha256OfFile(path)) !== file.sha256) {
    throw new Error(`${file.file} does not match its recorded hash: the backup is damaged`)
  }
}

async function refuseExistingContent(contentPath: string): Promise<void> {
  const names = await readdir(contentPath).catch(() => [])
  if (names.some((name) => name.endsWith('.git'))) {
    throw new Error(
      `${contentPath} already holds workspaces. Restore into an empty directory, ` +
        'so that nothing published since the backup is mixed with it.',
    )
  }
}

async function refuseExistingTables(databaseUrl: string): Promise<void> {
  const tables = await withClient(databaseUrl, async (client) => {
    const result = await client.query<{ count: string }>(
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'",
    )
    return Number(result.rows[0]?.count ?? 0)
  })
  if (tables > 0) {
    throw new Error(
      `The database already has ${tables} tables. Restore into an empty database, ` +
        'or pass --replace to drop what is there first.',
    )
  }
}

async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null
}

function shortName(ref: string): string {
  return ref.replace(/^refs\/heads\//u, '')
}
