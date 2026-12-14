import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'

/** The layout version `manifest.json` records; a reader refuses one it does not know. */
export const BACKUP_FORMAT = 1

export const MANIFEST_FILE = 'manifest.json'
export const DATABASE_FILE = 'database.dump'
export const BLOB_LIST_FILE = 'blobs.jsonl'

export interface BackedUpFile {
  /** Relative to the backup directory, with `/` separators. */
  readonly file: string
  readonly sha256: string
  readonly size: number
}

export interface ContentEntry extends BackedUpFile {
  /** The workspace's repository directory name, `<workspace id>.git`. */
  readonly repository: string
  /** The commit `refs/heads/main` pointed at when the bundle was made. */
  readonly head: string
}

export type BlobsSection =
  | {
      /** The files are in `blobs/`, and `blobs.jsonl` lists each one. */
      readonly storage: 'copied'
      readonly count: number
      readonly bytes: number
      readonly list: BackedUpFile
    }
  | {
      /**
       * The objects stay in the bucket, which is backed up by the storage
       * service. `blobs.jsonl` lists what the database refers to, so a restore
       * can be checked against the bucket by hand.
       */
      readonly storage: 'external'
      readonly count: number
      readonly bytes: number
      readonly list: BackedUpFile
    }

export interface BackupManifest {
  readonly format: typeof BACKUP_FORMAT
  /** ISO 8601, UTC. */
  readonly createdAt: string
  readonly database: BackedUpFile & { readonly name: string; readonly serverVersion: string }
  /** Repositories that hold no commit yet are left out and counted here. */
  readonly content: { readonly repositories: readonly ContentEntry[]; readonly empty: number }
  readonly blobs: BlobsSection
}

export async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

export function parseManifest(text: string): BackupManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('manifest.json is not valid JSON; this is not a complete backup')
  }
  if (typeof parsed !== 'object' || parsed === null || !('format' in parsed)) {
    throw new Error('manifest.json does not describe a backup')
  }
  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error(
      `This backup has format ${String(parsed.format)}; this release reads format ${BACKUP_FORMAT}. ` +
        'Restore it with the release that made it.',
    )
  }
  return parsed as BackupManifest
}

export async function exists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null
}
