/** Geometry of a routed line: a polyline of horizontal and vertical segments. */
import type { Rect } from '../geometry.ts'

export interface Point {
  readonly x: number
  readonly y: number
}

export type Route = readonly Point[]

export const segmentsOf = (route: Route): readonly (readonly [Point, Point])[] =>
  route.slice(1).map((to, index) => [route[index] ?? to, to] as const)

const length = (a: Point, b: Point): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

/** Drops repeated points and those in the middle of a straight run. */
export function simplify(route: Route): Route {
  const out: Point[] = []
  for (const point of route) {
    const last = out.at(-1)
    if (last !== undefined && last.x === point.x && last.y === point.y) continue
    const before = out.at(-2)
    if (
      last !== undefined &&
      before !== undefined &&
      ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))
    ) {
      out.pop()
    }
    out.push(point)
  }
  return out
}

/** Whether a segment enters a box, rather than running along or ending on its side. */
export function crosses(a: Point, b: Point, box: Rect, margin = -1): boolean {
  return (
    Math.min(a.x, b.x) < box.x + box.width + margin &&
    Math.max(a.x, b.x) > box.x - margin &&
    Math.min(a.y, b.y) < box.y + box.height + margin &&
    Math.max(a.y, b.y) > box.y - margin
  )
}

/** Whether a line runs under none of the boxes. */
export const isClear = (route: Route, boxes: Iterable<Rect>): boolean => {
  const segments = segmentsOf(route)
  return [...boxes].every((box) => segments.every(([a, b]) => !crosses(a, b, box)))
}

/** The line as SVG path data, its corners rounded. */
export function roundedPath(route: Route, radius = 8): string {
  const [first, ...rest] = route
  if (first === undefined) return ''
  const parts = [`M${first.x} ${first.y}`]
  for (const [index, corner] of rest.entries()) {
    const before = route[index] ?? corner
    const after = rest[index + 1]
    if (after === undefined) {
      parts.push(`L${corner.x} ${corner.y}`)
      break
    }
    const round = Math.min(radius, length(before, corner) / 2, length(corner, after) / 2)
    const towards = (other: Point): string =>
      `${corner.x + Math.sign(other.x - corner.x) * round} ${corner.y + Math.sign(other.y - corner.y) * round}`
    parts.push(`L${towards(before)}`, `Q${corner.x} ${corner.y} ${towards(after)}`)
  }
  return parts.join('')
}

/** Where a line's name is written: the middle of its longest run. */
export function labelPoint(route: Route): Point {
  let best: readonly [Point, Point] | undefined
  for (const segment of segmentsOf(route)) {
    if (best === undefined || length(...segment) > length(...best)) best = segment
  }
  const [a, b] = best ?? [route[0] ?? { x: 0, y: 0 }, route[0] ?? { x: 0, y: 0 }]
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

/** The lines that pass through a point: several where they share a trunk. */
export function linesAt(
  routes: ReadonlyMap<string, Route>,
  point: Point,
  reach: number,
): readonly string[] {
  return [...routes].flatMap(([id, route]) =>
    segmentsOf(route).some(([a, b]) =>
      crosses(a, b, { x: point.x, y: point.y, width: 0, height: 0 }, reach),
    )
      ? [id]
      : [],
  )
}
