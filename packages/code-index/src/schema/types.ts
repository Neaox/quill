/** A database schema read from DDL or a live catalog (ADR-065). It is metadata only. */

export type SchemaDialect = 'postgres' | 'mysql' | 'sqlite' | 'sqlserver'

export interface SchemaReference {
  readonly schema?: string
  readonly table: string
  readonly columns: readonly string[]
}

export interface SchemaColumnV1 {
  readonly name: string
  readonly type: string
  readonly nullable: boolean
  readonly default?: string
  readonly ordinal: number
  readonly primaryKey: boolean
  readonly unique: boolean
  readonly references?: SchemaReference
  readonly comment?: string
}

/** An index, check, policy or trigger, as the database prints it. */
export interface SchemaObjectV1 {
  readonly name: string
  readonly definition: string
}

export interface SchemaForeignKeyV1 {
  readonly name?: string
  readonly onDelete?: 'cascade' | 'restrict' | 'set null' | 'set default'
  readonly columns: readonly string[]
  readonly references: SchemaReference
}

export interface SchemaTableV1 {
  readonly schema: string
  readonly name: string
  readonly kind: 'table' | 'view'
  readonly columns: readonly SchemaColumnV1[]
  readonly primaryKey: readonly string[]
  readonly unique: readonly (readonly string[])[]
  readonly foreignKeys: readonly SchemaForeignKeyV1[]
  readonly comment?: string
  /** Where the declaration lives, when it came from a migration. */
  readonly source?: { readonly file: string; readonly line: number }
  /** Set when one snapshot holds several databases. A foreign key stays inside its database. */
  readonly database?: string
  /** Indexes that no key or unique constraint owns. */
  readonly indexes?: readonly SchemaObjectV1[]
  /** Check and exclusion constraints. */
  readonly checks?: readonly SchemaObjectV1[]
  readonly policies?: readonly SchemaObjectV1[]
  readonly triggers?: readonly SchemaObjectV1[]
  readonly rowSecurity?: boolean
  readonly partitionKey?: string
}

export interface SchemaNamespaceV1 {
  readonly name: string
  readonly comment?: string
}

export interface SchemaFunctionV1 {
  readonly schema: string
  readonly name: string
  /** `current_tenant()` or `payments.capture(uuid, text)`. */
  readonly signature: string
  readonly returns?: string
  readonly language?: string
  readonly volatility?: 'immutable' | 'stable' | 'volatile'
  readonly securityDefiner: boolean
  readonly comment?: string
  readonly source?: { readonly file: string; readonly line: number }
}

export interface SchemaSnapshotV1 {
  readonly formatVersion: 1
  readonly dialect: SchemaDialect
  readonly database: string
  readonly source: 'migrations' | 'catalog' | 'orm'
  /** Supplied by the caller, so parsing and assembly stay pure. */
  readonly capturedAt: string
  readonly tables: readonly SchemaTableV1[]
  /** Additive: a reader that predates namespaces ignores them. */
  readonly namespaces?: readonly SchemaNamespaceV1[]
  readonly functions?: readonly SchemaFunctionV1[]
}
