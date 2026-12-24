import { describe, expect, it } from 'vitest'

import { searchSchema } from './search.ts'
import { model } from './testing/fixtures.ts'
import { readSchemaSearch } from './view-state.ts'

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

describe('readSchemaSearch', () => {
  it('keeps what it knows and drops the rest', () => {
    expect(
      readSchemaSearch({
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
    expect(readSchemaSearch({ view: 'nope', depth: 7 })).toEqual({})
  })
})
