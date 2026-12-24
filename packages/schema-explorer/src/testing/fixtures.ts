/** A small multi-database schema for the explorer's tests. */
import { readSchemaModel, type Database, type SchemaModel } from '../model.ts'

export const column = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  type: 'uuid',
  nullable: false,
  primaryKey: false,
  unique: false,
  ...extra,
})

export const foreignKey = (
  columns: readonly string[],
  target: string,
  targetColumns: readonly string[] = ['id'],
  schema?: string,
) => ({
  columns,
  references: {
    table: target,
    columns: targetColumns,
    ...(schema === undefined ? {} : { schema }),
  },
})

export function table(name: string, extra: Record<string, unknown> = {}) {
  const [schema, bare] = name.includes('.') ? name.split('.') : ['public', name]
  return {
    schema,
    name: bare,
    kind: 'table',
    columns: [column('id', { primaryKey: true })],
    primaryKey: ['id'],
    unique: [],
    foreignKeys: [],
    ...extra,
  }
}

const owned = (name: string, extra: Record<string, unknown> = {}) => {
  const keys = (extra['foreignKeys'] as readonly ReturnType<typeof foreignKey>[] | undefined) ?? []
  const columns = (extra['columns'] as readonly ReturnType<typeof column>[] | undefined) ?? []
  return table(name, {
    ...extra,
    columns: [
      column('id', { primaryKey: true }),
      column('tenant_id'),
      ...keys.flatMap((key) => key.columns.map((each) => column(each))),
      ...columns,
    ],
    foreignKeys: [foreignKey(['tenant_id'], 'tenant'), ...keys],
  })
}

export const ARTIFACT = {
  formatVersion: 1,
  dialect: 'postgres',
  database: 'main',
  source: 'catalog',
  capturedAt: '2026-01-01T00:00:00.000Z',
  tables: [
    table('tenant', { comment: 'One customer account.' }),
    owned('guest', {
      comment: 'A person who stays.',
      columns: [
        column('email', { type: 'text', unique: true, comment: 'Where to write to them.' }),
      ],
    }),
    owned('booking', {
      comment: 'A stay somebody has reserved.',
      foreignKeys: [
        { ...foreignKey(['guest_id'], 'guest'), name: 'booking_guest_fk', onDelete: 'restrict' },
      ],
      columns: [column('status', { type: 'text', default: "'new'" })],
      rowSecurity: true,
      partitionKey: 'RANGE (id)',
      indexes: [{ name: 'booking_status', definition: 'CREATE INDEX booking_status ON booking' }],
      checks: [{ name: 'booking_check', definition: 'CHECK (true)' }],
      policies: [{ name: 'tenant_isolation', definition: 'USING (true)' }],
      triggers: [{ name: 'booking_touch', definition: 'CREATE TRIGGER booking_touch' }],
    }),
    owned('booking_line', { foreignKeys: [foreignKey(['booking_id'], 'booking')] }),
    owned('booking_note', { foreignKeys: [foreignKey(['booking_id'], 'booking')] }),
    owned('property'),
    owned('property_room', { foreignKeys: [foreignKey(['property_id'], 'property')] }),
    owned('finance.invoice', {
      foreignKeys: [foreignKey(['booking_id'], 'booking', ['id'], 'public')],
    }),
    owned('finance.invoice_line', {
      foreignKeys: [foreignKey(['invoice_id'], 'invoice')],
    }),
  ],
  functions: [
    {
      schema: 'public',
      name: 'current_tenant',
      signature: 'public.current_tenant()',
      returns: 'uuid',
      comment: 'The tenant of this transaction.',
      securityDefiner: false,
    },
  ],
}

export function model(artifact: unknown = ARTIFACT): SchemaModel {
  const read = readSchemaModel(artifact)
  if (read === null) throw new Error('the fixture is not a schema')
  return read
}

export function database(artifact: unknown = ARTIFACT): Database {
  const [first] = model(artifact).databases
  if (first === undefined) throw new Error('the fixture has no database')
  return first
}
