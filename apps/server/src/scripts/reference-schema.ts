import { readPostgresSchema } from '@quill/code-index'
import type {
  PostgresQueryClient,
  SchemaFunctionV1,
  SchemaNamespaceV1,
  SchemaSnapshotV1,
} from '@quill/code-index'

/**
 * `quill reference:schema` — read one or more live Postgres catalogs into one
 * schema artifact that `reference:ingest` accepts (ADR-065).
 *
 * A connection string holds a password, so nothing here writes one: not to the
 * artifact, not to a message, not to an error.
 */

export interface SchemaSource {
  readonly name: string
  readonly url: string
}

export interface SchemaConnection extends PostgresQueryClient {
  end(): Promise<void>
}

export type ConnectSchema = (url: string) => Promise<SchemaConnection>

const SOURCE = /^([A-Za-z0-9_-]+)=(.+)$/
const FROM_ENVIRONMENT = /^env:([A-Za-z_][A-Za-z0-9_]*)$/
const POSTGRES_URL = /^postgres(?:ql)?:\/\/.+$/

/**
 * Reads `name=env:VARIABLE` arguments, taking each URL from the environment so
 * that no password is on the command line, where `pnpm`, CI logs and `ps` show
 * it. A URL written out is taken only when it holds no password. A refusal
 * names the position or the variable, never the text.
 */
export function parseSchemaSources(
  values: readonly string[],
  environment: Readonly<Record<string, string | undefined>>,
): readonly SchemaSource[] {
  if (values.length === 0) throw new Error('Give at least one name=env:VARIABLE')
  const sources = values.map((value, index) => {
    const position = String(index + 1)
    const [, name, given] = SOURCE.exec(value) ?? []
    const variable = FROM_ENVIRONMENT.exec(given ?? '')?.[1]
    const url = variable === undefined ? given : (environment[variable] ?? '')
    if (name === undefined || url === undefined || (!variable && !POSTGRES_URL.test(url))) {
      throw new Error(`Database argument ${position} is not name=env:VARIABLE`)
    }
    if (!POSTGRES_URL.test(url)) throw new Error(`${String(variable)} does not hold a postgres URL`)
    if (variable === undefined && hasPassword(url)) {
      throw new Error(
        `Database argument ${position} has a password on the command line; use name=env:VARIABLE`,
      )
    }
    return { name, url }
  })
  const repeated = sources.find(
    (source, index) => sources.findIndex((other) => other.name === source.name) !== index,
  )
  if (repeated !== undefined) throw new Error(`The database ${repeated.name} is named twice`)
  return sources
}

/**
 * Reads each database in turn and returns the artifact's text. Each is read in
 * one read-only transaction, so its ten catalog queries see one state, and under
 * a fixed `search_path`, so every role prints the same names.
 */
export async function produceSchemaArtifact(
  sources: readonly SchemaSource[],
  connect: ConnectSchema,
  capturedAt: Date,
): Promise<string> {
  const snapshots: SchemaSnapshotV1[] = []
  for (const source of sources) {
    snapshots.push(await readSource(source, connect, capturedAt.toISOString()))
  }
  return `${JSON.stringify(mergeSchemaSnapshots(snapshots))}\n`
}

async function readSource(
  source: SchemaSource,
  connect: ConnectSchema,
  capturedAt: string,
): Promise<SchemaSnapshotV1> {
  try {
    const client = await connect(source.url)
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
      await client.query('SET LOCAL search_path TO pg_catalog, public')
      return await readPostgresSchema(client, { database: source.name, capturedAt })
    } finally {
      // Closing the connection ends the transaction, which wrote nothing.
      await client.end()
    }
  } catch (error) {
    // No cause: the driver's error can carry the connection string.
    // oxlint-disable-next-line preserve-caught-error
    throw new Error(`Could not read the database ${source.name}: ${withoutUrl(error, source.url)}`)
  }
}

const hasPassword = (url: string): boolean => {
  const parsed = URL.parse(url)
  return parsed === null || parsed.password !== '' || parsed.searchParams.has('password')
}

/** The driver's message with the connection string and everything private in it struck out. */
function withoutUrl(error: unknown, url: string): string {
  const message = error instanceof Error ? error.message : String(error)
  const parsed = URL.parse(url)
  const secrets = [url, parsed?.password, parsed && safeDecode(parsed.password), parsed?.hostname]
  return secrets.reduce<string>(
    (text, secret) => (secret ? text.replaceAll(secret, '***') : text),
    message,
  )
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * One database keeps its snapshot as read. Several are joined, each table saying
 * which database it is in. Namespaces and functions have no such field, so those
 * that share a name are listed once.
 */
export function mergeSchemaSnapshots(snapshots: readonly SchemaSnapshotV1[]): SchemaSnapshotV1 {
  const [first, ...rest] = snapshots
  if (first === undefined) throw new Error('There is no database to write')
  if (rest.length === 0) return first
  return {
    ...first,
    database: snapshots.map((snapshot) => snapshot.database).join(', '),
    tables: snapshots.flatMap((snapshot) =>
      snapshot.tables.map((table) => ({ ...table, database: snapshot.database })),
    ),
    namespaces: mergeNamespaces(snapshots),
    functions: mergeFunctions(snapshots),
  }
}

function mergeNamespaces(snapshots: readonly SchemaSnapshotV1[]): readonly SchemaNamespaceV1[] {
  const comments = new Map<string, Map<string, string>>()
  for (const snapshot of snapshots) {
    for (const { name, comment } of snapshot.namespaces ?? []) {
      const found = comments.get(name) ?? new Map<string, string>()
      if (comment !== undefined && !found.has(comment)) found.set(comment, snapshot.database)
      comments.set(name, found)
    }
  }
  return [...comments]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([name, found]) => {
      if (found.size === 0) return { name }
      // Databases that describe the schema differently are each named.
      const comment = [...found]
        .map(([text, database]) => (found.size === 1 ? text : `${database}: ${text}`))
        .join('\n')
      return { name, comment }
    })
}

/** By signature, keeping the first that has a comment. */
function mergeFunctions(snapshots: readonly SchemaSnapshotV1[]): readonly SchemaFunctionV1[] {
  const functions = new Map<string, SchemaFunctionV1>()
  for (const fn of snapshots.flatMap((snapshot) => snapshot.functions ?? [])) {
    if (functions.get(fn.signature)?.comment === undefined) functions.set(fn.signature, fn)
  }
  return [...functions.values()].toSorted((left, right) =>
    left.signature.localeCompare(right.signature),
  )
}
