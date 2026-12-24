/** Where on a table each line starts or ends: its column's row, or a place on the header. */
import type { Column } from '../../model.ts'
import { HEADER_HEIGHT, ROW_HEIGHT, ROWS_PADDING } from '../geometry.ts'
import type { Edge } from '../graph.ts'

export interface Anchor {
  /** Down from the top of the referencing table. */
  readonly from: number
  /** Down from the top of the referenced table. */
  readonly into: number
}

const outKey = (edge: Edge): string => `from:${edge.columns.join()}`
const intoKey = (edge: Edge): string => `into:${edge.targetColumns.join()}`

/**
 * A line of a composite key meets its last column, as the first is often the
 * one every table has. Keys into one referenced key share a place, so that
 * their lines end as one trunk; columns that are not listed are spread down
 * the header so that different keys stay apart.
 */
export function anchorsOf(
  columns: ReadonlyMap<string, readonly Column[]>,
  edges: readonly Edge[],
): ReadonlyMap<string, Anchor> {
  const rowOf = (table: string, key: readonly string[]): number =>
    columns.get(table)?.findIndex((each) => each.name === key.at(-1)) ?? -1
  const unlisted = new Map<string, Set<string>>()
  const note = (table: string, key: string, names: readonly string[]): void => {
    if (rowOf(table, names) >= 0) return
    const known = unlisted.get(table)
    if (known === undefined) unlisted.set(table, new Set([key]))
    else known.add(key)
  }
  for (const edge of edges) {
    note(edge.from, outKey(edge), edge.columns)
    note(edge.to, intoKey(edge), edge.targetColumns)
  }
  const at = (table: string, key: string, names: readonly string[]): number => {
    const row = rowOf(table, names)
    if (row >= 0) return HEADER_HEIGHT + ROWS_PADDING + row * ROW_HEIGHT + ROW_HEIGHT / 2
    const keys = [...(unlisted.get(table) ?? [])].toSorted()
    return Math.round((HEADER_HEIGHT * (keys.indexOf(key) + 1)) / (keys.length + 1))
  }
  return new Map(
    edges.map((edge) => [
      edge.id,
      {
        from: at(edge.from, outKey(edge), edge.columns),
        into: at(edge.to, intoKey(edge), edge.targetColumns),
      },
    ]),
  )
}
