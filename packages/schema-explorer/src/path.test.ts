import { describe, expect, it } from 'vitest'

import { crossesHub, fanOut, findRoutes, joinSql, withKeys } from './path.ts'
import { columnList, quoteIdentifier, selectSql } from './sql.ts'
import { column, database, foreignKey, table } from './testing/fixtures.ts'

const findPath = (...args: Parameters<typeof findRoutes>) => findRoutes(...args)[0] ?? null

describe('findRoutes', () => {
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
        'LEFT JOIN public.booking AS booking',
        '  ON guest.id = booking.guest_id',
        'LEFT JOIN finance.invoice AS invoice',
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
        'LEFT JOIN sales."order" AS sales_order',
        '  ON "order".tenant = sales_order.tenant',
        '  AND "order".number = sales_order.number;',
      ].join('\n'),
    )
    expect(joinSql(both, 'public.none', steps)).toBe('')
  })
})

const keyed = (name: string, ...targets: string[]) =>
  table(name, {
    columns: [column('id'), ...targets.map((target) => column(`${target}_id`))],
    foreignKeys: targets.map((target) => foreignKey([`${target}_id`], target)),
  })

describe('choosing a route', () => {
  // Two keys from child to parent: a plain one, and a composite one with a nullable column.
  const parallel = database({
    tables: [
      table('parent', {
        columns: [column('id', { primaryKey: true }), column('tenant'), column('parent_id')],
      }),
      table('child', {
        columns: [
          column('id', { primaryKey: true }),
          column('parent_id'),
          column('tenant'),
          column('sub_id', { nullable: true }),
        ],
        foreignKeys: [
          foreignKey(['tenant', 'sub_id', 'parent_id'], 'parent', ['tenant', 'id', 'parent_id']),
          foreignKey(['parent_id'], 'parent'),
        ],
      }),
    ],
  })

  it('joins on the key that drops no rows, and offers the other', () => {
    const route = findPath(parallel, 'public.child', 'public.parent') ?? []
    expect(route[0]?.edge.columns).toEqual(['parent_id'])
    expect(route[0]?.choices).toHaveLength(2)
    expect(joinSql(parallel, 'public.child', route)).toContain('\nJOIN public.parent')

    const other = withKeys(route, new Map([[0, 1]]))
    expect(joinSql(parallel, 'public.child', other)).toContain('LEFT JOIN public.parent')
    expect(withKeys(route, new Map([[0, 9]]))).toEqual(route)
  })

  it('keeps a parent with no child, whether or not the child must name one', () => {
    const made = database({
      tables: [keyed('parent'), keyed('child', 'parent')],
    })
    const down = findPath(made, 'public.parent', 'public.child') ?? []
    expect(joinSql(made, 'public.parent', down)).toContain('LEFT JOIN public.child')
    const up = findPath(made, 'public.child', 'public.parent') ?? []
    expect(joinSql(made, 'public.child', up)).toContain('\nJOIN public.parent')
  })

  it('keeps every join beyond a nullable key outer', () => {
    const chain = database({
      tables: [
        table('a', {
          columns: [column('id'), column('b_id', { nullable: true })],
          foreignKeys: [foreignKey(['b_id'], 'b')],
        }),
        table('b', {
          columns: [column('id'), column('c_id')],
          foreignKeys: [foreignKey(['c_id'], 'c')],
        }),
        table('c'),
      ],
    })
    const sql = joinSql(chain, 'public.a', findPath(chain, 'public.a', 'public.c') ?? [])
    expect(sql.match(/LEFT JOIN/g)).toHaveLength(2)
  })

  it('prefers a longer way up to going up and back down, and warns of the latter', () => {
    const graph = database({
      tables: [
        keyed('a', 'lookup', 'm1'),
        keyed('b', 'lookup'),
        keyed('m1', 'm2'),
        keyed('m2', 'b'),
        table('lookup'),
      ],
    })
    const routes = findRoutes(graph, 'public.a', 'public.b')
    expect(routes.map((route) => route.map((step) => step.to))).toEqual([
      ['public.m1', 'public.m2', 'public.b'],
      ['public.lookup', 'public.b'],
    ])
    expect(fanOut(routes[0] ?? [])).toBeUndefined()
    expect(fanOut(routes[1] ?? [])).toBe('public.lookup')
  })

  it('goes through a link table without complaint', () => {
    const graph = database({ tables: [table('a'), table('b'), keyed('a_b', 'a', 'b')] })
    const route = findPath(graph, 'public.a', 'public.b') ?? []
    expect(route.map((step) => step.to)).toEqual(['public.a_b', 'public.b'])
    expect(fanOut(route)).toBeUndefined()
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
