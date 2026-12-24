import { describe, expect, it } from 'vitest'

import { domainGraph, hubTables, keyColumns, neighbourhood } from './graph.ts'
import { groupDomains } from './grouping.ts'
import { layoutGraph } from './layout.ts'
import { database } from './testing/fixtures.ts'

const ids = (graph: { nodes: readonly { table: { id: string } }[] }) =>
  graph.nodes.map((node) => node.table.id).toSorted()

const box = (id: string) => ({ id, width: 200, height: 100 })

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
      'public.guest',
    ])
    expect(graph.edges).toHaveLength(4)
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

describe('layoutGraph', () => {
  it('puts the referencing table left of the referenced one and loose tables beneath', () => {
    const positions = layoutGraph(['child', 'parent', 'a', 'b', 'c', 'd'].map(box), [
      { from: 'child', to: 'parent' },
    ])
    expect(positions.get('child')?.x).toBeLessThan(positions.get('parent')?.x ?? 0)
    expect(positions.get('a')?.y).toBeGreaterThan(100)
    expect(positions.get('d')?.y).toBeGreaterThan(positions.get('a')?.y ?? 0)
  })

  it('lays out unrelated tables alone, in rows from the top', () => {
    const positions = layoutGraph([box('a'), box('b')], [{ from: 'a', to: 'a' }])
    expect(positions.get('a')).toEqual({ x: 0, y: 0 })
    expect(positions.get('b')?.y).toBe(0)
  })
})
