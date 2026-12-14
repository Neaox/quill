import { loadConfig } from '../../config.ts'
import { createSystemClock } from '../../infrastructure/system-clock.ts'
import { runProgram } from './postgres.ts'
import { createBackup } from './backup.ts'

/**
 * `node apps/server/src/scripts/backup/backup-cli.ts <destination>` (in a checkout,
 * `pnpm --filter @quill/server backup <destination>`) — writes a backup
 * directory under `<destination>`, with the server running. It reads the same
 * environment the server does, so run it in the server's own container.
 */
const destination = process.argv[2]
if (destination === undefined || process.argv.length > 3) {
  process.stderr.write('Usage: backup <destination directory>\n')
  process.exit(2)
}

const config = loadConfig()
if (config.contentStore.driver !== 'filesystem') {
  process.stderr.write('A backup needs CONTENT_STORE=filesystem.\n')
  process.exit(1)
}
try {
  const { directory, manifest } = await createBackup({
    databaseUrl: config.databaseUrl,
    contentPath: config.contentStore.path,
    blobs:
      config.blobStore.driver === 'filesystem'
        ? { driver: 'filesystem', path: config.blobStore.path }
        : { driver: 's3' },
    destination,
    clock: createSystemClock(),
    run: runProgram,
    log: (line) => process.stdout.write(`${line}\n`),
  })
  process.stdout.write(
    `Backup written to ${directory}: ${manifest.content.repositories.length} workspaces, ` +
      `${manifest.blobs.count} attachments. The master key is not in it; keep QUILL_MASTER_KEY apart.\n`,
  )
} catch (error) {
  process.stderr.write(`Backup failed: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
}
