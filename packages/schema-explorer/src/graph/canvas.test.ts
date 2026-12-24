import { describe, expect, it } from 'vitest'

import { groupDomains } from '../grouping.ts'
import { joinTree } from '../path.ts'
import { database, table } from '../testing/fixtures.ts'
import {
  addTables,
  arrangeInput,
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
  type Settings,
} from './canvas.ts'
import { shapeOf } from './geometry.ts'
import { arrange } from './route/engine.ts'

const main = database()
const settings = settingsOf(main, {})
const empty: Canvas = { tables: [], hidden: [] }
const ids = (canvas: Canvas) => canvas.tables.map((each) => each.id).toSorted()
const at = (canvas: Canvas, id: string) => canvas.tables.find((each) => each.id === id)
const laidOut = async (view: Settings, canvas: Canvas) =>
  relayout(view, canvas, await arrange(arrangeInput(view, canvas)))

describe('the canvas', () => {
  it('starts around a table, a domain or empty', async () => {
    const booking = settingsOf(main, { table: 'public.booking' })
    const around = canvasOf(booking, {}, [])
    expect(around.unplaced).toBe(true)
    expect(ids(around.canvas)).toContain('public.guest')
    const laid = await laidOut(booking, around.canvas)
    expect(at(laid, 'public.guest')?.x).toBeGreaterThan(at(laid, 'public.booking')?.x ?? 0)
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

  it('moves, and lays out again around what is pinned', async () => {
    let canvas = addTables(settings, empty, ['public.booking', 'public.guest'])
    canvas = move(canvas, new Map([['public.booking', { x: 500, y: 500 }]]))
    expect(at(canvas, 'public.booking')).toMatchObject({ x: 500, y: 500 })
    const kept = await laidOut(settings, pin(canvas, ['public.booking'], true))
    expect(at(kept, 'public.booking')).toMatchObject({ x: 500, y: 500 })
    const free = await laidOut(settings, canvas)
    expect(at(free, 'public.booking')?.x).toBeLessThan(at(free, 'public.guest')?.x ?? 0)
    const down = await laidOut(settingsOf(main, { dir: 'down' }), canvas)
    expect(at(down, 'public.booking')?.y).toBeLessThan(at(down, 'public.guest')?.y ?? 0)
  })

  it('keeps a table laid out clear of a pinned one in its way', async () => {
    const canvas: Canvas = {
      tables: [
        { id: 'public.tenant', x: 0, y: 0, pinned: true },
        { id: 'public.booking', x: 900, y: 900, pinned: false },
      ],
      hidden: [],
    }
    for (const view of [{}, { dir: 'down' as const }]) {
      const laid = await laidOut(settingsOf(main, view), canvas)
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
