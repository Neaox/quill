import { loadConfig } from '../../config.ts'
import { runProgram } from './postgres.ts'
import { restoreBackup, verifyBackup } from './restore.ts'

/**
 * `node apps/server/src/scripts/backup/restore-cli.ts [--verify] [--replace] <backup directory>`.
 * `--verify` only checks the backup against its manifest. Otherwise it restores
 * into the configured database, content directory and blob directory, with the
 * server stopped.
 */
const args = process.argv.slice(2)
const flags = new Set(args.filter((arg) => arg.startsWith('--')))
const directories = args.filter((arg) => !arg.startsWith('--'))
const unknown = [...flags].filter((flag) => flag !== '--verify' && flag !== '--replace')
const [backup] = directories
if (backup === undefined || directories.length > 1 || unknown.length > 0) {
  process.stderr.write('Usage: restore [--verify] [--replace] <backup directory>\n')
  process.exit(2)
}

const log = (line: string): void => void process.stdout.write(`${line}\n`)
try {
  if (flags.has('--verify')) {
    const manifest = await verifyBackup(backup)
    log(`Backup of ${manifest.createdAt} is complete and matches its manifest.`)
  } else {
    const config = loadConfig()
    if (config.contentStore.driver !== 'filesystem') {
      process.stderr.write('A restore needs CONTENT_STORE=filesystem.\n')
      process.exit(1)
    }
    const manifest = await restoreBackup({
      backup,
      databaseUrl: config.databaseUrl,
      contentPath: config.contentStore.path,
      blobPath: config.blobStore.driver === 'filesystem' ? config.blobStore.path : null,
      replaceDatabase: flags.has('--replace'),
      log,
      run: runProgram,
    })
    log(
      `Restored the backup of ${manifest.createdAt}. Start the server, which checks the schema ` +
        'and runs any migration the backup predates.',
    )
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
}
