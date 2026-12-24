/** Which keys a column is part of, and how each is drawn and named. */
import type { Column, Table } from './model.ts'

export type KeyKind = 'pk' | 'fk'

export const KEY_NAMES: Readonly<Record<KeyKind, string>> = {
  pk: 'Primary key',
  fk: 'Foreign key',
}

/** Path data on a 12 by 12 field: a key, and an arrow leaving. */
export const KEY_GLYPHS: Readonly<Record<KeyKind, string>> = {
  pk: 'M1.8 8a2.2 2.2 0 1 0 4.4 0a2.2 2.2 0 1 0-4.4 0M5.6 6.4L10.2 1.8M8.2 3.8l1.6 1.6',
  fk: 'M2.5 9.5L9.5 2.5M4.5 2.5h5v5',
}

/** Both kinds where a column is in the primary key and a foreign key, as a tenant id can be. */
export function keysOf(table: Table, column: Column): readonly KeyKind[] {
  const kinds: KeyKind[] = []
  if (column.primaryKey) kinds.push('pk')
  if (table.foreignKeys.some((key) => key.columns.includes(column.name))) kinds.push('fk')
  return kinds
}
