/** A table as text to paste into a document or a diagram. */
import { KEY_NAMES, keysOf } from './keys.ts'
import type { Database, Table } from './model.ts'

const cell = (value: string): string => value.replaceAll('|', '\\|').replaceAll(/\s+/g, ' ')

export function markdownTable(table: Table): string {
  const rows = table.columns.map(
    (column) =>
      `| ${cell(column.name)} | ${keysOf(table, column)
        .map((kind) => KEY_NAMES[kind])
        .join(
          ', ',
        )} | ${cell(column.type)} | ${column.nullable ? 'yes' : 'no'} | ${cell(column.comment ?? '')} |`,
  )
  return [
    `## ${table.id}`,
    '',
    ...(table.comment === undefined ? [] : [table.comment, '']),
    '| Column | Key | Type | Null | Description |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
}

/** Mermaid names take letters, digits and underscores. */
export const entity = (id: string): string => id.replaceAll(/\W/g, '_')

/** An entity relationship diagram of a table and what it is joined to by its keys. */
export function mermaidDiagram(database: Database, table: Table): string {
  const out = table.foreignKeys.flatMap((key) =>
    key.target === null ? [] : [{ from: table.id, to: key.target, columns: key.columns }],
  )
  const into = (database.referencedBy.get(table.id) ?? [])
    .filter(({ from }) => from !== table.id)
    .map(({ from, key }) => ({ from, to: table.id, columns: key.columns }))
  return [
    'erDiagram',
    ...[...out, ...into].map(
      ({ from, to, columns }) => `  ${entity(to)} ||--o{ ${entity(from)} : "${columns.join(', ')}"`,
    ),
  ].join('\n')
}

/** What else touches a column: keys that point at it, and definitions that name it. */
export function columnUse(database: Database, table: Table, column: string) {
  const word = new RegExp(`\\b${column.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
  const definitions = (
    [
      ['Index', table.indexes],
      ['Check', table.checks],
      ['Policy', table.policies],
      ['Trigger', table.triggers],
    ] as const
  ).flatMap(([kind, items]) =>
    items.filter((item) => word.test(item.definition)).map((item) => ({ kind, name: item.name })),
  )
  const incoming = (database.referencedBy.get(table.id) ?? []).filter(({ key }) =>
    key.targetColumns.includes(column),
  )
  return { incoming, definitions }
}
