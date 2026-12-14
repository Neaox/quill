import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  createTestDatabase,
  readConnectionString,
  type TestDatabase,
} from '../../infrastructure/db/test-database.ts'
import { createBackup } from './backup.ts'
import { parseManifest } from './manifest.ts'
import { postgresEnvironment, runProgram, type RunProgram } from './postgres.ts'
import { restoreBackup, verifyBackup } from './restore.ts'

/**
 * `pg_dump` and `pg_restore` must be at least as new as the server, and the
 * ones on a developer machine or a CI runner often are not, so their two
 * calls are recorded here and the dump is a placeholder. Everything else is
 * real: `git`, the files, the manifest and the database sessions. The real
 * tools are exercised by the container check in docs/operations/backup.md.
 */
function fakeDumpTools(calls: { program: string; args: readonly string[] }[]): RunProgram {
  return async (program, args, env) => {
    if (program === 'pg_dump') {
      calls.push({ program, args })
      const file = args.find((arg) => arg.startsWith('--file='))?.slice('--file='.length) ?? ''
      await writeFile(file, 'PGDMP placeholder')
      return ''
    }
    if (program === 'pg_restore') {
      calls.push({ program, args })
      return ''
    }
    return runProgram(program, args, env)
  }
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex')

describe('backup and restore', () => {
  let database: TestDatabase
  let databaseUrl: string
  let root: string
  let source: { content: string; blobs: string }
  let head: string
  const blobText = 'an attachment'
  const calls: { program: string; args: readonly string[] }[] = []
  let seconds = 0
  const now = (): Date => new Date(Date.UTC(2026, 11, 14, 7, 30, 5 + seconds++, 123))

  beforeAll(async () => {
    database = await createTestDatabase()
    const url = new URL(readConnectionString())
    url.pathname = `/${database.name}`
    databaseUrl = url.href
    root = await mkdtemp(join(tmpdir(), 'quill-backup-'))
    source = { content: join(root, 'content'), blobs: join(root, 'blobs') }

    // One workspace with history, one that holds nothing yet.
    const repository = join(source.content, 'w1.git')
    await mkdir(repository, { recursive: true })
    execFileSync('git', ['init', '--bare', '--quiet', '--initial-branch=main', repository])
    const work = join(root, 'work')
    execFileSync('git', ['clone', '--quiet', repository, work], { stdio: 'ignore' })
    for (const text of ['one', 'two']) {
      await writeFile(join(work, 'index.md'), text)
      git(work, 'add', '.')
      git(
        work,
        '-c',
        'user.name=t',
        '-c',
        'user.email=t@example.com',
        'commit',
        '--quiet',
        '-m',
        text,
      )
    }
    git(work, 'push', '--quiet', 'origin', 'HEAD:refs/heads/main')
    head = git(repository, 'rev-parse', 'refs/heads/main')
    execFileSync('git', ['init', '--bare', '--quiet', join(source.content, 'w2.git')])

    const blob = sha256(blobText)
    await mkdir(join(source.blobs, blob.slice(0, 2), blob.slice(2, 4)), { recursive: true })
    await writeFile(join(source.blobs, blob.slice(0, 2), blob.slice(2, 4), blob), blobText)
  })

  afterAll(async () => {
    await database.close()
    await rm(root, { recursive: true, force: true })
  })

  async function backup(): Promise<string> {
    const { directory } = await createBackup({
      databaseUrl: databaseUrl,
      contentPath: source.content,
      blobs: { driver: 'filesystem', path: source.blobs },
      destination: join(root, 'backups'),
      clock: { now },
      log: () => undefined,
      run: fakeDumpTools(calls),
    })
    return directory
  }

  it('writes a named directory with a manifest, and leaves no partial one', async () => {
    seconds = 0
    const directory = await backup()
    expect(directory.endsWith('quill-backup-20261214T073005Z')).toBe(true)
    expect(await readdir(join(root, 'backups'))).toEqual(['quill-backup-20261214T073005Z'])

    const manifest = parseManifest(await readFile(join(directory, 'manifest.json'), 'utf8'))
    expect(manifest.content.repositories.map((r) => [r.repository, r.head])).toEqual([
      ['w1.git', head],
    ])
    expect(manifest.content.empty).toBe(1)
    expect(manifest.blobs).toMatchObject({ storage: 'copied', count: 1, bytes: blobText.length })
    expect(manifest.database.serverVersion).not.toBe('unknown')
  })

  it('passes the password in the environment, never in the arguments', async () => {
    const url = 'postgres://quill:s3cret@db.internal:5433/docs?sslmode=require'
    expect(postgresEnvironment(url)).toMatchObject({
      PGHOST: 'db.internal',
      PGPORT: '5433',
      PGUSER: 'quill',
      PGPASSWORD: 's3cret',
      PGDATABASE: 'docs',
      PGSSLMODE: 'require',
    })
    await backup()
    expect(
      calls
        .filter((c) => c.program === 'pg_dump')
        .every((c) => !c.args.join(' ').includes('quill:')),
    ).toBe(true)
  })

  it('restores the repositories and attachments exactly, into empty places', async () => {
    const directory = await backup()
    const target = { content: join(root, 'restored-content'), blobs: join(root, 'restored-blobs') }
    await restoreBackup({
      backup: directory,
      databaseUrl: databaseUrl,
      contentPath: target.content,
      blobPath: target.blobs,
      replaceDatabase: true,
      log: () => undefined,
      run: fakeDumpTools(calls),
    })
    expect(git(join(target.content, 'w1.git'), 'rev-parse', 'refs/heads/main')).toBe(head)
    expect(git(join(target.content, 'w1.git'), 'rev-list', '--count', 'refs/heads/main')).toBe('2')
    expect(git(join(target.content, 'w1.git'), 'fsck', '--no-dangling')).toBe('')
    const blob = sha256(blobText)
    expect(
      await readFile(join(target.blobs, blob.slice(0, 2), blob.slice(2, 4), blob), 'utf8'),
    ).toBe(blobText)
    expect(calls.at(-1)?.args).toContain('--clean')
    expect(calls.at(-1)?.args).toContain(`--dbname=${database.name}`)
  })

  it('refuses a content directory that already holds workspaces', async () => {
    const directory = await backup()
    await expect(
      restoreBackup({
        backup: directory,
        databaseUrl: databaseUrl,
        contentPath: source.content,
        blobPath: null,
        replaceDatabase: true,
        log: () => undefined,
        run: fakeDumpTools(calls),
      }),
    ).rejects.toThrow(/already holds workspaces/u)
  })

  it('refuses a database that has tables unless told to replace them', async () => {
    const directory = await backup()
    await expect(
      restoreBackup({
        backup: directory,
        databaseUrl: databaseUrl,
        contentPath: join(root, 'never-made'),
        blobPath: null,
        replaceDatabase: false,
        log: () => undefined,
        run: fakeDumpTools(calls),
      }),
    ).rejects.toThrow(/already has \d+ tables/u)
  })

  it('finds a damaged file when verifying', async () => {
    const directory = await backup()
    await verifyBackup(directory)
    const blob = sha256(blobText)
    await writeFile(
      join(directory, 'blobs', blob.slice(0, 2), blob.slice(2, 4), blob),
      'tampered!!!!!',
    )
    await expect(verifyBackup(directory)).rejects.toThrow(/bytes|hash/u)
  })

  it('refuses a damaged attachment in the store instead of backing it up', async () => {
    const bad = sha256('something else')
    const path = join(source.blobs, bad.slice(0, 2), bad.slice(2, 4))
    await mkdir(path, { recursive: true })
    await writeFile(join(path, bad), 'not what the name says')
    await expect(backup()).rejects.toThrow(/damaged/u)
    expect(
      (await readdir(join(root, 'backups'))).filter((name) => name.endsWith('.partial')),
    ).toEqual([])
    await rm(join(path, bad))
  })

  it('refuses a manifest of another format', () => {
    expect(() => parseManifest('{"format":99}')).toThrow(/format 99/u)
    expect(() => parseManifest('not json')).toThrow(/not valid JSON/u)
  })

  it('refuses a restore whose repository does not end at the recorded commit', async () => {
    const directory = await backup()
    const path = join(directory, 'manifest.json')
    const manifest = JSON.parse(await readFile(path, 'utf8'))
    manifest.content.repositories[0].head = '0'.repeat(40)
    await writeFile(path, JSON.stringify(manifest))
    await expect(
      restoreBackup({
        backup: directory,
        databaseUrl,
        contentPath: join(root, 'wrong-head'),
        blobPath: null,
        replaceDatabase: true,
        log: () => undefined,
        run: fakeDumpTools(calls),
      }),
    ).rejects.toThrow(/but the backup recorded/u)
  })

  it('finds a file whose size changed', async () => {
    const directory = await backup()
    const blob = sha256(blobText)
    await writeFile(join(directory, 'blobs', blob.slice(0, 2), blob.slice(2, 4), blob), 'short')
    await expect(verifyBackup(directory)).rejects.toThrow(/bytes; the manifest says/u)
  })

  it('finds a file changed without changing its size', async () => {
    const directory = await backup()
    const blob = sha256(blobText)
    await writeFile(
      join(directory, 'blobs', blob.slice(0, 2), blob.slice(2, 4), blob),
      'x'.repeat(blobText.length),
    )
    await expect(verifyBackup(directory)).rejects.toThrow(/damaged/u)
  })

  it('leaves an attachment that is already in the target as it is', async () => {
    const directory = await backup()
    const blobs = join(root, 'existing-blobs')
    const blob = sha256(blobText)
    const path = join(blobs, blob.slice(0, 2), blob.slice(2, 4), blob)
    await mkdir(join(blobs, blob.slice(0, 2), blob.slice(2, 4)), { recursive: true })
    await writeFile(path, 'already here')
    await restoreBackup({
      backup: directory,
      databaseUrl,
      contentPath: join(root, 'existing-content'),
      blobPath: blobs,
      replaceDatabase: true,
      log: () => undefined,
      run: fakeDumpTools(calls),
    })
    expect(await readFile(path, 'utf8')).toBe('already here')
  })
})
