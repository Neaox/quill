# Backup and restore

A backup is one directory, written while the server runs. It holds what Quill cannot rebuild: the database, the published content of every workspace, and the attachments.

| In the backup | How it is made |
| --- | --- |
| `database.dump` | `pg_dump` in custom format, without owners or grants |
| `content/<workspace id>.bundle` | `git bundle` of the workspace's repository with every ref; a workspace with nothing published is left out |
| `blobs/ab/cd/<sha256>` and `blobs.jsonl` | Each blob (attachments and reference index artifacts), copied and re-hashed as it is read; `blobs.jsonl` lists them. With `BLOB_STORE=s3` nothing is copied, and the list is what the database refers to |
| `manifest.json` | The time, the format, and the size and SHA-256 of every file |

The master key is not in it. `QUILL_MASTER_KEY` wraps the secrets stored in the database, so a restore without it keeps every document and loses the ability to read those secrets. Keep a copy of the key apart from the backups.

## Take a backup

Run it in the server's own container, so it reads the same configuration:

```sh
docker compose run --rm tools apps/server/src/scripts/backup/backup-cli.ts /backups
# a checkout: pnpm --filter @quill/server backup <directory>
```

The directory is named `quill-backup-<UTC time>` and appears when it is complete. A failed run leaves a `.partial` directory only if the process was killed, and it can be deleted.

The database is dumped first, then the content, then the attachments. A publish writes its commit, and an upload its file, before the database row that refers to it, so everything the dump refers to is in the later steps, and anything newer is an extra.

Copy the directory off the host: a backup on the disk it protects is not one. `BACKUP_DIR` in `compose.prod.yaml` is a host directory that must be writable by uid 1000. Delete old backups with your own schedule; Quill does not.

With `BLOB_STORE=s3`, back up the bucket with the storage service's own versioning or replication. The backup's `blobs.jsonl` is what to check it against after a restore.

## Check a backup

```sh
docker compose run --rm tools apps/server/src/scripts/backup/restore-cli.ts --verify /backups/quill-backup-…
```

It compares every file with the manifest and stops at the first that is missing, changed or the wrong size. It reads no database and changes nothing, so run it on the copy you keep.

## Restore

1. Stop the server: `docker compose stop quill`.
2. Make sure the targets are empty: a database with no tables (create it if it is new) and an empty content directory. A restore refuses a content directory that holds workspaces. For a database that has tables, `--replace` drops them first.
3. Restore, with the same `QUILL_MASTER_KEY` as before:

   ```sh
   docker compose run --rm tools apps/server/src/scripts/backup/restore-cli.ts /backups/quill-backup-…
   ```

4. Start the server. It applies any migration the backup predates, under its usual lock.

The restore checks the backup first, checks each restored repository's `main` against the commit in the manifest, and copies an attachment only where the file is missing.

## Recovery point and time

The recovery point is the time of the last backup: anything written since is lost. Take one at least as often as you can afford to lose work, and before every upgrade. The recovery time is the restore itself, which is a database restore plus a copy of the files, so it grows with the database and the attachments. Measure it on your own data: restore the latest backup into a scratch instance every month and open a few documents. CI does this on a small database for every change (`container` in `.github/workflows/ci.yml`).

## Not done yet

- The migrator does not take a backup before it migrates (ADR-024). Take one before upgrading.
- A backup is full each time; attachments are not diffed against the previous one.
- `pg_dump` is not encrypted by Quill. Encrypt the backup directory where you store it.
