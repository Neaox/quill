/** SQL text a developer can paste: identifiers quoted only where PostgreSQL needs it. */
import type { Table } from './model.ts'

const RESERVED = new Set(
  (
    'all analyse analyze and any array as asc authorization between binary both case cast check ' +
    'collate column constraint create cross current_date current_time current_user default ' +
    'deferrable desc distinct do else end except false fetch for foreign from full grant group ' +
    'having in initially inner intersect into is join lateral leading left like limit localtime ' +
    'natural not null offset on only or order outer overlaps placing primary references ' +
    'returning right select session_user similar some symmetric table then to trailing true ' +
    'union unique user using variadic verbose when where window with'
  ).split(' '),
)

export function quoteIdentifier(name: string): string {
  return /^[a-z_][a-z0-9_]*$/.test(name) && !RESERVED.has(name)
    ? name
    : `"${name.replaceAll('"', '""')}"`
}

export function quoteTable(table: Pick<Table, 'schema' | 'name'>): string {
  return `${quoteIdentifier(table.schema)}.${quoteIdentifier(table.name)}`
}

export function columnList(table: Table): string {
  return table.columns.map((column) => quoteIdentifier(column.name)).join(', ')
}

export function selectSql(table: Table): string {
  const columns =
    table.columns.length === 0
      ? '*'
      : table.columns.map((column) => `  ${quoteIdentifier(column.name)}`).join(',\n')
  return `SELECT\n${columns}\nFROM ${quoteTable(table)}\nLIMIT 100;`
}
