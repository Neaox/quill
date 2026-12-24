/**
 * The line of every key drawn: the layout's own route while both its tables are
 * where the layout put them, and one found around the tables otherwise.
 */
import type { Column } from '../../model.ts'
import type { Rect } from '../geometry.ts'
import type { Edge } from '../graph.ts'
import { anchorsOf, type Anchor } from './anchors.ts'
import type { Arrangement } from './arrange.ts'
import { isClear, type Route } from './path.ts'
import { routeWires, type Drawn, type Terminal, type Wire } from './router.ts'

export interface Card extends Rect {
  readonly columns: readonly Column[]
}

/** Enough room between two tables for a line to leave one and enter the other. */
const CLEAR = 32

const endAt = (table: string, rect: Rect, dy: number, side: -1 | 1): Terminal => ({
  x: side === 1 ? rect.x + rect.width : rect.x,
  y: rect.y + dy,
  out: side,
  trunk: `${table} ${side} ${dy}`,
})

function wireOf(edge: Edge, from: Rect, into: Rect, anchor: Anchor): Wire {
  // On the sides that face each other; down one side for tables above one another.
  const [out, back]: readonly [-1 | 1, -1 | 1] =
    into.x >= from.x + from.width + CLEAR
      ? [1, -1]
      : from.x >= into.x + into.width + CLEAR
        ? [-1, 1]
        : [1, 1]
  return {
    id: edge.id,
    from: endAt(edge.from, from, anchor.from, out),
    into: endAt(edge.to, into, anchor.into, back),
  }
}

const same = (a: Rect | undefined, b: Rect): boolean =>
  a !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

export function routesFor(
  cards: ReadonlyMap<string, Card>,
  edges: readonly Edge[],
  /** Layouts already worked out, the latest first. */
  arrangements: readonly Arrangement[],
): ReadonlyMap<string, Route> {
  const anchors = anchorsOf(new Map([...cards].map(([id, card]) => [id, card.columns])), edges)
  const boxes = [...cards.values()]
  const routes = new Map<string, Route>()
  const drawn: Drawn[] = []
  const wires: Wire[] = []
  for (const edge of edges) {
    const from = cards.get(edge.from)
    const into = cards.get(edge.to)
    const anchor = anchors.get(edge.id)
    if (from === undefined || into === undefined || anchor === undefined) continue
    let held: Route | undefined
    for (const arrangement of arrangements) {
      const routed = arrangement.routes.get(edge.id)
      if (
        routed === undefined ||
        routed.anchor.from !== anchor.from ||
        routed.anchor.into !== anchor.into ||
        !same(arrangement.rects.get(edge.from), from) ||
        !same(arrangement.rects.get(edge.to), into) ||
        !isClear(routed.points, boxes)
      ) {
        continue
      }
      held = routed.points
      break
    }
    if (held === undefined) {
      wires.push(wireOf(edge, from, into, anchor))
    } else {
      routes.set(edge.id, held)
      drawn.push({ points: held, trunks: [`${edge.to} -1 ${anchor.into}`] })
    }
  }
  for (const [id, route] of routeWires(boxes, wires, drawn)) routes.set(id, route)
  return routes
}

/**
 * The lines while tables are in hand: those of the tables moving, and those a
 * table now lies on, are found again. A line with no clear way, as when a
 * table is held over another's end, is not drawn until it is let go.
 */
export function whileDragging(
  cards: ReadonlyMap<string, Card>,
  edges: readonly Edge[],
  routes: ReadonlyMap<string, Route>,
  moving: ReadonlySet<string>,
): ReadonlyMap<string, Route> {
  if (moving.size === 0) return routes
  const anchors = anchorsOf(new Map([...cards].map(([id, card]) => [id, card.columns])), edges)
  const boxes = [...cards.values()]
  const held = [...moving].flatMap((id) => cards.get(id) ?? [])
  const next = new Map<string, Route>()
  const drawn: Drawn[] = []
  const wires: Wire[] = []
  for (const edge of edges) {
    const from = cards.get(edge.from)
    const into = cards.get(edge.to)
    const anchor = anchors.get(edge.id)
    if (from === undefined || into === undefined || anchor === undefined) continue
    const route = routes.get(edge.id)
    if (
      route !== undefined &&
      !moving.has(edge.from) &&
      !moving.has(edge.to) &&
      isClear(route, held)
    ) {
      next.set(edge.id, route)
      drawn.push({ points: route, trunks: [`${edge.to} -1 ${anchor.into}`] })
    } else {
      wires.push(wireOf(edge, from, into, anchor))
    }
  }
  for (const [id, route] of routeWires(boxes, wires, drawn)) {
    if (isClear(route, boxes)) next.set(id, route)
  }
  return next
}
