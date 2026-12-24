/**
 * The room tables need. Every table is kept `GAP` clear of every other, up or
 * across, which is what lets a line always be routed between them rather than
 * under one.
 */
import type { Rect } from './geometry.ts'

/** Wider than a line's stub and the margin it keeps from a table (router.ts). */
export const GAP = 32

export interface Spot {
  readonly x: number
  readonly y: number
}

const near = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width + GAP &&
  b.x < a.x + a.width + GAP &&
  a.y < b.y + b.height + GAP &&
  b.y < a.y + a.height + GAP

export const isFree = (rect: Rect, taken: readonly Rect[]): boolean =>
  taken.every((other) => !near(rect, other))

/** The height nearest `y` at which a table clears all those it would share a column with. */
function freeY(y: number, height: number, column: readonly Rect[]): readonly number[] {
  const shut = column
    .map((other) => [other.y - height - GAP, other.y + other.height + GAP] as const)
    .toSorted(([a], [b]) => a - b)
  let low = Number.NEGATIVE_INFINITY
  let high = Number.NEGATIVE_INFINITY
  for (const [from, to] of shut) {
    if (from >= high) {
      if (low < y && y < high) return [low, high]
      low = from
      high = to
    } else high = Math.max(high, to)
  }
  return low < y && y < high ? [low, high] : [y]
}

/** The free spot nearest where a table is wanted. */
export function freeSpot(wanted: Rect, taken: readonly Rect[]): Spot {
  if (isFree(wanted, taken)) return { x: wanted.x, y: wanted.y }
  const across = [
    wanted.x,
    ...taken.flatMap((other) => [other.x - wanted.width - GAP, other.x + other.width + GAP]),
  ].toSorted((a, b) => Math.abs(a - wanted.x) - Math.abs(b - wanted.x))
  let best: Spot = { x: wanted.x, y: wanted.y }
  let distance = Number.POSITIVE_INFINITY
  for (const x of across) {
    if (Math.abs(x - wanted.x) >= distance) break
    const column = taken.filter(
      (other) => x < other.x + other.width + GAP && other.x < x + wanted.width + GAP,
    )
    for (const y of freeY(wanted.y, wanted.height, column)) {
      const away = Math.hypot(x - wanted.x, y - wanted.y)
      if (away < distance) {
        best = { x, y }
        distance = away
      }
    }
  }
  return best
}

/**
 * Where a table pushed one way ends up: there, or past whatever is in the way,
 * so that a press of an arrow key never leaves it where it was.
 */
export function pushed(wanted: Rect, taken: readonly Rect[], dx: number, dy: number): Spot {
  let { x, y } = wanted
  for (;;) {
    const blocking = taken.find((other) => near({ ...wanted, x, y }, other))
    if (blocking === undefined) return { x, y }
    if (dx > 0) x = blocking.x + blocking.width + GAP
    else if (dx < 0) x = blocking.x - wanted.width - GAP
    else if (dy > 0) y = blocking.y + blocking.height + GAP
    else y = blocking.y - wanted.height - GAP
  }
}
