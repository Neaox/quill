import { describe, expect, it, vi } from 'vitest'

import { database, table } from '../../testing/fixtures.ts'
import { arrangeInput, settingsOf, type Canvas } from '../canvas.ts'
import type { Rect } from '../geometry.ts'
import { allEdges } from '../graph.ts'
import { freeSpot } from '../space.ts'
import { endOf } from '../lines.ts'
import { anchorsOf } from './anchors.ts'
import { inRows, toElk } from './arrange.ts'
import { arrange, keyOf, known, recent, TIME_LIMIT } from './engine.ts'
import { layersOf } from './layers.ts'
import { crosses, labelSpot, linesAt, roundedPath, segmentsOf, simplify } from './path.ts'
import { elbow, routeWires, type Terminal } from './router.ts'
import { routesFor, whileDragging, type Card } from './routes.ts'

/** A depot: parcels and everything written about them, some of it about their vans too. */
const key = (column: string, target: string) => ({
  columns: [column],
  references: { table: target, columns: ['id'] },
})
const about = (name: string, ...targets: readonly string[]) =>
  table(name, {
    columns: [
      { name: 'id', type: 'uuid', primaryKey: true },
      ...targets.map((target) => ({ name: `${target}_id`, type: 'uuid' })),
    ],
    foreignKeys: targets.map((target) => key(`${target}_id`, target)),
  })
const DEPOT = {
  tables: [
    about('depot'),
    about('van', 'depot'),
    about('round', 'van', 'depot'),
    about('parcel', 'round', 'depot'),
    ...Array.from({ length: 14 }, (_, index) => about(`parcel_scan_${index}`, 'parcel')),
    about('parcel_claim', 'parcel', 'van'),
    about('parcel_photo', 'parcel', 'round'),
    about('leaflet'),
    about('notice'),
    // A table that references itself.
    about('area', 'area'),
  ],
}
const depot = database(DEPOT)
const everything: Canvas = {
  tables: depot.tables.map((each) => ({ id: each.id, x: 0, y: 0, pinned: false })),
  hidden: [],
}
const settings = (view: Parameters<typeof settingsOf>[1] = {}) =>
  settingsOf(depot, { hubs: 'show', ...view })

async function drawn(view: Parameters<typeof settingsOf>[1] = {}) {
  const input = arrangeInput(settings(view), everything)
  const arrangement = await arrange(input)
  const cards = new Map<string, Card>(
    input.boxes.map((box) => [
      box.id,
      { ...(arrangement.rects.get(box.id) as Rect), columns: box.columns },
    ]),
  )
  return { input, arrangement, cards, routes: routesFor(cards, input.edges, [arrangement]) }
}

/** The lines that enter a table's box anywhere, their own ends' included. */
function under(cards: ReadonlyMap<string, Rect>, routes: ReadonlyMap<string, readonly Terminal[]>) {
  return [...routes].flatMap(([id, route]) =>
    [...cards].flatMap(([table_, rect]) =>
      segmentsOf(route).some(([a, b]) => crosses(a, b, rect)) ? [`${id} under ${table_}`] : [],
    ),
  )
}
const rightAngled = (routes: Iterable<readonly { x: number; y: number }[]>): boolean =>
  [...routes].every((route) =>
    segmentsOf(route).every(([a, b]) => Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01),
  )

describe('a layout', () => {
  it.each([{}, { dir: 'down' as const }, { cols: 'all' as const }])(
    'routes every line at right angles, under no table (%o)',
    async (view) => {
      const { input, cards, routes } = await drawn(view)
      expect(routes.size).toBe(input.edges.length)
      expect(rightAngled(routes.values())).toBe(true)
      expect(under(cards, routes as never)).toEqual([])
      const boxes = [...cards.values()]
      expect(
        boxes.filter((a, index) =>
          boxes
            .slice(index + 1)
            .some((b) => crosses(a, { x: a.x + a.width, y: a.y + a.height }, b)),
        ),
      ).toEqual([])
    },
  )

  it('ends the keys into one column as one trunk, at that column', async () => {
    const { input, cards, routes } = await drawn()
    const parcel = cards.get('public.parcel') as Card
    const into = input.edges.filter((edge) => edge.to === 'public.parcel')
    expect(into.length).toBe(16)
    const ends = new Set(into.map((edge) => JSON.stringify(routes.get(edge.id)?.at(-1))))
    expect(ends.size).toBe(1)
    const [end] = [...ends].map((each) => JSON.parse(each) as { x: number; y: number })
    expect(end?.x).toBe(parcel.x)
    // Their last stretch up or down is shared.
    const turns = new Set(into.map((edge) => routes.get(edge.id)?.at(-2)?.x))
    expect(turns.size).toBeLessThan(4)
  })

  it('cuts a long column into several, the referenced to the right', async () => {
    const { cards } = await drawn({ cols: 'all' })
    const scans = [...cards].filter(([id]) => id.includes('parcel_scan'))
    expect(new Set(scans.map(([, card]) => card.x)).size).toBeGreaterThan(1)
    const parcel = cards.get('public.parcel') as Card
    expect(scans.every(([, card]) => card.x + card.width < parcel.x)).toBe(true)
  })

  it('is the same each time it is asked for, and kept', async () => {
    const input = arrangeInput(settings(), everything)
    const first = await arrange(input)
    expect(known(keyOf(input))).toBe(first)
    expect(recent()[0]).toBeDefined()
    const reversed = { ...input, boxes: input.boxes.toReversed(), edges: input.edges.toReversed() }
    expect(keyOf(reversed)).toBe(keyOf(input))
    expect(toElk(reversed)).toEqual(toElk(input))
    // Asked for twice at once, it is worked out once.
    const other = { ...input, edges: input.edges.slice(1) }
    const again = arrange(other)
    expect(arrange(other)).toBe(again)
    await again
  })

  it('falls back to rows when the layout cannot be run, and tries again later', async () => {
    const { default: Elk } = await import('elkjs/lib/elk-api.js')
    const fail = vi.spyOn(Elk.prototype, 'layout').mockRejectedValueOnce(new Error('no worker'))
    const whole = arrangeInput(settings(), everything)
    const input = { ...whole, edges: whole.edges.slice(2) }
    const rows = await arrange(input)
    fail.mockRestore()
    expect(rows.routes.size).toBe(0)
    expect(rows.rects).toEqual(inRows(input).rects)
    const cards = new Map(
      input.boxes.map((box) => [
        box.id,
        { ...(rows.rects.get(box.id) as Rect), columns: box.columns },
      ]),
    )
    const routes = routesFor(cards, input.edges, [rows])
    expect(under(cards, routes as never)).toEqual([])
  })
})

describe('lines after a table is moved', () => {
  it('keeps the routes that still hold and finds the others around the tables', async () => {
    const { input, arrangement, cards, routes } = await drawn()
    const moved = 'public.parcel_scan_3'
    const was = cards.get(moved) as Card
    // Where a drag would leave it: the nearest spot clear of the others.
    const wanted = { ...was, x: was.x - 400, y: was.y + 37 }
    const spot = freeSpot(
      wanted,
      [...cards].flatMap(([id, card]) => (id === moved ? [] : [card])),
    )
    const next = new Map(cards).set(moved, { ...was, ...spot })
    const after = routesFor(next, input.edges, [arrangement])
    expect(under(next, after as never)).toEqual([])
    expect(rightAngled(after.values())).toBe(true)
    const kept = input.edges.filter((edge) => after.get(edge.id) === routes.get(edge.id))
    expect(kept.length).toBeGreaterThan(input.edges.length / 2)
    expect(kept.map((edge) => edge.from)).not.toContain(moved)
    // With no layout to go by, every line is found the same way twice.
    const cold = routesFor(next, input.edges, [])
    expect(under(next, cold as never)).toEqual([])
    expect(cold).toEqual(routesFor(next, input.edges, []))
  })

  it('sends a line round a table put down on its way, though neither of its own moved', async () => {
    const { input, arrangement, cards, routes } = await drawn()
    const [id, route] = [...routes].find(([, each]) => each.length > 3) ?? ['', []]
    const [a, b] = segmentsOf(route).toSorted(
      ([p, q], [r, t]) => Math.hypot(t.x - r.x, t.y - r.y) - Math.hypot(q.x - p.x, q.y - p.y),
    )[0] ?? [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]
    const other = cards.get('public.notice') as Card
    const next = new Map(cards).set('public.notice', {
      ...other,
      x: (a.x + b.x) / 2 - other.width / 2,
      y: (a.y + b.y) / 2 - other.height / 2,
    })
    const after = routesFor(next, input.edges, [arrangement])
    expect(after.get(id)).not.toEqual(route)
  })

  it('draws the lines in hand under no table while they move', async () => {
    const { input, cards, routes } = await drawn()
    expect(whileDragging(cards, input.edges, routes, new Set())).toBe(routes)
    const during = whileDragging(cards, input.edges, routes, new Set(['public.van']))
    expect(under(cards, during as never)).toEqual([])
    // Held over another table: its lines wait to be let go rather than cross it.
    const van = cards.get('public.van') as Card
    const other = cards.get('public.depot') as Card
    const over = new Map(cards).set('public.van', { ...van, x: other.x + 8, y: other.y + 8 })
    const held = whileDragging(over, input.edges, routes, new Set(['public.van']))
    const others = [...held].flatMap(([id, route]) => {
      const edge = input.edges.find((each) => each.id === id)
      return [...over].flatMap(([table_, rect]) =>
        table_ !== edge?.from &&
        table_ !== edge?.to &&
        segmentsOf(route).some(([a, b]) => crosses(a, b, rect))
          ? [`${id} under ${table_}`]
          : [],
      )
    })
    expect(others).toEqual([])
  })
})

const port = (x: number, y: number, out: -1 | 1, trunk = `${x} ${y}`): Terminal => ({
  x,
  y,
  out,
  trunk,
})

describe('the router', () => {
  const boxes = [
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 200, y: -50, width: 100, height: 200 },
    { x: 400, y: 0, width: 100, height: 100 },
  ]

  it('goes round a table in the way', () => {
    const route = routeWires(boxes, [
      { id: 'a', from: port(100, 50, 1), into: port(400, 50, -1) },
    ]).get('a')
    expect(route?.[0]).toEqual({ x: 100, y: 50 })
    expect(route?.at(-1)).toEqual({ x: 400, y: 50 })
    expect(
      route && under(new Map([['mid', boxes[1] as Rect]]), new Map([['a', route as never]])),
    ).toEqual([])
  })

  it('keeps lines with different ends off each other', () => {
    const routes = routeWires(boxes, [
      { id: 'a', from: port(100, 40, 1), into: port(400, 40, -1) },
      { id: 'b', from: port(100, 60, 1), into: port(400, 60, -1) },
    ])
    const [a = [], b = []] = [...routes.values()]
    // No stretch of one runs along a stretch of the other.
    const along = segmentsOf(a).some(([p, q]) =>
      segmentsOf(b).some(([r, s]) => {
        const axis =
          p.x === q.x && r.x === s.x && p.x === r.x
            ? 'y'
            : p.y === q.y && r.y === s.y && p.y === r.y
              ? 'x'
              : undefined
        if (axis === undefined) return false
        const low = Math.max(Math.min(p[axis], q[axis]), Math.min(r[axis], s[axis]))
        return Math.min(Math.max(p[axis], q[axis]), Math.max(r[axis], s[axis])) - low > 1
      }),
    )
    expect(along).toBe(false)
  })

  it('runs under a table only where an end is covered, and draws nothing for no wires', () => {
    const walled = [{ x: 90, y: -100, width: 400, height: 300 }]
    const wire = { id: 'a', from: port(100, 50, 1), into: port(400, 50, -1) }
    const route = routeWires(walled, [wire]).get('a') ?? []
    expect([route[0], route.at(-1)]).toEqual([wire.from, wire.into].map(({ x, y }) => ({ x, y })))
    expect(rightAngled([route])).toBe(true)
    expect(routeWires(boxes, []).size).toBe(0)
    expect(elbow(port(0, 0, 1), port(100, 50, 1))[1]?.x).toBe(116)
    expect(elbow(port(0, 0, -1), port(100, 50, -1))[1]?.x).toBe(-16)
  })
})

describe('the pieces', () => {
  it('spreads keys into unlisted columns down the header, sharing where they share a key', () => {
    const edges = allEdges(depot).filter((edge) => edge.from === 'public.parcel_claim')
    const anchors = anchorsOf(new Map(), edges)
    const froms = edges.map((edge) => anchors.get(edge.id)?.from ?? 0)
    expect(new Set(froms).size).toBe(2)
    expect(Math.max(...froms)).toBeLessThan(46)
  })

  it('layers the referenced after what references them, cutting a cycle', () => {
    const boxes = ['a', 'b', 'c'].map((id) => ({ id, size: 10 }))
    const layers = layersOf(
      boxes,
      [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a' },
        { from: 'c', to: 'c' },
      ],
      { longest: 100, gap: 0 },
    )
    expect(layers.get('a')).toBeLessThan(layers.get('b') ?? 0)
  })

  it('rounds corners, names the longest run and finds the lines at a point', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 10 },
      { x: 120, y: 10 },
    ]
    expect(roundedPath(route)).toBe('M0 0L95 0Q100 0 100 5L100 5Q100 10 105 10L120 10')
    expect(roundedPath([])).toBe('')
    const size = { width: 40, height: 10 }
    expect(labelSpot(route, size, [])).toEqual({ x: 30, y: -5, ...size })
    // A table over the middle of the longest run: the name moves along it.
    expect(labelSpot(route, size, [{ x: 40, y: -20, width: 20, height: 40 }])?.x).not.toBe(30)
    expect(labelSpot(route, size, [{ x: -50, y: -50, width: 300, height: 100 }])).toBeUndefined()
    expect(labelSpot([], size, [])).toBeUndefined()
    const routes = new Map([
      ['a', route],
      [
        'b',
        [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
        ],
      ],
    ])
    expect(linesAt(routes, { x: 20, y: 2 }, 3)).toEqual(['a', 'b'])
    expect(linesAt(routes, { x: 100, y: 6 }, 3)).toEqual(['a'])
    expect(simplify([...route.slice(0, 2), { x: 100, y: 0 }, { x: 140, y: 0 }])).toHaveLength(2)
    expect(endOf({ x: 0, y: 0 }, { x: 0, y: -9 })).toEqual({ x: 0, y: 0, out: -1, vertical: true })
  })
})

describe('a layout worker that cannot run', () => {
  const input = () => {
    const whole = arrangeInput(settings(), everything)
    return { ...whole, edges: whole.edges.slice(5) }
  }

  it('gives rows when its script cannot be loaded, without keeping them', async () => {
    // A worker whose script is missing: it says so and answers nothing.
    class Dead {
      private fail = (): void => {}
      addEventListener(_: 'error', listener: () => void): void {
        this.fail = listener
      }
      postMessage(): void {
        queueMicrotask(() => this.fail())
      }
      terminate(): void {}
    }
    const stand = globalThis.Worker
    vi.resetModules()
    globalThis.Worker = Dead as unknown as typeof Worker
    const fresh = await import('./engine.ts')
    const rows = await fresh.arrange(input())
    expect(rows.rects).toEqual(inRows(input()).rects)
    expect(fresh.known(fresh.keyOf(input()))).toBeUndefined()
    globalThis.Worker = stand
    expect((await fresh.arrange(input())).routes.size).toBeGreaterThan(0)
  })

  it('gives up on a layout that never answers', async () => {
    const { default: Elk } = await import('elkjs/lib/elk-api.js')
    const silent = vi
      .spyOn(Elk.prototype, 'layout')
      .mockReturnValueOnce(new Promise<never>(() => {}))
    vi.useFakeTimers()
    const whole = input()
    const asked = { ...whole, edges: whole.edges.slice(1) }
    const rows = arrange(asked)
    await vi.advanceTimersByTimeAsync(TIME_LIMIT)
    await expect(rows).resolves.toMatchObject({ routes: new Map() })
    vi.useRealTimers()
    silent.mockRestore()
  })
})
