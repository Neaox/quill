import { describe, expect, it } from 'vitest'

import { crossesHub, findPath, joinSql } from './path.ts'
import { columnList, quoteIdentifier, selectSql } from './sql.ts'
import { column, database, foreignKey, table } from './testing/fixtures.ts'

describe('findPath', () => {
  const main = database()
  const route = (from: string, to: string) =>
    findPath(main, from, to)?.map((step) => step.to) ?? null

  it('walks foreign keys in either direction, avoiding the hub', () => {
    expect(route('public.guest', 'finance.invoice_line')).toEqual([
      'public.booking',
      'finance.invoice',
      'finance.invoice_line',
    ])
  })

  it('goes through the hub only when nothing else connects', () => {
    const steps = findPath(main, 'public.guest', 'public.property')
    expect(steps?.map((step) => step.to)).toEqual(['public.tenant', 'public.property'])
    expect(crossesHub(main, steps ?? [])).toBe(true)
    expect(crossesHub(main, findPath(main, 'public.guest', 'public.tenant') ?? [])).toBe(false)
  })

  it('answers nothing to join, no route and no such table', () => {
    expect(route('public.guest', 'public.guest')).toEqual([])
    expect(route('public.guest', 'public.none')).toBeNull()
    const apart = database({ tables: [table('a'), table('b')] })
    expect(findPath(apart, 'public.a', 'public.b')).toBeNull()
  })

  it('writes the join', () => {
    const steps = findPath(main, 'public.guest', 'finance.invoice') ?? []
    expect(joinSql(main, 'public.guest', steps)).toBe(
      [
        'SELECT *',
        'FROM public.guest AS guest',
        'JOIN public.booking AS booking',
        '  ON guest.id = booking.guest_id',
        'JOIN finance.invoice AS invoice',
        '  ON booking.id = invoice.booking_id;',
      ].join('\n'),
    )
  })

  it('joins composite keys on every column, and keeps aliases apart', () => {
    const both = database({
      tables: [
        table('order', {
          columns: [column('tenant', { primaryKey: true }), column('number', { primaryKey: true })],
          primaryKey: ['tenant', 'number'],
        }),
        table('sales.order', {
          foreignKeys: [
            foreignKey(['tenant', 'number'], 'order', ['tenant', 'number'], 'public'),
            { columns: ['id'], references: { table: 'order', schema: 'sales', columns: ['id'] } },
          ],
        }),
      ],
    })
    const steps = findPath(both, 'public.order', 'sales.order') ?? []
    expect(joinSql(both, 'public.order', steps)).toBe(
      [
        'SELECT *',
        'FROM public."order" AS "order"',
        'JOIN sales."order" AS sales_order',
        '  ON "order".tenant = sales_order.tenant',
        '  AND "order".number = sales_order.number;',
      ].join('\n'),
    )
    expect(joinSql(both, 'public.none', steps)).toBe('')
  })
})

describe('copied SQL', () => {
  it('quotes only what needs it', () => {
    expect(quoteIdentifier('user')).toBe('"user"')
    expect(quoteIdentifier('Odd"Name')).toBe('"Odd""Name"')
    const guest = database().byId.get('public.guest')
    if (guest === undefined) throw new Error('no guest')
    expect(columnList(guest)).toBe('id, tenant_id, email')
    expect(selectSql(guest)).toBe(
      'SELECT\n  id,\n  tenant_id,\n  email\nFROM public.guest\nLIMIT 100;',
    )
    expect(selectSql({ ...guest, columns: [] })).toContain('*')
  })
})
