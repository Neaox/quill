/**
 * Lines at right angles between tables wherever they have been put: a search
 * over the lanes between the boxes for the shortest way with few turns and
 * crossings. Lines that share an end are drawn together as one trunk, and
 * others are kept from running along each other. Used where the layout's own
 * route no longer holds, after a table is moved or added.
 */
import type { Rect } from '../geometry.ts'
import { crosses, segmentsOf, simplify, type Point, type Route } from './path.ts'

export interface Terminal extends Point {
  /** Which side of its table the port is on. */
  readonly out: -1 | 1
  /** Lines with the same trunk at an end may share their way. */
  readonly trunk: string
}

export interface Wire {
  readonly id: string
  readonly from: Terminal
  readonly into: Terminal
}

export interface Drawn {
  readonly points: Route
  readonly trunks: readonly string[]
}

/** From a table to the first lane beside it. */
const STUB = 16
/** No line comes closer than this to a table's side. */
const MARGIN = 9
const LANE = 10
const MOST_LANES = 6
const BEND = 30
const CROSSING = 24
const ALONG_OTHERS = 4
const ALONG_OWN = 0.6
/** The price of running under a table, paid only where an end is covered by one. */
const UNDER = 20
/** The first search stays this far around a line's two ends. */
const WINDOW = 240

/** Lanes: beside every box, and spread across each gap between them. */
function lanes(edges: readonly number[], extra: readonly number[]): number[] {
  const sorted = [...new Set(edges.map((value) => Math.round(value)))].toSorted((a, b) => a - b)
  const out = [...extra]
  for (const [index, edge] of sorted.entries()) {
    out.push(edge - STUB, edge + STUB)
    const next = sorted[index + 1]
    if (next === undefined) continue
    const room = next - edge - 2 * STUB
    const count = Math.min(MOST_LANES, Math.floor(room / LANE) - 1)
    for (let lane = 1; lane <= count; lane += 1) {
      out.push(Math.round(edge + STUB + (room * lane) / (count + 1)))
    }
  }
  return [...new Set(out)].toSorted((a, b) => a - b)
}

interface Grid {
  readonly xs: readonly number[]
  readonly ys: readonly number[]
  /** Whether the step right, or down, from a crossing point runs into a table. */
  readonly shut: readonly [Uint8Array, Uint8Array]
  /** The trunks already using that step. */
  readonly used: readonly [(Set<string> | undefined)[], (Set<string> | undefined)[]]
}

/** The first index at or past a value. */
function from(values: readonly number[], value: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if ((values[middle] ?? 0) < value) low = middle + 1
    else high = middle
  }
  return low
}

function gridFor(boxes: readonly Rect[], wires: readonly Wire[]): Grid {
  const ports = wires.flatMap((wire) => [wire.from, wire.into])
  const xs = lanes(
    boxes.flatMap((box) => [box.x, box.x + box.width]),
    ports.map((port) => port.x + port.out * STUB),
  )
  const ys = lanes(
    boxes.flatMap((box) => [box.y, box.y + box.height]),
    ports.map((port) => port.y),
  )
  const size = xs.length * ys.length
  const shut: [Uint8Array, Uint8Array] = [new Uint8Array(size), new Uint8Array(size)]
  for (const box of boxes) {
    const [left, right] = [box.x - MARGIN, box.x + box.width + MARGIN]
    const [top, bottom] = [box.y - MARGIN, box.y + box.height + MARGIN]
    const [x0, x1] = [from(xs, left), from(xs, right)]
    const [y0, y1] = [from(ys, top), from(ys, bottom)]
    for (let y = y0; y < y1; y += 1) {
      for (let x = Math.max(0, x0 - 1); x < x1; x += 1) shut[0][y * xs.length + x] = 1
    }
    for (let y = Math.max(0, y0 - 1); y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) shut[1][y * xs.length + x] = 1
    }
  }
  return { xs, ys, shut, used: [Array.from({ length: size }), Array.from({ length: size })] }
}

/** Marks the steps a drawn line runs along, so that later lines keep off them or join them. */
function claim(grid: Grid, { points, trunks }: Drawn): void {
  const { xs, ys, used } = grid
  for (const [a, b] of segmentsOf(points)) {
    const axis = a.y === b.y ? 0 : 1
    const [along, across] = axis === 0 ? [xs, ys] : [ys, xs]
    const [start, end] = axis === 0 ? [a.x, b.x] : [a.y, b.y]
    const line = axis === 0 ? a.y : a.x
    // The nearest lane: a line routed elsewhere need not lie on this grid.
    const lane = from(across, line - LANE / 2)
    if (Math.abs((across[lane] ?? Number.POSITIVE_INFINITY) - line) > LANE / 2) continue
    const last = from(along, Math.max(start, end))
    for (let step = from(along, Math.min(start, end)); step < last; step += 1) {
      const node = axis === 0 ? lane * xs.length + step : step * xs.length + lane
      const known = used[axis][node]
      if (known === undefined) used[axis][node] = new Set(trunks)
      else for (const trunk of trunks) known.add(trunk)
    }
  }
}

/** A binary heap of states by their cost. */
class Queue {
  private readonly costs: number[] = []
  private readonly states: number[] = []

  push(cost: number, state: number): void {
    let at = this.costs.length
    while (at > 0) {
      const parent = (at - 1) >> 1
      if ((this.costs[parent] ?? 0) <= cost) break
      this.costs[at] = this.costs[parent] ?? 0
      this.states[at] = this.states[parent] ?? 0
      at = parent
    }
    this.costs[at] = cost
    this.states[at] = state
  }

  pop(): number | undefined {
    const [first] = this.states
    const cost = this.costs.pop()
    const state = this.states.pop()
    if (cost === undefined || state === undefined || this.costs.length === 0) return first
    let at = 0
    for (;;) {
      let child = 2 * at + 1
      if (child >= this.costs.length) break
      if ((this.costs[child + 1] ?? Number.POSITIVE_INFINITY) < (this.costs[child] ?? 0)) child += 1
      if ((this.costs[child] ?? 0) >= cost) break
      this.costs[at] = this.costs[child] ?? 0
      this.states[at] = this.states[child] ?? 0
      at = child
    }
    this.costs[at] = cost
    this.states[at] = state
    return first
  }
}

/** A* from one stub to the other; a state is a crossing point and the axis arrived on. */
function search(grid: Grid, wire: Wire, window: number, through = false): Point[] | undefined {
  const { xs, ys, shut, used } = grid
  const width = xs.length
  const start = { x: wire.from.x + wire.from.out * STUB, y: wire.from.y }
  const goal = { x: wire.into.x + wire.into.out * STUB, y: wire.into.y }
  const node = (point: Point): number => from(ys, point.y) * width + from(xs, point.x)
  const [first, last] = [node(start), node(goal)]
  const low = { x: Math.min(start.x, goal.x) - window, y: Math.min(start.y, goal.y) - window }
  const high = { x: Math.max(start.x, goal.x) + window, y: Math.max(start.y, goal.y) + window }
  const own = [wire.from.trunk, wire.into.trunk]
  const mine = (trunks: ReadonlySet<string>): boolean => own.some((trunk) => trunks.has(trunk))
  const cost = new Float64Array(width * ys.length * 2).fill(Number.POSITIVE_INFINITY)
  const back = new Int32Array(cost.length).fill(-1)
  const queue = new Queue()
  cost[first * 2] = 0
  queue.push(0, first * 2)
  for (;;) {
    const state = queue.pop()
    if (state === undefined) return undefined
    const at = state >> 1
    const axis = state & 1
    if (at === last) {
      const found: Point[] = []
      for (let step = state; step >= 0; step = back[step] ?? -1) {
        const point = step >> 1
        found.push({ x: xs[point % width] ?? 0, y: ys[Math.floor(point / width)] ?? 0 })
      }
      return found.toReversed()
    }
    const column = at % width
    const row = Math.floor(at / width)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const x = column + dx
      const y = row + dy
      if (x < 0 || y < 0 || x >= width || y >= ys.length) continue
      const px = xs[x] ?? 0
      const py = ys[y] ?? 0
      if (px < low.x || px > high.x || py < low.y || py > high.y) continue
      const way = dx === 0 ? 1 : 0
      const next = y * width + x
      // A step is stored at its left or upper end.
      const step = dx === -1 || dy === -1 ? next : at
      const under = shut[way][step] === 1
      if (under && !through) continue
      const taken = used[way][step]
      const length = Math.abs(px - (xs[column] ?? 0)) + Math.abs(py - (ys[row] ?? 0))
      let price = length * (taken === undefined ? 1 : mine(taken) ? ALONG_OWN : ALONG_OTHERS)
      if (under) price += length * UNDER + BEND
      if (way !== axis) price += BEND
      const over = used[way === 0 ? 1 : 0][next]
      if (over !== undefined && !mine(over) && next !== last) price += CROSSING
      // Arriving up or down costs the turn into the port.
      if (next === last && way === 1) price += BEND
      const reached = (cost[state] ?? 0) + price
      const into = next * 2 + way
      if (reached >= (cost[into] ?? 0)) continue
      cost[into] = reached
      back[into] = state
      queue.push(reached + (Math.abs(px - goal.x) + Math.abs(py - goal.y)) * ALONG_OWN, into)
    }
  }
}

/** The quickest right-angled line, for while a table is in hand or where no way is clear. */
export function elbow(start: Terminal, into: Terminal): Route {
  const a = start.x + start.out * STUB
  const b = into.x + into.out * STUB
  const middle =
    start.out === into.out ? (start.out === 1 ? Math.max(a, b) : Math.min(a, b)) : (a + b) / 2
  return simplify([
    { x: start.x, y: start.y },
    { x: middle, y: start.y },
    { x: middle, y: into.y },
    { x: into.x, y: into.y },
  ])
}

const span = ({ from: a, into: b }: Wire): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

/**
 * Routes each wire around the boxes, shortest first, taking account of the
 * lines already drawn. The same boxes and wires give the same routes.
 */
export function routeWires(
  boxes: readonly Rect[],
  wires: readonly Wire[],
  drawn: readonly Drawn[] = [],
): ReadonlyMap<string, Route> {
  const routes = new Map<string, Route>()
  if (wires.length === 0) return routes
  const grid = gridFor(boxes, wires)
  for (const line of drawn) claim(grid, line)
  for (const wire of wires.toSorted((a, b) => span(a) - span(b) || a.id.localeCompare(b.id))) {
    // A table put down over another's end leaves no clear way: not worth looking for one.
    const covered = [wire.from, wire.into].some((end) =>
      boxes.some((box) => crosses(end, { x: end.x + end.out * STUB, y: end.y }, box, -1)),
    )
    const found =
      (covered
        ? undefined
        : (search(grid, wire, WINDOW) ?? search(grid, wire, Number.POSITIVE_INFINITY))) ??
      search(grid, wire, Number.POSITIVE_INFINITY, true)
    const points =
      found === undefined
        ? elbow(wire.from, wire.into)
        : simplify([wire.from, ...found, wire.into].map(({ x, y }) => ({ x, y })))
    routes.set(wire.id, points)
    claim(grid, { points, trunks: [wire.from.trunk, wire.into.trunk] })
  }
  return routes
}
