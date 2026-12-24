import { describe, expect, it } from 'vitest'

import { groupDomains } from '../grouping.ts'
import { joinTree } from '../path.ts'
import { database, table } from '../testing/fixtures.ts'
import {
  addTables,
  canvasOf,
  collapse,
  collapsible,
  decodeCanvas,
  encodeCanvas,
  expand,
  expandable,
  freePlace,
  hide,
  isolate,
  linesBetween,
  MAX_CANVAS,
  move,
  neighbours,
  pin,
  relayout,
  settingsOf,
  type Canvas,
} from './canvas.ts'
import { endsOf, shapeOf } from './geometry.ts'

const main = database()
const settings = settingsOf(main, {})
const empty: Canvas = { tables: [], hidden: [] }
const ids = (canvas: Canvas) => canvas.tables.map((each) => each.id).toSorted()
const at = (canvas: Canvas, id: string) => canvas.tables.find((each) => each.id === id)

describe('the canvas', () => {
  it('starts around a table, a domain or empty', () => {
    const around = canvasOf(settingsOf(main, { table: 'public.booking' }), {}, [])
    expect(ids(around.canvas)).toContain('public.guest')
    expect(at(around.canvas, 'public.guest')?.x).toBeGreaterThan(0)
    const domains = groupDomains(main)
    const finance = canvasOf(settings, { domain: 'finance' }, domains)
    expect(ids(finance.canvas)).toContain('finance.invoice')
    expect(canvasOf(settings, {}, domains).canvas).toEqual(empty)
  })

  it('survives being written into a link, dropping what the database no longer has', () => {
    const canvas: Canvas = {
      tables: [
        { id: 'public.booking', x: 10.4, y: -20, pinned: true },
        { id: 'finance.invoice', x: 0, y: 0, pinned: false },
      ],
      hidden: ['public.guest'],
    }
    const text = encodeCanvas(main, canvas)
    expect(text).toBe('booking*10*-20*p~finance.invoice*0*0~!guest')
    expect(decodeCanvas(main, `${text}~gone*1*1~%E0%A4*1*1`)).toEqual({
      tables: [{ id: 'public.booking', x: 10, y: -20, pinned: true }, canvas.tables[1]],
      hidden: ['public.guest'],
    })
    const odd = database({ tables: [table('a', { name: 'we*ird~.name' })] })
    const held = { tables: [{ id: 'public.we*ird~.name', x: 1, y: 2, pinned: false }], hidden: [] }
    expect(decodeCanvas(odd, encodeCanvas(odd, held))).toEqual(held)
  })

  it('expands a table with what is joined to it, on the side the key points', () => {
    const start = addTables(settings, empty, ['public.booking'])
    expect(expandable(settings, start, 'public.booking')).toHaveLength(4)
    const grown = expand(settings, start, 'public.booking')
    expect(grown.tables).toHaveLength(5)
    expect(at(grown, 'public.guest')?.x).toBeGreaterThan(at(grown, 'public.booking')?.x ?? 0)
    expect(at(grown, 'public.booking_line')?.x).toBeLessThan(0)
    const places = new Set(grown.tables.map((each) => `${each.x},${each.y}`))
    expect(places.size).toBe(5)
    expect(expand(settings, grown, 'public.booking')).toBe(grown)
  })

  it('collapses only what is there for the sake of one table, and not what is pinned', () => {
    let canvas = expand(settings, addTables(settings, empty, ['public.booking']), 'public.booking')
    canvas = pin(canvas, ['public.guest'], true)
    expect(collapsible(settings, canvas, 'public.booking')).not.toContain('public.guest')
    expect(ids(collapse(settings, canvas, 'public.booking'))).toEqual([
      'public.booking',
      'public.guest',
    ])
  })

  it('hides tables so that expanding does not bring them back, until they are added', () => {
    const grown = expand(settings, addTables(settings, empty, ['public.booking']), 'public.booking')
    const less = hide(grown, ['public.guest'])
    expect(less.hidden).toEqual(['public.guest'])
    expect(expandable(settings, less, 'public.booking')).toEqual([])
    expect(addTables(settings, less, ['public.guest']).hidden).toEqual([])
  })

  it('isolates a table with its neighbours', () => {
    const canvas = addTables(settings, empty, [
      'public.booking',
      'public.booking_line',
      'public.property',
    ])
    expect(ids(isolate(settings, canvas, ['public.booking']))).toEqual([
      'public.booking',
      'public.booking_line',
    ])
  })

  it('moves, and lays out again around what is pinned', () => {
    let canvas = addTables(settings, empty, ['public.booking', 'public.guest'])
    canvas = move(canvas, new Map([['public.booking', { x: 500, y: 500 }]]))
    expect(at(canvas, 'public.booking')).toMatchObject({ x: 500, y: 500 })
    const kept = relayout(settings, pin(canvas, ['public.booking'], true))
    expect(at(kept, 'public.booking')).toMatchObject({ x: 500, y: 500 })
    const free = relayout(settings, canvas)
    expect(at(free, 'public.booking')?.x).toBeLessThan(at(free, 'public.guest')?.x ?? 0)
    const down = relayout(settingsOf(main, { dir: 'down' }), canvas)
    expect(at(down, 'public.booking')?.y).toBeLessThan(at(down, 'public.guest')?.y ?? 0)
  })

  it('keeps a table laid out clear of a pinned one in its way', () => {
    const canvas: Canvas = {
      tables: [
        { id: 'public.tenant', x: 0, y: 0, pinned: true },
        { id: 'public.booking', x: 900, y: 900, pinned: false },
      ],
      hidden: [],
    }
    for (const view of [{}, { dir: 'down' as const }]) {
      const laid = relayout(settingsOf(main, view), canvas)
      expect(at(laid, 'public.booking')).not.toMatchObject({ x: 0, y: 0 })
    }
  })

  it('draws a line into a hub only when the hub is asked about', () => {
    const shown = new Set(['public.tenant', 'public.booking'])
    expect(linesBetween(settings, shown)).toEqual({ edges: [], hiddenHubEdges: 1 })
    expect(linesBetween(settings, shown, new Set(['public.tenant'])).edges).toHaveLength(1)
    expect(linesBetween(settingsOf(main, { hubs: 'show' }), shown).edges).toHaveLength(1)
    expect(neighbours(settings, 'public.tenant').before.length).toBeGreaterThan(5)
    expect(neighbours(settings, 'public.booking').after).toEqual(['public.guest'])
  })

  it('finds a free place, wrapping a tall column', () => {
    const size = { width: 100, height: 400 }
    const anchor = { x: 0, y: 0, ...size }
    const taken = [anchor]
    const places = [1, 2, 3, 4].map(() => {
      const position = freePlace(taken, anchor, 1, size, false)
      taken.push({ ...position, ...size })
      return position
    })
    expect(new Set(places.map((each) => each.x)).size).toBeGreaterThan(1)
    expect(freePlace([], undefined, 1, size, false)).toEqual({ x: 0, y: 0 })
    expect(freePlace([anchor], anchor, -1, size, true).y).toBeLessThan(0)
  })

  it('holds no more than its limit', () => {
    const big = database({
      tables: Array.from({ length: MAX_CANVAS + 5 }, (_, index) => table(`t${index}`)),
    })
    const all = big.tables.map((each) => each.id)
    expect(addTables(settingsOf(big, {}), empty, all).tables).toHaveLength(MAX_CANVAS)
  })
})

describe('shapes and ends', () => {
  const booking = main.byId.get('public.booking')

  it('lists keys, everything or the name alone', () => {
    if (booking === undefined) throw new Error('no table')
    const options = { hiddenHubs: undefined, crowded: false }
    expect(shapeOf(booking, { ...options, cols: undefined }).columns).toHaveLength(3)
    expect(shapeOf(booking, { ...options, cols: 'all' }).unlisted).toBe(0)
    const named = shapeOf(booking, { ...options, cols: undefined, crowded: true })
    expect(named.columns).toEqual([])
    expect(named.height).toBeLessThan(shapeOf(booking, { ...options, cols: 'keys' }).height)
  })

  it('meets a table at its column, on the sides that face', () => {
    const columns = booking?.columns ?? []
    const left = { x: 0, y: 0, width: 100, height: 100, columns }
    const right = { ...left, x: 300 }
    const ends = endsOf(left, 'tenant_id', right, 'nothing')
    expect([ends.source.out, ends.target.out]).toEqual([1, -1])
    expect(ends.source.y).toBeGreaterThan(ends.target.y)
    expect(endsOf(right, undefined, left, undefined).source.out).toBe(-1)
    expect(endsOf(left, undefined, left, undefined).target.out).toBe(1)
  })
})

describe('ends of a drawing that runs downwards', () => {
  const above = { x: 0, y: 0, width: 200, height: 100, columns: [] }
  const below = { ...above, y: 200 }

  it('leaves by the bottom and arrives by the top, whichever way round', () => {
    const down = endsOf(above, undefined, below, undefined, true)
    expect(down.source).toEqual({ x: 100, y: 100, out: 1, vertical: true })
    expect(down.target).toEqual({ x: 100, y: 200, out: -1, vertical: true })
    expect(endsOf(below, undefined, above, undefined, true).source.out).toBe(-1)
  })

  it('keeps to the sides where one table is beside the other, or running across', () => {
    const beside = { ...above, x: 400 }
    expect(endsOf(above, undefined, beside, undefined, true).source.vertical).toBeUndefined()
    expect(endsOf(above, undefined, below, undefined).source.vertical).toBeUndefined()
  })
})

describe('joinTree', () => {
  it('reaches each selected table from what is already joined', () => {
    const tree = joinTree(main, ['public.booking_line', 'public.guest', 'finance.invoice'])
    expect(tree.steps.map((step) => step.to)).toEqual([
      'public.booking',
      'public.guest',
      'finance.invoice',
    ])
    expect(tree.unreached).toEqual([])
    const apart = database({ tables: [table('a'), table('b')] })
    expect(joinTree(apart, ['public.a', 'public.b']).unreached).toEqual(['public.b'])
    expect(joinTree(apart, []).steps).toEqual([])
  })
})
