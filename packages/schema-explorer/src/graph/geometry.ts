/** How big a table is drawn, which columns it lists, and where a line meets it. */
import type { Column, Table } from '../model.ts'
import type { ExplorerState } from '../view-state.ts'
import { keyColumns } from './graph.ts'

const WIDTH = 248
const SHORT_WIDTH = 208
export const HEADER_HEIGHT = 46
export const ROW_HEIGHT = 22
const ROWS_PADDING = 4
/** With more tables than this, all but the centre are drawn as their names alone. */
export const MOST_WITH_COLUMNS = 12

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface TableShape {
  readonly width: number
  readonly height: number
  readonly columns: readonly Column[]
  /** Columns the table has that are not listed. */
  readonly unlisted: number
}

export interface ShapeOptions {
  readonly cols: ExplorerState['cols']
  /** Hub tables whose lines are not drawn, so their key columns are left out too. */
  readonly hiddenHubs: ReadonlySet<string> | undefined
  /** Whether unset `cols` draws a name alone. */
  readonly crowded: boolean
}

export function shapeOf(table: Table, { cols, hiddenHubs, crowded }: ShapeOptions): TableShape {
  const mode = cols ?? (crowded ? 'none' : 'keys')
  const columns =
    mode === 'all' ? table.columns : mode === 'none' ? [] : keyColumns(table, hiddenHubs)
  const unlisted = mode === 'none' ? 0 : table.columns.length - columns.length
  const rows = columns.length + (unlisted > 0 ? 1 : 0)
  return {
    width: mode === 'none' ? SHORT_WIDTH : WIDTH,
    height: HEADER_HEIGHT + rows * ROW_HEIGHT + (rows > 0 ? ROWS_PADDING * 2 : 0),
    columns,
    unlisted,
  }
}

export interface End {
  readonly x: number
  readonly y: number
  /** Which way the line leaves the table: -1 to the left or up, 1 to the right or down. */
  readonly out: -1 | 1
  /** Set where the line leaves by the top or the bottom. */
  readonly vertical?: boolean
}

/** The height a line meets a table at: its column's row, or the header when unlisted. */
function meetingY(rect: Rect, columns: readonly Column[], column: string | undefined): number {
  const row = columns.findIndex((each) => each.name === column)
  return row < 0
    ? rect.y + HEADER_HEIGHT / 2
    : rect.y + HEADER_HEIGHT + ROWS_PADDING + row * ROW_HEIGHT + ROW_HEIGHT / 2
}

/** A line of a composite key meets its last column: the first is often the one every table has. */
export interface Placed extends Rect {
  readonly columns: readonly Column[]
}

/** The middle of a table's top or bottom. */
const upright = (table: Rect, out: -1 | 1): End => ({
  x: table.x + table.width / 2,
  y: out === 1 ? table.y + table.height : table.y,
  out,
  vertical: true,
})

/** The two ends of a line, on the sides that face each other. */
export function endsOf(
  source: Placed,
  sourceColumn: string | undefined,
  target: Placed,
  targetColumn: string | undefined,
  /** Whether the drawing runs from top to bottom. */
  down = false,
): { readonly source: End; readonly target: End } {
  const clear = 32
  // Running downwards, a line joins two tables rather than two columns: a row has no top.
  const under = target.y >= source.y + source.height + clear
  if (down && (under || source.y >= target.y + target.height + clear)) {
    return { source: upright(source, under ? 1 : -1), target: upright(target, under ? -1 : 1) }
  }
  // Tables above one another are joined down one side, so the line never crosses either.
  const [from, to]: readonly [-1 | 1, -1 | 1] =
    target.x >= source.x + source.width + clear
      ? [1, -1]
      : source.x >= target.x + target.width + clear
        ? [-1, 1]
        : [1, 1]
  const end = (table: Placed, column: string | undefined, out: -1 | 1): End => ({
    x: out === 1 ? table.x + table.width : table.x,
    y: meetingY(table, table.columns, column),
    out,
  })
  return { source: end(source, sourceColumn, from), target: end(target, targetColumn, to) }
}
