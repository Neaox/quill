import { describe, expect, it } from 'vitest'

import { domainName, firstWord, groupDomains, summariseDomains } from './grouping.ts'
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
      // "guest" joins the booking tables; "tenant", referenced by all, is core.
      ['public.booking', 4],
      ['public.core', 1],
      ['public.property', 2],
      ['finance', 2],
    ])
  })

  it('keeps a hub in "core" and a table that joins nothing in "standalone"', () => {
    const lines = Array.from({ length: 12 }, (_, index) =>
      table(`line_${index}`, {
        foreignKeys: [{ columns: ['id'], references: { table: 'account', columns: ['id'] } }],
      }),
    )
    const grouped = groupDomains(database({ tables: [table('account'), table('job'), ...lines] }))
    expect(grouped.map((domain) => [domain.label, domain.tables.length])).toEqual([
      ['core', 1],
      ['line', 12],
      ['standalone', 1],
    ])
    expect(grouped.map(domainName)).toEqual(['core', 'line', 'standalone'])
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
    expect(booking?.internal).toBe(3)
    expect(booking?.linked.map((link) => [link.domain.id, link.count])).toEqual([['finance', 1]])
  })
})
