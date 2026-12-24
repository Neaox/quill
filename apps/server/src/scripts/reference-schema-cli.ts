import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'

import { Client } from 'pg'

import { createSystemClock } from '../infrastructure/system-clock.ts'
import { parseSchemaSources, produceSchemaArtifact } from './reference-schema.ts'

/**
 * `quill reference:schema` — write the schema artifact of one or more live
 * Postgres databases. The work is in `reference-schema.ts`.
 *
 * ```
 * pnpm --filter @quill/server reference:schema -- \
 *   --out schema.json billing=env:BILLING_URL desk=env:DESK_URL
 * ```
 *
 * Each URL is read from the variable named, from the environment or `.env`.
 *
 * The result is stored with `reference:ingest --kind schema --file schema.json`.
 */

try {
  const { values, positionals } = parseArgs({
    // pnpm passes its `--` separator through, which would end the options.
    args: process.argv.slice(2).filter((argument) => argument !== '--'),
    options: { out: { type: 'string' } },
    allowPositionals: true,
  })
  if (values.out === undefined) throw new Error('--out is required')
  const artifact = await produceSchemaArtifact(
    parseSchemaSources(positionals, process.env),
    async (url) => {
      const client = new Client({ connectionString: url })
      await client.connect()
      return client
    },
    createSystemClock().now(),
  )
  await writeFile(values.out, artifact)
  process.stdout.write(`Wrote ${values.out} (${String(Buffer.byteLength(artifact))} bytes)\n`)
} catch (error) {
  // Only the message: an inspected error object can carry a connection string.
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
