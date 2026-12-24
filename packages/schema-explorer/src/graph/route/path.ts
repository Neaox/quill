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

/** Along a run, the middle first. */
const ALONG = [0.5, 0.3, 0.7, 0.15, 0.85]
/** Clear of the line: on it, then just above and below. */
const ASIDE = [0, -13, 13]

/**
 * Where a line's name is written: on its longest run that has room for it
 * clear of every table and of the names already placed, or nowhere.
 */
export function labelSpot(
  route: Route,
  { width, height }: { readonly width: number; readonly height: number },
  taken: readonly Rect[],
): Rect | undefined {
  const runs = segmentsOf(route).toSorted((a, b) => length(...b) - length(...a))
  for (const [a, b] of runs) {
    for (const aside of ASIDE) {
      for (const at of ALONG) {
        const level = a.y === b.y
        const box = {
          x: a.x + (b.x - a.x) * at - width / 2 + (level ? 0 : aside),
          y: a.y + (b.y - a.y) * at - height / 2 + (level ? aside : 0),
          width,
          height,
        }
        const corner = { x: box.x + width, y: box.y + height }
        if (taken.every((other) => !crosses(box, corner, other, 2))) return box
      }
    }
  }
  return undefined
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
