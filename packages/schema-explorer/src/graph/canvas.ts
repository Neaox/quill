/**
 * The tables on the canvas and where they are, and every way a reader changes
 * that. Each change is a pure function from one canvas to the next, so undo is
 * going back to an earlier value and sharing is writing the value in a URL.
 */
import type { Domain } from '../grouping.ts'
import type { Database } from '../model.ts'
import type { ExplorerState, ViewSettings } from '../view-state.ts'
import { MOST_WITH_COLUMNS, shapeOf, type Rect, type TableShape } from './geometry.ts'
import { hubTables } from '../hubs.ts'
import { allEdges, domainGraph, neighbourhood, type Edge } from './graph.ts'
import { freeSpot, GAP, isFree, pushed } from './space.ts'
import type { ArrangeInput, Arrangement } from './route/arrange.ts'

export const MAX_CANVAS = 100

export interface Position {
  readonly x: number
  readonly y: number
}
/** Between a table and the ones placed beside it. */
const BESIDE = 96
/** A column of added tables taller than this continues beside itself. */
const COLUMN_LIMIT = 900

export interface CanvasTable extends Position {
  readonly id: string
  /** Stays where it is through a re-layout or a collapse. */
  readonly pinned: boolean
}

export interface Canvas {
  readonly tables: readonly CanvasTable[]
  /** Taken off by the reader, and so not brought back by expanding. */
  readonly hidden: readonly string[]
}

export interface Settings {
  readonly database: Database
  readonly showHubs: boolean
  /** Laid out top to bottom. */
  readonly down: boolean
  readonly cols: ExplorerState['cols']
  /** The table the view was opened around, whose own lines are always drawn. */
  readonly centre: string | undefined
}

export const settingsOf = (
  database: Database,
  state: ViewSettings<'hubs' | 'dir' | 'cols' | 'table'>,
): Settings => ({
  database,
  showHubs: state.hubs === 'show',
  down: state.dir === 'down',
  cols: state.cols,
  centre: state.table !== undefined && database.byId.has(state.table) ? state.table : undefined,
})

// ---------------------------------------------------------------------------
// Lines and sizes
// ---------------------------------------------------------------------------

/**
 * Whether a key is drawn: a line into a hub table says nothing, unless that
 * table is one the reader is asking about (`revealed`).
 */
function drawn(settings: Settings, hubs: ReadonlySet<string>, revealed: ReadonlySet<string>) {
  return (edge: Edge): boolean =>
    settings.showHubs || !hubs.has(edge.to) || revealed.has(edge.to) || edge.to === settings.centre
}

/**
 * The keys between the tables given, and how many from them into hub tables are
 * left out, whether or not the hub is one of those tables.
 */
export function linesBetween(
  settings: Settings,
  ids: ReadonlySet<string>,
  revealed: ReadonlySet<string> = new Set(),
): { readonly edges: readonly Edge[]; readonly hiddenHubEdges: number } {
  const from = allEdges(settings.database).filter((edge) => ids.has(edge.from))
  const isDrawn = drawn(settings, hubTables(settings.database), revealed)
  return {
    edges: from.filter((edge) => ids.has(edge.to) && isDrawn(edge)),
    hiddenHubEdges: from.filter((edge) => !isDrawn(edge)).length,
  }
}

export function shapes(
  settings: Settings,
  ids: readonly string[],
): ReadonlyMap<string, TableShape> {
  const hiddenHubs = settings.showHubs ? undefined : hubTables(settings.database)
  const crowded = ids.length > MOST_WITH_COLUMNS
  return new Map(
    ids.flatMap((id) => {
      const table = settings.database.byId.get(id)
      return table === undefined
        ? []
        : [
            [
              id,
              shapeOf(table, {
                cols: settings.cols,
                hiddenHubs,
                crowded: crowded && id !== settings.centre,
              }),
            ] as const,
          ]
    }),
  )
}

/** The tables joined to one: those that reference it (`before`) and that it references. */
export function neighbours(
  settings: Settings,
  id: string,
): { readonly before: readonly string[]; readonly after: readonly string[] } {
  const edges = allEdges(settings.database).filter(
    drawn(settings, hubTables(settings.database), new Set([id])),
  )
  const after = new Set(edges.filter((e) => e.from === id && e.to !== id).map((e) => e.to))
  const before = new Set(
    edges.filter((e) => e.to === id && e.from !== id && !after.has(e.from)).map((e) => e.from),
  )
  return { before: [...before], after: [...after] }
}

// ---------------------------------------------------------------------------
// Placing
// ---------------------------------------------------------------------------

const turn = <T extends Rect>(rect: T): T => ({
  ...rect,
  x: rect.y,
  y: rect.x,
  width: rect.height,
  height: rect.width,
})

/** A free place for a table: in a column beside its anchor, or beside everything. */
export function freePlace(
  taken: readonly Rect[],
  anchor: Rect | undefined,
  side: -1 | 1,
  size: { readonly width: number; readonly height: number },
  down: boolean,
): Position {
  // Top to bottom is left to right turned on its side.
  if (down) {
    const turned = freePlace(
      taken.map(turn),
      anchor === undefined ? undefined : turn(anchor),
      side,
      { width: size.height, height: size.width },
      false,
    )
    return { x: turned.y, y: turned.x }
  }
  const right = Math.max(0, ...taken.map((rect) => rect.x + rect.width))
  const top = anchor?.y ?? Math.min(0, ...taken.map((rect) => rect.y))
  let x =
    anchor === undefined
      ? taken.length === 0
        ? 0
        : right + BESIDE
      : side === 1
        ? anchor.x + anchor.width + BESIDE
        : anchor.x - size.width - BESIDE
  let y = top
  for (;;) {
    const candidate = { x, y, ...size }
    const blocking = taken.find((rect) => !isFree(candidate, [rect]))
    if (blocking === undefined) return { x, y }
    y = blocking.y + blocking.height + GAP
    if (y - top > COLUMN_LIMIT) {
      x += side * (size.width + BESIDE / 2)
      y = top
    }
  }
}

function rects(settings: Settings, tables: readonly CanvasTable[]): ReadonlyMap<string, Rect> {
  const sizes = shapes(
    settings,
    tables.map((table) => table.id),
  )
  return new Map(
    tables.flatMap((table) => {
      const shape = sizes.get(table.id)
      return shape === undefined
        ? []
        : [[table.id, { x: table.x, y: table.y, width: shape.width, height: shape.height }]]
    }),
  )
}

/** What the layout is asked for: the canvas's tables and the lines between them. */
export function arrangeInput(
  settings: Settings,
  canvas: Canvas,
  groupOf: (id: string) => string = () => '',
): ArrangeInput {
  const ids = canvas.tables.map((table) => table.id)
  const sizes = shapes(settings, ids)
  return {
    boxes: ids.flatMap((id) => {
      const shape = sizes.get(id)
      return shape === undefined
        ? []
        : [
            {
              id,
              group: groupOf(id),
              width: shape.width,
              height: shape.height,
              columns: shape.columns,
            },
          ]
    }),
    edges: linesBetween(settings, new Set(ids)).edges,
    down: settings.down,
  }
}

/**
 * The canvas with no table on or against another: each that was is moved to
 * the nearest free spot. Pinned tables keep their places first and those just
 * `moved` give way to all the rest.
 */
export function settle(
  settings: Settings,
  canvas: Canvas,
  moved: ReadonlySet<string> = new Set(),
): Canvas {
  const sizes = rects(settings, canvas.tables)
  const rank = (table: CanvasTable): number => (moved.has(table.id) ? 2 : table.pinned ? 0 : 1)
  const taken: Rect[] = []
  const spots = new Map<string, Position>()
  let shifted = false
  for (const table of canvas.tables.toSorted((a, b) => rank(a) - rank(b))) {
    const rect = sizes.get(table.id)
    if (rect === undefined) continue
    const spot = freeSpot(rect, taken)
    shifted ||= spot.x !== rect.x || spot.y !== rect.y
    spots.set(table.id, spot)
    taken.push({ ...rect, ...spot })
  }
  return shifted
    ? { ...canvas, tables: canvas.tables.map((table) => ({ ...table, ...spots.get(table.id) })) }
    : canvas
}

/** Puts the canvas as the layout has it, leaving pinned tables where they are. */
export function relayout(settings: Settings, canvas: Canvas, arrangement: Arrangement): Canvas {
  return settle(settings, {
    ...canvas,
    tables: canvas.tables.map((table) => {
      if (table.pinned) return table
      const { x, y } = arrangement.rects.get(table.id) ?? table
      return { ...table, x, y }
    }),
  })
}

/** Moves tables one step, each past whatever it would otherwise land on. */
export function nudge(
  settings: Settings,
  canvas: Canvas,
  ids: ReadonlySet<string>,
  dx: number,
  dy: number,
): Canvas {
  const sizes = rects(settings, canvas.tables)
  const still = [...sizes].filter(([id]) => !ids.has(id)).map(([, rect]) => rect)
  const to = new Map<string, Position>()
  for (const [id, rect] of sizes) {
    if (!ids.has(id)) continue
    const spot = pushed({ ...rect, x: rect.x + dx, y: rect.y + dy }, still, dx, dy)
    to.set(id, spot)
    still.push({ ...rect, ...spot })
  }
  return move(canvas, to)
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

/** Puts tables on the canvas, each beside a table already there that it is joined to. */
export function addTables(
  settings: Settings,
  canvas: Canvas,
  ids: readonly string[],
  beside?: string,
): Canvas {
  const wanted = ids.filter(
    (id) => settings.database.byId.has(id) && !canvas.tables.some((table) => table.id === id),
  )
  const added = [...new Set(wanted)].slice(0, Math.max(0, MAX_CANVAS - canvas.tables.length))
  if (added.length === 0) return canvas
  const tables = [...canvas.tables]
  const sizes = shapes(settings, [...tables.map((table) => table.id), ...added])
  const taken = [...rects(settings, tables).values()]
  for (const id of added) {
    const joined = neighbours(settings, id)
    const anchor =
      beside ??
      [...joined.after, ...joined.before].find((other) => tables.some((t) => t.id === other))
    // One that references its anchor goes before it, one it references after it.
    const side = anchor !== undefined && joined.after.includes(anchor) ? -1 : 1
    const size = sizes.get(id) ?? { width: 0, height: 0 }
    const rect = anchor === undefined ? undefined : rects(settings, tables).get(anchor)
    const position = freePlace(taken, rect, side, size, settings.down)
    tables.push({ id, ...position, pinned: false })
    taken.push({ ...position, width: size.width, height: size.height })
  }
  return { tables, hidden: canvas.hidden.filter((id) => !added.includes(id)) }
}

/** The neighbours of a table that expanding it would add. */
export function expandable(settings: Settings, canvas: Canvas, id: string): readonly string[] {
  const { before, after } = neighbours(settings, id)
  const present = new Set([...canvas.tables.map((table) => table.id), ...canvas.hidden])
  return [...before, ...after].filter((other) => !present.has(other))
}

export function expand(settings: Settings, canvas: Canvas, id: string): Canvas {
  return addTables(settings, canvas, expandable(settings, canvas, id), id)
}

/** The neighbours collapsing a table would take off: those on the canvas only for its sake. */
export function collapsible(settings: Settings, canvas: Canvas, id: string): readonly string[] {
  const present = new Set(canvas.tables.map((table) => table.id))
  const kept = new Set(canvas.tables.filter((table) => table.pinned).map((table) => table.id))
  const { before, after } = neighbours(settings, id)
  return [...before, ...after].filter((other) => {
    if (!present.has(other) || kept.has(other) || other === settings.centre) return false
    const joined = neighbours(settings, other)
    return [...joined.before, ...joined.after].every((each) => each === id || !present.has(each))
  })
}

const without = (canvas: Canvas, ids: ReadonlySet<string>): readonly CanvasTable[] =>
  canvas.tables.filter((table) => !ids.has(table.id))

export function collapse(settings: Settings, canvas: Canvas, id: string): Canvas {
  return { ...canvas, tables: without(canvas, new Set(collapsible(settings, canvas, id))) }
}

export function hide(canvas: Canvas, ids: readonly string[]): Canvas {
  const gone = new Set(ids)
  return {
    tables: without(canvas, gone),
    hidden: [...new Set([...canvas.hidden, ...ids])],
  }
}

/** Keeps the tables given and what is joined directly to them. */
export function isolate(settings: Settings, canvas: Canvas, ids: readonly string[]): Canvas {
  const keep = new Set(ids)
  for (const id of ids) {
    const { before, after } = neighbours(settings, id)
    for (const other of [...before, ...after]) keep.add(other)
  }
  return { ...canvas, tables: canvas.tables.filter((table) => keep.has(table.id)) }
}

export function pin(canvas: Canvas, ids: readonly string[], pinned: boolean): Canvas {
  const chosen = new Set(ids)
  return {
    ...canvas,
    tables: canvas.tables.map((table) => (chosen.has(table.id) ? { ...table, pinned } : table)),
  }
}

export function move(canvas: Canvas, to: ReadonlyMap<string, Position>): Canvas {
  return {
    ...canvas,
    tables: canvas.tables.map((table) => ({ ...table, ...to.get(table.id) })),
  }
}

// ---------------------------------------------------------------------------
// From the view state and back
// ---------------------------------------------------------------------------

const encodeName = (name: string): string =>
  encodeURIComponent(name).replaceAll(/[.*~!]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)

const encodeId = (database: Database, id: string): string => {
  const table = database.byId.get(id)
  if (table === undefined) return ''
  return table.schema === 'public'
    ? encodeName(table.name)
    : `${encodeName(table.schema)}.${encodeName(table.name)}`
}

function decodeId(text: string): string | undefined {
  const parts = text.split('.')
  try {
    const [first, second] = parts.map((part) => decodeURIComponent(part))
    return second === undefined ? `public.${first}` : `${first}.${second}`
  } catch {
    // A link cut short can end inside an escape.
    return undefined
  }
}

/** `name*x*y` or `name*x*y*p` for each table and `!name` for each hidden one, `~` between. */
export function encodeCanvas(database: Database, canvas: Canvas): string {
  return [
    ...canvas.tables.map((table) =>
      [
        encodeId(database, table.id),
        Math.round(table.x),
        Math.round(table.y),
        ...(table.pinned ? ['p'] : []),
      ].join('*'),
    ),
    ...canvas.hidden.map((id) => `!${encodeId(database, id)}`),
  ].join('~')
}

/** Tables the database no longer has are dropped, so an old link still opens. */
export function decodeCanvas(database: Database, text: string): Canvas {
  const tables: CanvasTable[] = []
  const hidden: string[] = []
  const seen = new Set<string>()
  for (const entry of text.split('~')) {
    const [name = '', x, y, flag] = entry.split('*')
    const off = name.startsWith('!')
    const id = decodeId(off ? name.slice(1) : name)
    if (id === undefined || !database.byId.has(id) || seen.has(id)) continue
    seen.add(id)
    if (off) hidden.push(id)
    else if (tables.length < MAX_CANVAS) {
      const at = [Number(x), Number(y)].map((value) => (Number.isFinite(value) ? value : 0))
      tables.push({ id, x: at[0] ?? 0, y: at[1] ?? 0, pinned: flag === 'p' })
    }
  }
  return { tables, hidden }
}

/**
 * The canvas a view state describes: the arrangement it carries, or else the
 * tables of the neighbourhood or the domain, `unplaced` until laid out.
 */
export function canvasOf(
  settings: Settings,
  state: ViewSettings<'canvas' | 'domain' | 'depth'>,
  domains: readonly Domain[],
): { readonly canvas: Canvas; readonly omitted: number; readonly unplaced: boolean } {
  const { database, showHubs, centre } = settings
  if (state.canvas !== undefined) {
    return { canvas: decodeCanvas(database, state.canvas), omitted: 0, unplaced: false }
  }
  const domain = domains.find((item) => item.id === state.domain)
  const graph =
    centre !== undefined
      ? neighbourhood(database, centre, state.depth ?? 1, { showHubs })
      : domain === undefined
        ? undefined
        : domainGraph(database, domain, { showHubs })
  if (graph === undefined) {
    return { canvas: { tables: [], hidden: [] }, omitted: 0, unplaced: false }
  }
  const tables = graph.nodes.map((node) => ({ id: node.table.id, x: 0, y: 0, pinned: false }))
  return { canvas: { tables, hidden: [] }, omitted: graph.omitted, unplaced: tables.length > 0 }
}
