import { describe, expect, it } from 'vitest'
import type { SchemaSnapshotV1 } from '@quill/code-index'
import { Client } from 'pg'

import { createTestDatabase, readConnectionString } from '../infrastructure/db/test-database.ts'
import { summariseReference } from './reference-ingest.ts'
import {
  mergeSchemaSnapshots,
  parseSchemaSources,
  produceSchemaArtifact,
} from './reference-schema.ts'
import type { SchemaConnection } from './reference-schema.ts'

const NOW = new Date('2026-11-14T10:00:00.000Z')

const connect = async (url: string): Promise<SchemaConnection> => {
  const client = new Client({ connectionString: url })
  await client.connect()
  return client
}

const FIXTURE = `
  create schema probe;
  comment on schema probe is 'Probe.';
  create type probe.colour as enum ('red');
  create table probe.tenant (id int primary key,
    constraint tenant_alone exclude using btree (id with =));
  create table probe.booking (
    id int,
    tenant_id int not null constraint booking_tenant references probe.tenant on delete cascade,
    night date not null,
    colour probe.colour,
    constraint booking_id check (id > 0),
    unique (id, night)
  ) partition by range (night);
  create table probe.booking_2026 partition of probe.booking
    for values from ('2026-01-01') to ('2027-01-01');
  create table probe.note (booking_id int, night date,
    foreign key (booking_id, night) references probe.booking (id, night) on delete set null);
  create index booking_night on probe.booking (night) where id > 1;
  alter table probe.booking enable row level security;
  create policy mine on probe.booking for select using (tenant_id = 1);
  create function probe.touch() returns trigger language plpgsql as 'begin return new; end';
  create trigger touch before update on probe.booking for each row execute function probe.touch();
  create view probe.tenants as select id from probe.tenant;
`

// A driver may reject with something that is not an Error.
const refusing = () => Promise.reject('refused' as unknown as Error)

const fn = (signature: string, comment?: string) => ({
  schema: 'public',
  name: signature,
  signature,
  securityDefiner: false,
  ...(comment === undefined ? {} : { comment }),
})

describe('parseSchemaSources', () => {
  it('reads each URL from the variable named', () => {
    const environment = {
      A_URL: 'postgres://u:secret@h/a?sslmode=require',
      B_URL: 'postgresql://h/b',
    }
    expect(
      parseSchemaSources(['a=env:A_URL', 'b=env:B_URL', 'c=postgres://h/c'], environment),
    ).toEqual([
      { name: 'a', url: environment.A_URL },
      { name: 'b', url: environment.B_URL },
      { name: 'c', url: 'postgres://h/c' },
    ])
  })

  it('refuses without repeating a connection string', () => {
    const none = {}
    expect(() => parseSchemaSources([], none)).toThrow('at least one')
    expect(() => parseSchemaSources(['postgres://u:hunter2@h/a?sslmode=require'], none)).toThrow(
      /^Database argument 1 is not name=env:VARIABLE$/,
    )
    for (const url of ['postgres://u:hunter2@h/a', 'postgres://h/a?password=hunter2']) {
      expect(() => parseSchemaSources([`a=${url}`], none)).toThrow(
        /^Database argument 1 has a password on the command line; use name=env:VARIABLE$/,
      )
    }
    expect(() => parseSchemaSources(['a=env:MISSING'], none)).toThrow(
      /^MISSING does not hold a postgres URL$/,
    )
    expect(() => parseSchemaSources(['a=env:BAD'], { BAD: 'hunter2' })).toThrow(
      /^BAD does not hold a postgres URL$/,
    )
    expect(() => parseSchemaSources(['a=postgres://h/a', 'a=postgres://h/b'], none)).toThrow(
      'twice',
    )
  })
})

describe('produceSchemaArtifact', () => {
  it('reads a live catalog into an artifact that ingestion accepts', async () => {
    const database = await createTestDatabase()
    try {
      await database.pool.query(FIXTURE)
      const url = new URL(readConnectionString())
      url.pathname = `/${database.name}`

      const text = await produceSchemaArtifact([{ name: 'app', url: url.href }], connect, NOW)

      const snapshot = JSON.parse(text) as SchemaSnapshotV1
      const probe = new Map(
        snapshot.tables.filter((t) => t.schema === 'probe').map((t) => [t.name, t]),
      )
      expect([...probe.keys()]).toEqual(['booking', 'note', 'tenant', 'tenants'])
      expect(probe.get('booking')).toMatchObject({
        partitionKey: 'RANGE (night)',
        rowSecurity: true,
        unique: [['id', 'night']],
        foreignKeys: [{ name: 'booking_tenant', onDelete: 'cascade' }],
        indexes: [{ name: 'booking_night' }],
        checks: [{ name: 'booking_id', definition: 'CHECK ((id > 0))' }],
        policies: [{ name: 'mine', definition: 'FOR SELECT TO public USING (tenant_id = 1)' }],
        triggers: [{ name: 'touch' }],
      })
      expect(probe.get('booking')?.columns[3]?.type).toBe('probe.colour')
      // One key, not one more for each partition of the table it points at.
      expect(probe.get('note')?.foreignKeys).toMatchObject([
        { onDelete: 'set null', references: { table: 'booking', columns: ['id', 'night'] } },
      ])
      // The index an exclusion constraint owns is told as the constraint alone.
      expect(probe.get('tenant')).not.toHaveProperty('indexes')
      expect(probe.get('tenant')?.checks).toEqual([
        { name: 'tenant_alone', definition: 'EXCLUDE USING btree (id WITH =)' },
      ])
      expect(probe.get('tenant')).not.toHaveProperty('database')
      expect(summariseReference('schema', new TextEncoder().encode(text))).toMatchObject({
        capturedAt: NOW,
        tableCount: snapshot.tables.length,
      })
      expect(await produceSchemaArtifact([{ name: 'app', url: url.href }], connect, NOW)).toBe(text)
    } finally {
      await database.drop()
    }
  })

  it('names the database that failed and strikes out its connection string', async () => {
    const url = 'postgres://u:p%40ss@db.example:5432/x'
    const failing = () => Promise.reject(new Error(`${url} db.example p%40ss p@ss refused`))

    await expect(produceSchemaArtifact([{ name: 'app', url }], failing, NOW)).rejects.toThrow(
      /^Could not read the database app: \*\*\* \*\*\* \*\*\* \*\*\* refused$/,
    )
  })

  it('reports a failure that is not an error, from a URL that cannot be decoded or parsed', async () => {
    for (const url of ['postgres://u:%E0@h/x', 'postgres://[']) {
      await expect(produceSchemaArtifact([{ name: 'app', url }], refusing, NOW)).rejects.toThrow(
        'database app: refused',
      )
    }
  })

  it('closes the connection when a query fails', async () => {
    let ended = false
    const client: SchemaConnection = {
      query: () => Promise.reject(new Error('denied')),
      end: async () => {
        ended = true
      },
    }

    await expect(
      produceSchemaArtifact([{ name: 'app', url: 'postgres://h/x' }], async () => client, NOW),
    ).rejects.toThrow('denied')
    expect(ended).toBe(true)
  })
})

describe('mergeSchemaSnapshots', () => {
  const table = {
    schema: 'public',
    name: 'tenant',
    kind: 'table',
    columns: [],
    primaryKey: [],
    unique: [],
    foreignKeys: [],
  } as const
  const snapshot = (database: string, extra: Partial<SchemaSnapshotV1>): SchemaSnapshotV1 => ({
    formatVersion: 1,
    dialect: 'postgres',
    database,
    source: 'catalog',
    capturedAt: NOW.toISOString(),
    tables: [table],
    ...extra,
  })

  it('leaves one database as read', () => {
    const only = snapshot('a', {})
    expect(mergeSchemaSnapshots([only])).toBe(only)
  })

  it('says which database each table is in, and lists shared names once', () => {
    const merged = mergeSchemaSnapshots([
      snapshot('a', {
        namespaces: [
          { name: 'public', comment: 'A.' },
          { name: 'desk', comment: 'Desk.' },
        ],
        functions: [fn('z()'), fn('f()', 'first')],
      }),
      snapshot('b', {
        namespaces: [{ name: 'public', comment: 'B.' }, { name: 'bare' }],
        functions: [fn('z()', 'documented'), fn('f()', 'second')],
      }),
      snapshot('c', {}),
    ])

    expect(merged.database).toBe('a, b, c')
    expect(merged.tables.map((entry) => entry.database)).toEqual(['a', 'b', 'c'])
    expect(merged.namespaces).toEqual([
      { name: 'bare' },
      { name: 'desk', comment: 'Desk.' },
      { name: 'public', comment: 'a: A.\nb: B.' },
    ])
    expect(merged.functions?.map((entry) => entry.comment)).toEqual(['first', 'documented'])
  })

  it('refuses no database at all', () => {
    expect(() => mergeSchemaSnapshots([])).toThrow('no database')
  })
})
