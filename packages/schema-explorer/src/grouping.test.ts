import { describe, expect, it } from 'vitest'

import { firstWord, groupDomains, summariseDomains } from './grouping.ts'
import { database, table } from './testing/fixtures.ts'

describe('groupDomains', () => {
  it('reads plurals as their word', () => {
    expect(['bookings', 'properties', 'status', 'booking_line', 'gas'].map(firstWord)).toEqual([
      'booking',
      'property',
      'status',
      'booking',
      'gas',
    ])
  })

  it('groups a larger schema by first word, gathers singletons, and keeps a small one whole', () => {
    expect(groupDomains(database()).map((domain) => [domain.id, domain.tables.length])).toEqual([
      ['public.booking', 3],
      ['public.property', 2],
      ['public.other', 2],
      ['finance', 2],
    ])
  })

  it('keeps a schema whole when no word repeats', () => {
    const flat = database({
      tables: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => table(name)),
    })
    expect(groupDomains(flat).map((domain) => domain.id)).toEqual(['public'])
  })

  it('counts relationships within and between domains, leaving hubs out', () => {
    const main = database()
    const summaries = summariseDomains(main, groupDomains(main), new Set(['public.tenant']))
    const booking = summaries.find((item) => item.domain.id === 'public.booking')
    expect(booking?.internal).toBe(2)
    expect(booking?.linked.map((link) => [link.domain.id, link.count])).toEqual(
      expect.arrayContaining([
        ['public.other', 1],
        ['finance', 1],
      ]),
    )
  })
})
