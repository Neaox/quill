/**
 * The explorer's view of a schema artifact: databases, tables and the foreign
 * keys between them resolved to table ids, read defensively because an older
 * snapshot has none of the optional fields (ADR-065, rule 17).
 */
export interface NamedDefinition {
  readonly name: string
  readonly definition: string
}

export interface Column {
  readonly name: string
  readonly type: string
  readonly nullable: boolean
  readonly default?: string
  readonly primaryKey: boolean
  readonly unique: boolean
  readonly comment?: string
}

export interface ForeignKey {
  readonly name?: string
  readonly columns: readonly string[]
  /** Id of the referenced table, or `null` when the snapshot does not hold it. */
  readonly target: string | null
  /** The referenced table as written, for a target outside the snapshot. */
  readonly targetName: string
  readonly targetColumns: readonly string[]
  readonly onDelete?: string
}

export interface Table {
  /** `schema.name`, unique within one database. */
  readonly id: string
  readonly schema: string
  readonly name: string
  readonly kind: 'table' | 'view'
  readonly comment?: string
  readonly columns: readonly Column[]
  readonly primaryKey: readonly string[]
  readonly foreignKeys: readonly ForeignKey[]
  readonly indexes: readonly NamedDefinition[]
  readonly checks: readonly NamedDefinition[]
  readonly policies: readonly NamedDefinition[]
  readonly triggers: readonly NamedDefinition[]
  readonly rowSecurity: boolean
  readonly partitionKey?: string
}

export interface Incoming {
  readonly from: string
  readonly key: ForeignKey
}

export interface Database {
  readonly name: string
  readonly tables: readonly Table[]
  readonly byId: ReadonlyMap<string, Table>
  readonly referencedBy: ReadonlyMap<string, readonly Incoming[]>
}

export interface SchemaFunction {
  readonly signature: string
  readonly returns?: string
  readonly comment?: string
}

export interface SchemaModel {
  readonly databases: readonly Database[]
  readonly functions: readonly SchemaFunction[]
  /** What each schema is for, where its database says. */
  readonly namespaces: ReadonlyMap<string, string>
}

type Json = Record<string, unknown>

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: Json, key: string): string | undefined =>
  typeof value[key] === 'string' ? value[key] : undefined

const records = (value: unknown): readonly Json[] =>
  Array.isArray(value) ? value.filter((item) => isRecord(item)) : []

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []

/** An object holding `key` only when there is a value, for `exactOptionalPropertyTypes`. */
const optional = <K extends string>(key: K, value: string | undefined) =>
  (value === undefined ? {} : { [key]: value }) as Partial<Record<K, string>>

interface RawForeignKey {
  readonly name?: string
  readonly onDelete?: string
  readonly columns: readonly string[]
  readonly schema?: string
  readonly table: string
  readonly targetColumns: readonly string[]
}

interface RawTable {
  readonly database: string
  readonly table: Omit<Table, 'foreignKeys'>
  readonly foreignKeys: readonly RawForeignKey[]
}

/** The model of a schema artifact, or `null` when it is not one. */
export function readSchemaModel(artifact: unknown): SchemaModel | null {
  if (!isRecord(artifact) || !Array.isArray(artifact['tables'])) return null
  const fallback = text(artifact, 'database') ?? 'database'
  const raw = records(artifact['tables']).flatMap((value) => readTable(value, fallback))
  const databases = [...Map.groupBy(raw, (item) => item.database)]
    .map(([name, group]) => buildDatabase(name, group))
    // The largest first: it is the one a reader most likely came for, and opens by default.
    .toSorted(
      (left, right) =>
        right.tables.length - left.tables.length || left.name.localeCompare(right.name),
    )
  const functions = records(artifact['functions']).flatMap((value) => {
    const signature = text(value, 'signature')
    if (signature === undefined) return []
    return [
      {
        signature,
        ...optional('returns', text(value, 'returns')),
        ...optional('comment', text(value, 'comment')),
      },
    ]
  })
  return {
    databases: databases.length === 0 ? [buildDatabase(fallback, [])] : databases,
    functions,
    namespaces: new Map(
      records(artifact['namespaces']).flatMap((value) => {
        const name = text(value, 'name')
        const comment = text(value, 'comment')
        return name === undefined || comment === undefined ? [] : [[name, comment] as const]
      }),
    ),
  }
}

function readTable(value: Json, fallback: string): RawTable[] {
  const schema = text(value, 'schema')
  const name = text(value, 'name')
  if (schema === undefined || name === undefined) return []
  const columnValues = records(value['columns'])
  const primaryKey = strings(value['primaryKey'])
  const columns = columnValues.map((column): Column => {
    const columnName = text(column, 'name') ?? ''
    return {
      name: columnName,
      type: text(column, 'type') ?? '',
      nullable: column['nullable'] === true,
      primaryKey: column['primaryKey'] === true || primaryKey.includes(columnName),
      unique: column['unique'] === true,
      ...optional('default', text(column, 'default')),
      ...optional('comment', text(column, 'comment')),
    }
  })

  const declared = records(value['foreignKeys']).flatMap((key) =>
    readForeignKey(key['references'], strings(key['columns']), key),
  )
  // Older snapshots name a reference on the column only.
  const covered = new Set(declared.flatMap((key) => key.columns))
  const inline = columnValues.flatMap((column) => {
    const columnName = text(column, 'name') ?? ''
    return covered.has(columnName) ? [] : readForeignKey(column['references'], [columnName], {})
  })

  const definitions = (key: string): readonly NamedDefinition[] =>
    records(value[key]).map((item) => ({
      name: text(item, 'name') ?? '',
      definition: text(item, 'definition') ?? '',
    }))

  return [
    {
      database: text(value, 'database') ?? fallback,
      table: {
        id: `${schema}.${name}`,
        schema,
        name,
        kind: value['kind'] === 'view' ? 'view' : 'table',
        columns,
        primaryKey:
          primaryKey.length > 0
            ? primaryKey
            : columns.filter((column) => column.primaryKey).map((column) => column.name),
        indexes: definitions('indexes'),
        checks: definitions('checks'),
        policies: definitions('policies'),
        triggers: definitions('triggers'),
        rowSecurity: value['rowSecurity'] === true,
        ...optional('comment', text(value, 'comment')),
        ...optional('partitionKey', text(value, 'partitionKey')),
      },
      foreignKeys: [...declared, ...inline],
    },
  ]
}

function readForeignKey(
  reference: unknown,
  columns: readonly string[],
  key: Json,
): RawForeignKey[] {
  if (!isRecord(reference) || columns.length === 0) return []
  const table = text(reference, 'table')
  if (table === undefined) return []
  return [
    {
      columns,
      table,
      targetColumns: strings(reference['columns']),
      ...optional('schema', text(reference, 'schema')),
      ...optional('name', text(key, 'name')),
      ...optional('onDelete', text(key, 'onDelete')),
    },
  ]
}

function buildDatabase(name: string, raw: readonly RawTable[]): Database {
  const known = new Map(raw.map((item) => [item.table.id, item.table]))
  const byName = Map.groupBy(known.values(), (table) => table.name)

  const resolve = (from: string, key: RawForeignKey): string | null => {
    const qualified = key.table.includes('.') && key.schema === undefined
    const candidates = qualified
      ? [key.table]
      : key.schema === undefined
        ? [`${from}.${key.table}`, `public.${key.table}`]
        : [`${key.schema}.${key.table}`]
    const found = candidates.find((id) => known.has(id))
    if (found !== undefined) return found
    const named = key.schema === undefined ? byName.get(key.table) : undefined
    return named?.length === 1 ? (named[0]?.id ?? null) : null
  }

  const tables = raw
    .map(({ table, foreignKeys }): Table => {
      return {
        ...table,
        foreignKeys: foreignKeys.map((key): ForeignKey => {
          const target = resolve(table.schema, key)
          return {
            columns: key.columns,
            target,
            targetName:
              target ?? (key.schema === undefined ? key.table : `${key.schema}.${key.table}`),
            targetColumns:
              key.targetColumns.length > 0
                ? key.targetColumns
                : (known.get(target ?? '')?.primaryKey ?? []),
            ...optional('name', key.name),
            ...optional('onDelete', key.onDelete),
          }
        }),
      }
    })
    .toSorted((left, right) => left.id.localeCompare(right.id))

  const referencedBy = new Map<string, Incoming[]>()
  for (const table of tables) {
    for (const key of table.foreignKeys) {
      if (key.target === null) continue
      const list = referencedBy.get(key.target)
      if (list === undefined) referencedBy.set(key.target, [{ from: table.id, key }])
      else list.push({ from: table.id, key })
    }
  }

  return { name, tables, byId: new Map(tables.map((table) => [table.id, table])), referencedBy }
}
