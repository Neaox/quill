/** In every state a canvas can be in, no line runs under a table and no table is on another. */
import { describe, expect, it } from 'vitest'

import { database, table } from '../testing/fixtures.ts'
import {
  addTables,
  arrangeInput,
  canvasOf,
  decodeCanvas,
  encodeCanvas,
  expand,
  move,
  nudge,
  relayout,
  settle,
  settingsOf,
  shapes,
  type Canvas,
  type Settings,
} from './canvas.ts'
import { toMermaid, toSvg, type PictureTable } from './export.ts'
import type { Rect } from './geometry.ts'
import { allEdges } from './graph.ts'
import { arrange } from './route/engine.ts'
import { crosses, segmentsOf, type Route } from './route/path.ts'
import { routesFor, type Card } from './route/routes.ts'
import { freeSpot, GAP, isFree, pushed } from './space.ts'

const key = (column: string, target: string) => ({
  columns: [column],
  references: { table: target, columns: ['id'] },
})
/** A table with a key to each target; `tenant_id` is also part of its primary key. */
const about = (name: string, ...targets: readonly string[]) =>
  table(name, {
    columns: [
      { name: 'id', type: 'uuid', primaryKey: true },
      { name: 'tenant_id', type: 'uuid', primaryKey: true },
      ...targets.map((target) => ({ name: `${target}_id`, type: 'uuid' })),
    ],
    primaryKey: ['tenant_id', 'id'],
    foreignKeys: [
      key('tenant_id', 'tenant'),
      ...targets.map((target) => key(`${target}_id`, target)),
    ],
  })
const depot = database({
  tables: [
    table('tenant'),
    about('depot'),
    about('van', 'depot'),
    about('round', 'van', 'depot'),
    about('parcel', 'round', 'depot'),
    ...Array.from({ length: 9 }, (_, index) => about(`scan_${index}`, 'parcel')),
    about('claim', 'parcel', 'van'),
    about('area', 'area'),
  ],
})
const all = depot.tables.map((each) => each.id)

function rectsOf(settings: Settings, canvas: Canvas): Map<string, Card> {
  const sizes = shapes(
    settings,
    canvas.tables.map((each) => each.id),
  )
  return new Map(
    canvas.tables.map(({ id, x, y }) => {
      const { width, height, columns } = sizes.get(id) ?? { width: 0, height: 0, columns: [] }
      return [id, { x, y, width, height, columns }]
    }),
  )
}

const others = (canvas: Canvas) => canvas.tables.filter((each) => each.id !== 'public.claim')

/** Every segment under a table that is neither end of its line, and every crowded pair. */
function faults(settings: Settings, canvas: Canvas, routes: ReadonlyMap<string, Route>) {
  const cards = rectsOf(settings, canvas)
  const under = allEdges(settings.database).flatMap((edge) =>
    [...cards].flatMap(([id, rect]) =>
      id !== edge.from &&
      id !== edge.to &&
      segmentsOf(routes.get(edge.id) ?? []).some(([a, b]) => crosses(a, b, rect))
        ? [`${edge.id} under ${id}`]
        : [],
    ),
  )
  const boxes = [...cards]
  const crowded = boxes.flatMap(([id, rect], index) =>
    isFree(
      rect,
      boxes.slice(index + 1).map(([, each]) => each),
    )
      ? []
      : [id],
  )
  return [...under, ...crowded]
}

async function laid(settings: Settings, canvas: Canvas) {
  const input = arrangeInput(settings, canvas)
  const arrangement = await arrange(input)
  const next = relayout(settings, canvas, arrangement)
  const routes = routesFor(rectsOf(settings, next), input.edges, [arrangement])
  return { canvas: next, routes, arrangement }
}

const route = (settings: Settings, canvas: Canvas) =>
  routesFor(rectsOf(settings, canvas), arrangeInput(settings, canvas).edges, [])

const start: Canvas = {
  tables: all.map((id) => ({ id, x: 0, y: 0, pinned: false })),
  hidden: [],
}

describe.each([
  ['left to right', {}],
  ['top to bottom', { dir: 'down' as const }],
  ['every column', { cols: 'all' as const }],
])('a canvas drawn %s', (_, view) => {
  const settings = settingsOf(depot, { hubs: 'show', ...view })

  it('is clear as laid out, and the layout is left where it put each table', async () => {
    const { canvas, routes, arrangement } = await laid(settings, start)
    expect(routes.size).toBe(arrangeInput(settings, canvas).edges.length)
    expect(faults(settings, canvas, routes)).toEqual([])
    expect(canvas.tables.map(({ id, x, y }) => [id, x, y])).toEqual(
      canvas.tables.map(({ id }) => [
        id,
        arrangement.rects.get(id)?.x,
        arrangement.rects.get(id)?.y,
      ]),
    )
  })

  it('is clear after a table is dropped on another, or on a line', async () => {
    const { canvas, routes } = await laid(settings, start)
    const onto = canvas.tables.find((each) => each.id === 'public.parcel')
    const line = segmentsOf([...routes.values()].find((each) => each.length > 3) ?? [])[1]
    for (const at of [
      { x: (onto?.x ?? 0) + 5, y: (onto?.y ?? 0) + 5 },
      { x: (line?.[0].x ?? 0) - 100, y: (line?.[0].y ?? 0) - 20 },
    ]) {
      const moved = new Map([['public.claim', at]])
      const dropped = settle(settings, move(canvas, moved), new Set(moved.keys()))
      expect(faults(settings, dropped, route(settings, dropped))).toEqual([])
      // Only the table let go gives way.
      expect(others(dropped)).toEqual(others(canvas))
    }
  })

  it('is clear as tables are added and expanded one by one', async () => {
    let canvas = addTables(settings, { tables: [], hidden: [] }, ['public.parcel'])
    for (const id of ['public.parcel', 'public.van', 'public.depot']) {
      canvas = expand(settings, canvas, id)
      expect(faults(settings, canvas, route(settings, canvas))).toEqual([])
    }
    canvas = addTables(settings, canvas, ['public.area', 'public.tenant'])
    expect(faults(settings, canvas, route(settings, canvas))).toEqual([])
  })

  it('is clear when a link puts tables on top of one another, pinned ones staying', () => {
    const link = encodeCanvas(depot, {
      tables: all.map((id, index) => ({ id, x: index * 40, y: index * 25, pinned: index < 2 })),
      hidden: [],
    })
    const { canvas: read } = canvasOf(settings, { canvas: link }, [])
    const canvas = settle(settings, read)
    expect(faults(settings, canvas, route(settings, canvas))).toEqual([])
    expect(canvas.tables[0]).toEqual(decodeCanvas(depot, link).tables[0])
    // Settled once, it stays as it is.
    expect(settle(settings, canvas)).toBe(canvas)
  })
})

describe('an exported picture', () => {
  const settings = settingsOf(depot, { hubs: 'show', cols: 'keys' })

  it('draws the same clear lines, and both marks of a column that is both keys', async () => {
    const { canvas, routes } = await laid(settings, start)
    const sizes = shapes(settings, all)
    const tables = canvas.tables.flatMap(({ id, x, y }): PictureTable[] => {
      const own = depot.byId.get(id)
      const shape = sizes.get(id)
      return own === undefined || shape === undefined
        ? []
        : [{ table: own, title: id, domain: 'a', tint: undefined, x, y, ...shape }]
    })
    const colours = {
      background: 'white',
      surface: 'white',
      raised: 'white',
      border: 'black',
      text: 'black',
      muted: 'gray',
      accent: 'blue',
      onAccent: 'white',
      foreign: 'brown',
    }
    const { svg } = toSvg(depot, tables, arrangeInput(settings, canvas).edges, colours, routes)
    expect(faults(settings, canvas, routes)).toEqual([])
    const tenants = tables.filter((each) => each.columns.some((c) => c.name === 'tenant_id'))
    expect(svg.split('<title>Primary key</title>').length - 1).toBeGreaterThan(tenants.length)
    expect(svg.split('<title>Foreign key</title>').length - 1).toBeGreaterThan(tenants.length)
    expect(toMermaid(depot, tables, [])).toContain('uuid tenant_id PK, FK')
  })
})

const box = (x: number, y: number): Rect => ({ x, y, width: 100, height: 100 })

describe('room for a table', () => {
  it('keeps a free spot, and otherwise finds the nearest one', () => {
    expect(freeSpot(box(500, 0), [box(0, 0)])).toEqual({ x: 500, y: 0 })
    expect(freeSpot(box(10, 90), [box(0, 0)])).toEqual({ x: 10, y: 100 + GAP })
    expect(freeSpot(box(90, 10), [box(0, 0)])).toEqual({ x: 100 + GAP, y: 10 })
    const stack = [box(0, 0), box(0, 100 + GAP), box(0, -100 - GAP)]
    const spot = freeSpot(box(0, 10), stack)
    expect(isFree({ ...box(0, 0), ...spot }, stack)).toBe(true)
  })

  it('pushes a table past what it would land on, so an arrow key always moves it', () => {
    const taken = [box(100 + GAP, 0)]
    expect(pushed(box(10, 0), taken, 10, 0)).toEqual({ x: 2 * (100 + GAP), y: 0 })
    expect(pushed(box(2 * (100 + GAP) - 10, 0), taken, -10, 0)).toEqual({ x: 0, y: 0 })
    expect(pushed(box(100 + GAP, -110), taken, 0, 10)).toEqual({ x: 100 + GAP, y: 100 + GAP })
    expect(pushed(box(100 + GAP, 110), taken, 0, -10)).toEqual({ x: 100 + GAP, y: -100 - GAP })
    const canvas = settle(settingsOf(depot, {}), start)
    const before = canvas.tables[0]
    const after = nudge(settingsOf(depot, {}), canvas, new Set([before?.id ?? '']), 0, 10)
    expect(after.tables[0]?.y).toBeGreaterThan(before?.y ?? 0)
  })
})
