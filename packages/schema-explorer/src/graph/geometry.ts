/** How big a table is drawn, which columns it lists, and where a line meets it. */
import type { Column, Table } from '../model.ts'
import type { ExplorerState } from '../view-state.ts'
import { keyColumns } from './graph.ts'

const WIDTH = 248
const SHORT_WIDTH = 208
export const HEADER_HEIGHT = 46
export const ROW_HEIGHT = 22
export const ROWS_PADDING = 4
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

export interface Placed extends Rect {
  readonly columns: readonly Column[]
}
