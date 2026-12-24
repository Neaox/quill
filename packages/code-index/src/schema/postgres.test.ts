import { describe, expect, it } from 'vitest'

import { assemblePostgresSchema, readPostgresSchema, type PostgresCatalogRows } from './postgres.ts'

const options = {
  database: 'payments',
  capturedAt: '2026-11-14T10:00:00.000Z',
  schemas: ['public', 'finance'],
} as const

function relation(name: string, kind: string, comment: string | null) {
  return { schema: 'public', name, kind, comment, row_security: false, partition_key: null }
}

const onAccounts = (name: string) => ({ schema: 'public', table: 'accounts', name })

const policy = (name: string, command: string, extra: object = {}) => ({
  ...onAccounts(name),
  command,
  permissive: true,
  roles: ['public'],
  using: null,
  with_check: null,
  ...extra,
})

const rows: PostgresCatalogRows = {
  namespaces: [
    { schema: 'public', comment: 'The tenant data.' },
    { schema: 'finance', comment: null },
  ],
  relations: [
    relation('owners', 'table', 'One owner.'),
    relation('account_view', 'view', 'One account.'),
    { ...relation('accounts', 'table', null), row_security: true, partition_key: 'LIST (region)' },
  ],
  columns: [
    {
      schema: 'public',
      table: 'accounts',
      name: 'id',
      type: 'uuid',
      nullable: false,
      default: null,
      ordinal: 1,
      comment: null,
    },
    {
      schema: 'public',
      table: 'accounts',
      name: 'email',
      type: 'text',
      nullable: false,
      default: null,
      ordinal: 2,
      comment: 'The address a sign-in uses.',
    },
    {
      schema: 'public',
      table: 'accounts',
      name: 'owner_id',
      type: 'uuid',
      nullable: true,
      default: null,
      ordinal: 3,
      comment: null,
    },
    {
      schema: 'public',
      table: 'accounts',
      name: 'region',
      type: 'text',
      nullable: true,
      default: "'eu'::text",
      ordinal: 4,
      comment: null,
    },
    {
      schema: 'public',
      table: 'owners',
      name: 'id',
      type: 'uuid',
      nullable: false,
      default: null,
      ordinal: 1,
      comment: null,
    },
    {
      schema: 'public',
      table: 'account_view',
      name: 'id',
      type: 'uuid',
      nullable: true,
      default: null,
      ordinal: 1,
      comment: null,
    },
  ],
  keys: [
    { schema: 'public', table: 'accounts', primary: true, columns: ['id'] },
    { schema: 'public', table: 'accounts', primary: false, columns: ['email'] },
    { schema: 'public', table: 'accounts', primary: false, columns: ['owner_id', 'region'] },
    { schema: 'public', table: 'owners', primary: true, columns: ['id'] },
  ],
  foreignKeys: [
    {
      schema: 'public',
      table: 'accounts',
      columns: ['owner_id'],
      name: 'accounts_owner_fk',
      on_delete: 'c',
      ref_schema: 'public',
      ref_table: 'owners',
      ref_columns: ['id'],
    },
  ],
  functions: [
    {
      schema: 'public',
      name: 'owner_name',
      signature: 'public.owner_name(uuid)',
      returns: 'text',
      language: 'sql',
      volatility: 'i',
      security_definer: false,
      comment: 'Returns the owner name for an id, or NULL.',
    },
    {
      schema: 'public',
      name: 'capture',
      signature: 'public.capture(uuid, text)',
      returns: 'void',
      language: 'plpgsql',
      volatility: 'v',
      security_definer: true,
      comment: null,
    },
  ],
  indexes: [
    {
      ...onAccounts('accounts_region'),
      definition: 'CREATE INDEX accounts_region ON public.accounts USING btree (region)',
    },
  ],
  checks: [{ ...onAccounts('accounts_email'), definition: "CHECK ((email <> ''::text))" }],
  policies: [
    policy('all', '*', { using: '(owner_id = current_owner())', with_check: 'true' }),
    policy('delete', 'd', { permissive: false, roles: ['admin', 'ops'], using: 'false' }),
    policy('insert', 'a', { with_check: 'is_open(region)' }),
    policy('select', 'r'),
    policy('update', 'w'),
  ],
  triggers: [
    { ...onAccounts('touch'), definition: 'CREATE TRIGGER touch BEFORE UPDATE ON public.accounts' },
  ],
}

describe('Postgres catalog schema reader', () => {
  it('assembles tables, columns, keys, references and comments', () => {
    const snapshot = assemblePostgresSchema(rows, options)

    expect(snapshot).toMatchObject({
      formatVersion: 1,
      dialect: 'postgres',
      database: 'payments',
      source: 'catalog',
      capturedAt: '2026-11-14T10:00:00.000Z',
    })
    expect(snapshot.namespaces).toEqual([
      { name: 'finance' },
      { name: 'public', comment: 'The tenant data.' },
    ])
    expect(snapshot.tables.map((table) => `${table.schema}.${table.name}`)).toEqual([
      'public.account_view',
      'public.accounts',
      'public.owners',
    ])

    const accounts = snapshot.tables[1]
    expect(accounts).toMatchObject({
      kind: 'table',
      primaryKey: ['id'],
      unique: [['email'], ['owner_id', 'region']],
      foreignKeys: [
        {
          name: 'accounts_owner_fk',
          onDelete: 'cascade',
          columns: ['owner_id'],
          references: { schema: 'public', table: 'owners', columns: ['id'] },
        },
      ],
    })
    expect(accounts?.comment).toBeUndefined()
    expect(accounts?.columns[0]).toMatchObject({ name: 'id', type: 'uuid', primaryKey: true })
    expect(accounts?.columns[1]).toMatchObject({
      name: 'email',
      unique: true,
      comment: 'The address a sign-in uses.',
    })
    expect(accounts?.columns[2]).toMatchObject({
      name: 'owner_id',
      nullable: true,
      primaryKey: false,
      unique: false,
      references: { schema: 'public', table: 'owners', columns: ['id'] },
    })
    expect(accounts?.columns[3]).toMatchObject({ name: 'region', default: "'eu'::text" })
    expect(snapshot.tables[0]?.kind).toBe('view')
    expect(snapshot.tables[0]?.columns).toHaveLength(1)
  })

  it('reads indexes, checks, policies, triggers, row security and the partition key', () => {
    const [view, accounts, owners] = assemblePostgresSchema(rows, options).tables

    expect(accounts).toMatchObject({
      rowSecurity: true,
      partitionKey: 'LIST (region)',
      indexes: [{ name: 'accounts_region' }],
      checks: [{ name: 'accounts_email', definition: "CHECK ((email <> ''::text))" }],
      triggers: [{ name: 'touch' }],
    })
    expect(accounts?.policies?.map((entry) => entry.definition)).toEqual([
      'FOR ALL TO public USING (owner_id = current_owner()) WITH CHECK (true)',
      'AS RESTRICTIVE FOR DELETE TO admin, ops USING (false)',
      'FOR INSERT TO public WITH CHECK (is_open(region))',
      'FOR SELECT TO public',
      'FOR UPDATE TO public',
    ])
    expect(owners).toMatchObject({ rowSecurity: false })
    expect(owners).not.toHaveProperty('indexes')
    expect(owners).not.toHaveProperty('partitionKey')
    expect(view).not.toHaveProperty('rowSecurity')
  })

  it.each([
    ['r', 'restrict'],
    ['n', 'set null'],
    ['d', 'set default'],
    ['a', undefined],
  ])('reads the delete action %s', (code, onDelete) => {
    const [, accounts] = assemblePostgresSchema(
      {
        ...rows,
        foreignKeys: rows.foreignKeys.map((row) => ({ ...Object(row), on_delete: code })),
      },
      options,
    ).tables

    expect(accounts?.foreignKeys[0]?.onDelete).toBe(onDelete)
  })

  it('refuses an unknown delete action or policy command', () => {
    expect(() =>
      assemblePostgresSchema(
        {
          ...rows,
          foreignKeys: rows.foreignKeys.map((row) => ({ ...Object(row), on_delete: 'x' })),
        },
        options,
      ),
    ).toThrow('unknown delete action')
    expect(() =>
      assemblePostgresSchema({ ...rows, policies: [policy('odd', 'x')] }, options),
    ).toThrow('unknown command')
  })

  it('reads function identity, volatility and security', () => {
    const snapshot = assemblePostgresSchema(rows, options)

    expect(snapshot.functions).toEqual([
      {
        schema: 'public',
        name: 'capture',
        signature: 'public.capture(uuid, text)',
        returns: 'void',
        language: 'plpgsql',
        volatility: 'volatile',
        securityDefiner: true,
      },
      {
        schema: 'public',
        name: 'owner_name',
        signature: 'public.owner_name(uuid)',
        returns: 'text',
        language: 'sql',
        volatility: 'immutable',
        securityDefiner: false,
        comment: 'Returns the owner name for an id, or NULL.',
      },
    ])
  })

  it('runs the ten queries in order and passes the schema filter', async () => {
    const calls: { sql: string; values: unknown[] | undefined }[] = []
    const client = {
      async query(sql: string, values?: unknown[]) {
        calls.push({ sql, values })
        if (sql.includes('from pg_namespace n')) return { rows: rows.namespaces }
        if (sql.includes('from pg_attribute a')) return { rows: rows.columns }
        if (sql.includes('pg_get_indexdef')) return { rows: rows.indexes }
        if (sql.includes('i.indisunique')) return { rows: rows.keys }
        if (sql.includes('pg_get_constraintdef')) return { rows: rows.checks }
        if (sql.includes('confdeltype')) return { rows: rows.foreignKeys }
        if (sql.includes('from pg_policy')) return { rows: rows.policies }
        if (sql.includes('from pg_trigger')) return { rows: rows.triggers }
        if (sql.includes('from pg_proc')) return { rows: rows.functions }
        return { rows: rows.relations }
      },
    }

    const snapshot = await readPostgresSchema(client, options)

    expect(calls).toHaveLength(10)
    expect(calls[0]?.values).toEqual([['public', 'finance']])
    expect(snapshot).toEqual(assemblePostgresSchema(rows, options))
  })

  it('binds a null schema filter when none is given', async () => {
    const valuesSeen: (unknown[] | undefined)[] = []
    const client = {
      async query(_sql: string, values?: unknown[]) {
        valuesSeen.push(values)
        return { rows: [] }
      },
    }

    await readPostgresSchema(client, { database: 'payments', capturedAt: options.capturedAt })

    expect(valuesSeen).toHaveLength(10)
    expect(valuesSeen.every((values) => values?.[0] === null)).toBe(true)
  })

  it('refuses a row whose shape the catalog cannot produce', () => {
    expect(() =>
      assemblePostgresSchema(
        {
          ...rows,
          columns: [
            {
              schema: 'public',
              table: 'accounts',
              name: 'id',
              type: 'uuid',
              nullable: 'yes',
              ordinal: 1,
            },
          ],
        },
        options,
      ),
    ).toThrow('non-boolean nullable')
  })

  it('refuses an unknown volatility', () => {
    expect(() =>
      assemblePostgresSchema(
        {
          ...rows,
          functions: [
            {
              schema: 'public',
              name: 'owner_name',
              signature: 'public.owner_name(uuid)',
              returns: 'text',
              language: 'sql',
              volatility: 'x',
              security_definer: false,
              comment: null,
            },
          ],
        },
        options,
      ),
    ).toThrow('unknown volatility')
  })
})
