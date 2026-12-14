import type { DocumentId } from '@quill/domain'

/**
 * How a document list is ordered and paged, once, for every engine
 * (ADR-058). An engine that sorted differently would page differently, so the
 * sort key and the cursor are defined here and an adapter translates them.
 *
 * - **The key** is text compared by code point. A value that is only digits is
 *   padded to twenty, so `0178` and `178` and `9` order as numbers do.
 * - **The cursor** is the key and the document id of the last row on the page,
 *   so the next page starts after exactly that row however the list changed
 *   since. It is opaque to a caller and unsigned: it names no document, only a
 *   place in an order, and the query it is handed to applies the visibility
 *   filter regardless.
 */

const NUMBER_WIDTH = 20

/** A front-matter value as the text a list orders by. */
export function listSortKey(value: string | undefined): string {
  if (value === undefined) return ''
  return /^\d{1,20}$/.test(value) ? value.padStart(NUMBER_WIDTH, '0') : value
}

export interface ListCursor {
  readonly key: string
  readonly id: DocumentId
}

export function encodeListCursor(cursor: ListCursor): string {
  return Buffer.from(JSON.stringify([cursor.key, cursor.id]), 'utf8').toString('base64url')
}

export function decodeListCursor(value: string): ListCursor | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))
    if (!Array.isArray(parsed) || parsed.length !== 2) return null
    const [key, id] = parsed as unknown[]
    return typeof key === 'string' && typeof id === 'string' ? { key, id: id as DocumentId } : null
  } catch {
    return null
  }
}

/** The whole of the day a property or a change falls on. */
export function dayOf(value: string): string {
  return value.slice(0, 10)
}
