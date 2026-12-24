import { describe, expect, it } from 'vitest'

import { hubTables } from '../hubs.ts'
import { domainGraph, keyColumns, neighbourhood } from './graph.ts'
import { groupDomains } from '../grouping.ts'
import { database } from '../testing/fixtures.ts'

const ids = (graph: { nodes: readonly { table: { id: string } }[] }) =>
  graph.nodes.map((node) => node.table.id).toSorted()

describe('graphs', () => {
  const main = database()

  it('finds the hub table', () => {
    expect([...hubTables(main)]).toEqual(['public.tenant'])
  })

  it('draws neighbours to the depth asked, hiding hub links', () => {
    const one = neighbourhood(main, 'public.booking', 1, { showHubs: false })
    expect(ids(one)).toEqual([
      'finance.invoice',
      'public.booking',
      'public.booking_line',
      'public.booking_note',
      'public.guest',
    ])
    expect(one.hiddenHubEdges).toBe(5)
    expect(one.nodes[0]).toMatchObject({ focus: true, outside: false })
    const two = neighbourhood(main, 'public.booking', 2, { showHubs: false })
    expect(ids(two)).toContain('finance.invoice_line')
    expect(ids(two)).not.toContain('public.tenant')
  })

  it('shows hub links on request, and always when the hub is the subject', () => {
    const shown = neighbourhood(main, 'public.booking', 1, { showHubs: true })
    expect(ids(shown)).toContain('public.tenant')
    expect(shown.hiddenHubEdges).toBe(0)
    expect(ids(neighbourhood(main, 'public.tenant', 1, { showHubs: false }))).toHaveLength(9)
  })

  it('cuts at the limit and says how many were left out', () => {
    const cut = neighbourhood(main, 'public.tenant', 1, { showHubs: false, limit: 3 })
    expect(cut.nodes).toHaveLength(3)
    expect(cut.omitted).toBe(6)
  })

  it('draws nothing for a table it does not have', () => {
    expect(neighbourhood(main, 'public.nothing', 1, { showHubs: false }).nodes).toEqual([])
  })

  it('draws a domain with its outside neighbours marked', () => {
    const [booking] = groupDomains(main)
    if (booking === undefined) throw new Error('no domain')
    const graph = domainGraph(main, booking, { showHubs: false })
    expect(graph.nodes.filter((node) => node.outside).map((node) => node.table.id)).toEqual([
      'finance.invoice',
    ])
    expect(graph.edges).toHaveLength(4)
  })

  it('never draws hub links for a hub that happens to be in the domain', () => {
    const tenant = main.tables.find((each) => each.name === 'tenant')
    if (tenant === undefined) throw new Error('no tenant')
    const domain = {
      id: 'public.other',
      schema: 'public',
      label: 'other',
      tables: [tenant, ...main.tables.filter((each) => each.name === 'guest')],
    }
    const graph = domainGraph(main, domain, { showHubs: false })
    expect(graph.edges.filter((edge) => edge.to === 'public.tenant')).toEqual([])
    expect(ids(graph)).not.toContain('public.property')
    expect(graph.hiddenHubEdges).toBeGreaterThan(0)
  })

  it('shows key columns only', () => {
    const booking = main.byId.get('public.booking')
    expect(booking && keyColumns(booking).map((column) => column.name)).toEqual([
      'id',
      'tenant_id',
      'guest_id',
    ])
    expect(
      booking && keyColumns(booking, new Set(['public.tenant'])).map((column) => column.name),
    ).toEqual(['id', 'guest_id'])
  })
})
