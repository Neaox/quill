import { describe, expect, it } from 'vitest'

import { readSchemaModel } from './model.ts'
import { column, database, model, table } from './testing/fixtures.ts'

describe('readSchemaModel', () => {
  it('refuses what is not a schema', () => {
    expect(readSchemaModel(null)).toBeNull()
    expect(readSchemaModel({ tables: 'none' })).toBeNull()
  })

  it('resolves foreign keys to ids, across schemas and by the referencing schema first', () => {
    const main = database()
    expect(main.byId.get('finance.invoice_line')?.foreignKeys.map((key) => key.target)).toEqual([
      'public.tenant',
      'finance.invoice',
    ])
    expect(main.referencedBy.get('public.booking')?.map((item) => item.from)).toEqual([
      'finance.invoice',
      'public.booking_line',
      'public.booking_note',
    ])
  })

  it('keeps databases apart and never links across them', () => {
    const read = model({
      database: 'x',
      tables: [
        table('account', { database: 'billing' }),
        table('account_history', { database: 'auth' }),
        table('login', {
          database: 'auth',
          foreignKeys: [{ columns: ['account_id'], references: { table: 'account' } }],
        }),
      ],
    })
    expect(read.databases.map((item) => item.name)).toEqual(['auth', 'billing'])
    expect(read.databases[0]?.byId.get('public.login')?.foreignKeys[0]).toMatchObject({
      target: null,
      targetName: 'account',
      targetColumns: [],
    })
  })

  it('reads an older snapshot that names references on columns only', () => {
    const main = database({
      tables: [
        table('account'),
        {
          schema: 'public',
          name: 'user',
          columns: [
            column('id', { primaryKey: true }),
            column('account_id', { references: { table: 'public.account' } }),
          ],
        },
        { name: 'no schema' },
        'not a table',
      ],
    })
    expect(main.name).toBe('database')
    const user = main.byId.get('public.user')
    expect(user?.primaryKey).toEqual(['id'])
    expect(user?.indexes).toEqual([])
    expect(user?.foreignKeys).toEqual([
      expect.objectContaining({ target: 'public.account', targetColumns: ['id'] }),
    ])
  })

  it('has one empty database when the snapshot holds no table', () => {
    expect(model({ database: 'empty', tables: [], functions: [{}] })).toMatchObject({
      databases: [{ name: 'empty', tables: [] }],
      functions: [],
    })
  })
})
