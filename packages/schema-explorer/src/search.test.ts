import { describe, expect, it } from 'vitest'

import { oneEditApart, searchModel, searchSchema } from './search.ts'
import { model, table } from './testing/fixtures.ts'
import { readExplorerState } from './view-state.ts'

describe('searchSchema', () => {
  const read = model()
  const [main] = read.databases
  const labels = (query: string) =>
    main === undefined ? [] : searchSchema(main, read.functions, query).map((item) => item.label)

  it('ranks an exact table first, then tables that start with it', () => {
    expect(labels('booking').slice(0, 3)).toEqual([
      'public.booking',
      'public.booking_line',
      'public.booking_note',
    ])
  })

  it('finds columns, descriptions and functions, needing every word', () => {
    expect(labels('booking.status')[0]).toBe('public.booking.status')
    expect(labels('write to them')).toEqual(['public.guest.email'])
    expect(labels('current_tenant')).toEqual(['public.current_tenant()'])
    expect(labels('booking zebra')).toEqual([])
    expect(labels('  ')).toEqual([])
  })
})

describe('forgiving search', () => {
  const read = model()
  const [main] = read.databases
  const labels = (query: string) =>
    main === undefined ? [] : searchSchema(main, read.functions, query).map((item) => item.label)

  it('finds a table by its plural and past a typo', () => {
    expect(labels('bookings')[0]).toBe('public.booking')
    expect(labels('properties')[0]).toBe('public.property')
    expect(labels('gest')[0]).toBe('public.guest')
    expect(labels('bkoingg')).toEqual([])
    expect(labels('zzz')).toEqual([])
  })

  it('takes a column with its table named beside it', () => {
    expect(labels('guest_id booking')[0]).toBe('public.booking.guest_id')
    expect(labels('email guest')).toEqual(['public.guest.email'])
  })

  it('searches every database, the one on display first', () => {
    const two = model({
      tables: [table('account', { database: 'b' }), table('account', { database: 'a' })],
    })
    expect(searchModel(two, 'b', 'account').filter((item) => item.kind === 'table')).toMatchObject([
      { database: 'b' },
      { database: 'a' },
    ])
  })

  it('tells one edit from two', () => {
    expect(oneEditApart('guest', 'gusest')).toBe(true)
    expect(oneEditApart('guest', 'guets')).toBe(true)
    expect(oneEditApart('guest', 'gueest')).toBe(true)
    expect(oneEditApart('guest', 'guets_x')).toBe(false)
    expect(oneEditApart('abc', 'xbz')).toBe(false)
  })
})

describe('readExplorerState', () => {
  it('keeps what it knows and drops the rest', () => {
    expect(
      readExplorerState({
        db: 'main',
        view: 'graph',
        table: 'public.a',
        depth: 2,
        cols: 'all',
        hubs: 'show',
        from: '',
        to: 4,
      }),
    ).toEqual({
      db: 'main',
      view: 'graph',
      table: 'public.a',
      depth: 2,
      cols: 'all',
      hubs: 'show',
    })
    expect(readExplorerState({ view: 'nope', depth: 7, route: '9' })).toEqual({})
    expect(readExplorerState({ view: 'search', dir: 'down', route: '2', col: 'id' })).toEqual({
      view: 'search',
      dir: 'down',
      route: 2,
      col: 'id',
    })
  })
})
