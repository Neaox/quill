import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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

const placeholderTools: RunProgram = async (program, args, env) => {
  if (program === 'pg_dump') {
    const file = args.find((arg) => arg.startsWith('--file='))?.slice('--file='.length) ?? ''
    await writeFile(file, 'PGDMP placeholder')
    return ''
  }
  if (program === 'pg_restore') return ''
  return runProgram(program, args, env)
}

describe('runProgram and postgresEnvironment', () => {
  it('returns what a program prints', async () => {
    expect(await runProgram('git', ['--version'])).toMatch(/^git version/u)
  })

  it('reports stderr when a program fails', async () => {
    await expect(runProgram('git', ['no-such-command'])).rejects.toThrow(/git failed: .*git/u)
  })

  it('reports the error when a program cannot start', async () => {
    await expect(runProgram('no-such-program-here', [])).rejects.toThrow(
      /no-such-program-here failed/u,
    )
  })

  it('maps a minimal connection string, and a socket host', () => {
    expect(postgresEnvironment('postgres://localhost/docs')).toEqual({
      PGHOST: 'localhost',
      PGDATABASE: 'docs',
    })
    expect(postgresEnvironment('postgres:///docs?host=/var/run/postgresql')['PGHOST']).toBe(
      '/var/run/postgresql',
    )
  })
})

describe('parseManifest', () => {
  it('refuses JSON that is not a backup', () => {
    expect(() => parseManifest('[]')).toThrow(/does not describe a backup/u)
    expect(() => parseManifest('null')).toThrow(/does not describe a backup/u)
  })
})

describe('a backup with attachments in a bucket', () => {
  let database: TestDatabase
  let databaseUrl: string
  let root: string

  beforeAll(async () => {
    database = await createTestDatabase()
    const url = new URL(readConnectionString())
    url.pathname = `/${database.name}`
    databaseUrl = url.href
    root = await mkdtemp(join(tmpdir(), 'quill-backup-s3-'))
    // The suite's own database: the real table's foreign keys are not what is tested here.
    await database.pool.query('DROP TABLE attachments CASCADE')
    await database.pool.query(
      'CREATE TABLE attachments (sha256 text NOT NULL, size integer NOT NULL, deleted_at timestamptz)',
    )
    await database.pool.query(
      `INSERT INTO attachments VALUES ('aa', 3, NULL), ('aa', 3, NULL), ('bb', 5, NULL), ('cc', 7, now())`,
    )
    // A reference index's artifacts are blobs too (ADR-065), one of them shared with an attachment.
    await database.pool.query('DROP TABLE reference_snapshots CASCADE')
    await database.pool.query(
      'CREATE TABLE reference_snapshots (artifact_hash text NOT NULL, artifact_size integer NOT NULL)',
    )
    await database.pool.query(`INSERT INTO reference_snapshots VALUES ('aa', 3), ('dd', 11)`)
  })

  afterAll(async () => {
    await database.close()
    await rm(root, { recursive: true, force: true })
  })

  it('lists what the database refers to, copies nothing, and leaves the bucket alone on restore', async () => {
    const { directory, manifest } = await createBackup({
      databaseUrl,
      contentPath: join(root, 'no-content-yet'),
      blobs: { driver: 's3' },
      destination: join(root, 'backups'),
      clock: { now: () => new Date('2026-12-14T08:00:00.000Z') },
      log: () => undefined,
      run: placeholderTools,
    })
    expect(manifest.blobs).toMatchObject({ storage: 'external', count: 3, bytes: 19 })
    expect(manifest.content).toEqual({ repositories: [], empty: 0 })
    expect(await readFile(join(directory, 'blobs.jsonl'), 'utf8')).toBe(
      '{"sha256":"aa","size":3}\n{"sha256":"bb","size":5}\n{"sha256":"dd","size":11}\n',
    )
    await verifyBackup(directory)

    const messages: string[] = []
    await restoreBackup({
      backup: directory,
      databaseUrl,
      contentPath: join(root, 'restored'),
      blobPath: join(root, 'unused'),
      replaceDatabase: true,
      log: (line) => messages.push(line),
      run: placeholderTools,
    })
    expect(messages.join('\n')).toMatch(/3 blobs are in the object storage bucket/u)
  })

  it('does not take a backup name twice', async () => {
    const options = {
      databaseUrl,
      contentPath: join(root, 'no-content-yet'),
      blobs: { driver: 's3' } as const,
      destination: join(root, 'twice'),
      clock: { now: () => new Date('2026-12-14T09:00:00.000Z') },
      log: () => undefined,
      run: placeholderTools,
    }
    await createBackup(options)
    await expect(createBackup(options)).rejects.toThrow(/already exists/u)
  })

  it('reports a content path that is not a directory', async () => {
    const file = join(root, 'a-file')
    await writeFile(file, 'x')
    await expect(
      createBackup({
        databaseUrl,
        contentPath: file,
        blobs: { driver: 's3' },
        destination: join(root, 'bad'),
        clock: { now: () => new Date('2026-12-14T10:00:00.000Z') },
        log: () => undefined,
        run: placeholderTools,
      }),
    ).rejects.toThrow(/ENOTDIR/u)
  })

  it('verifies and restores only what is complete and consistent', async () => {
    const { directory } = await createBackup({
      databaseUrl,
      contentPath: join(root, 'no-content-yet'),
      blobs: { driver: 'filesystem', path: join(root, 'no-blobs-yet') },
      destination: join(root, 'consistent'),
      clock: { now: () => new Date('2026-12-14T11:00:00.000Z') },
      log: () => undefined,
      run: placeholderTools,
    })
    await expect(verifyBackup(join(root, 'consistent'))).rejects.toThrow(/not a complete backup/u)

    await restoreBackup({
      backup: directory,
      databaseUrl,
      contentPath: join(root, 'restored-2'),
      blobPath: null,
      replaceDatabase: true,
      log: () => undefined,
      run: placeholderTools,
    })

    // An empty database is restored into without being told to replace anything.
    await database.pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public')
    await restoreBackup({
      backup: directory,
      databaseUrl,
      contentPath: join(root, 'restored-3'),
      blobPath: null,
      replaceDatabase: false,
      log: () => undefined,
      run: placeholderTools,
    })

    await rm(join(directory, 'database.dump'))
    await expect(verifyBackup(directory)).rejects.toThrow(/missing database\.dump/u)
  })
})
