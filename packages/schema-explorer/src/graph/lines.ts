/** A foreign key as a line: its path, and the crow's foot notation at both ends. */
import type { Database } from '../model.ts'
import type { End } from './geometry.ts'
import type { Edge } from './graph.ts'
import type { Point } from './route/path.ts'

/** How many rows at one end go with one row at the other. */
export type Cardinality = 'zeroMany' | 'zeroOne' | 'exactlyOne'

/**
 * A key holding only distinct values joins one row to at most one; a key that
 * can be empty leaves a row with nothing on the other side.
 */
export function cardinality(
  database: Database,
  edge: Edge,
): { readonly source: Cardinality; readonly target: Cardinality } {
  const table = database.byId.get(edge.from)
  const held = edge.columns.flatMap((name) => table?.columns.filter((c) => c.name === name) ?? [])
  const primary = table?.primaryKey ?? []
  const distinct =
    (held.length === 1 && held[0]?.unique === true) ||
    (primary.length > 0 && primary.every((name) => edge.columns.includes(name)))
  return {
    source: distinct ? 'zeroOne' : 'zeroMany',
    target: held.some((column) => column.nullable) ? 'zeroOne' : 'exactlyOne',
  }
}

export interface Mark {
  /** Strokes, as path data. */
  readonly lines: string
  /** The ring that says "or none". */
  readonly ring?: { readonly x: number; readonly y: number }
}

export function markAt({ x, y, out, vertical = false }: End, kind: Cardinality): Mark {
  /** A point so far out from the table, and so far to one side of the line. */
  const at = (distance: number, aside: number): string =>
    vertical ? `${x + aside} ${y + out * distance}` : `${x + out * distance} ${y + aside}`
  const bar = (distance: number): string => `M${at(distance, -6)}L${at(distance, 6)}`
  const ring = vertical ? { x, y: y + out * 14 } : { x: x + out * 14, y }
  if (kind === 'exactlyOne') return { lines: `${bar(7)}${bar(12)}` }
  if (kind === 'zeroOne') return { lines: bar(7), ring }
  return { lines: `M${at(0, -6)}L${at(10, 0)}L${at(0, 6)}`, ring }
}

/** The end of a line, from its last point and the one before: which way it leaves its table. */
export function endOf(at: Point, next: Point): End {
  const vertical = at.x === next.x && at.y !== next.y
  const out = (vertical ? next.y - at.y : next.x - at.x) < 0 ? -1 : 1
  return { x: at.x, y: at.y, out, ...(vertical ? { vertical } : {}) }
}
