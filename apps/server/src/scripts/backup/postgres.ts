import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { Client } from 'pg'

const execFileAsync = promisify(execFile)

/** Runs a program to completion; a non-zero exit rejects with its stderr. */
export type RunProgram = (
  program: string,
  args: readonly string[],
  env?: NodeJS.ProcessEnv,
) => Promise<string>

export const runProgram: RunProgram = async (program, args, env) => {
  try {
    const { stdout } = await execFileAsync(program, [...args], {
      env: { ...process.env, ...env },
      maxBuffer: 16 * 1024 * 1024,
    })
    return stdout
  } catch (error) {
    const stderr =
      typeof error === 'object' && error !== null && 'stderr' in error ? String(error.stderr) : ''
    throw new Error(`${program} failed: ${stderr.trim() || String(error)}`, { cause: error })
  }
}

/**
 * The `PG*` variables for a connection string, so the password reaches
 * `pg_dump` through its environment and never through `argv`, where any user
 * on the host could read it from the process list.
 */
export function postgresEnvironment(connectionString: string): NodeJS.ProcessEnv {
  const url = new URL(connectionString)
  const environment: NodeJS.ProcessEnv = {
    PGHOST: url.searchParams.get('host') ?? decodeURIComponent(url.hostname),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
  }
  if (url.port !== '') environment['PGPORT'] = url.port
  if (url.username !== '') environment['PGUSER'] = decodeURIComponent(url.username)
  if (url.password !== '') environment['PGPASSWORD'] = decodeURIComponent(url.password)
  const sslmode = url.searchParams.get('sslmode')
  if (sslmode !== null) environment['PGSSLMODE'] = sslmode
  return environment
}

export function databaseNameOf(connectionString: string): string {
  return decodeURIComponent(new URL(connectionString).pathname.slice(1))
}

/** Runs `work` on a session, and closes it. */
export async function withClient<T>(
  connectionString: string,
  work: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString })
  await client.connect()
  try {
    return await work(client)
  } finally {
    await client.end()
  }
}
