import type { DocumentId } from '@quill/domain'

import type { IndexableDocument } from '../document/indexable-document.ts'
import { expandTagPaths, normaliseTag } from '../document/tags.ts'
import { addCounts, rankFacetCounts } from '../facets/facet-counts.ts'
import type {
  DocumentListPage,
  DocumentListRequest,
} from '../service/search-index.ts'
import { decodeListCursor, encodeListCursor, listSortKey } from './list-order.ts'

/** The most values one facet returns: a list of choices, not an index. */
const FACET_LIMIT = 50

function sortKeyOf(doc: IndexableDocument, key: string): string {
  if (key === 'title') return doc.title.toLowerCase()
  if (key === 'updated') return doc.updatedAt.toISOString()
  return listSortKey(doc.properties[key]?.[0])
}

function compareKeys(left: readonly [string, string], right: readonly [string, string]): number {
  if (left[0] !== right[0]) return left[0] < right[0] ? -1 : 1
  if (left[1] !== right[1]) return left[1] < right[1] ? -1 : 1
  return 0
}


function matches(
  doc: IndexableDocument,
  request: DocumentListRequest,
  skip: ReadonlySet<string> = new Set(),
): boolean {
  const text = request.text?.toLowerCase()
  if (text !== undefined && !skip.has('text')) {
    const named = doc.title.toLowerCase().includes(text)
    const numbered = request.textProperties.some((key) =>
      (doc.properties[key] ?? []).some((value) => value.startsWith(text)),
    )
    if (!named && !numbered) return false
  }
  for (const [key, value] of Object.entries(request.where)) {
    if (skip.has(key)) continue
    if (!(doc.properties[key] ?? []).includes(value)) return false
  }
  if (request.since !== undefined && !skip.has(request.since.key)) {
    const held = doc.properties[request.since.key]?.[0]
    if (held === undefined || held < request.since.from) return false
  }
  return true
}

function inScope(doc: IndexableDocument, request: DocumentListRequest): boolean {
  if (doc.workspaceId !== request.workspaceId) return false
  if (request.collectionId !== undefined && doc.collectionId !== request.collectionId) return false
  if (request.type !== undefined && !(doc.properties['type'] ?? []).includes(request.type)) {
    return false
  }
  if (request.tag !== undefined) {
    const wanted = normaliseTag(request.tag)
    if (wanted === null || !expandTagPaths(doc.tags).includes(wanted)) return false
  }
  return true
}

/**
 * The list over documents already narrowed to those the caller may read: the
 * in-memory index's answer, and the reference the Postgres adapter is held to.
 */
export function listDocuments(
  visible: readonly IndexableDocument[],
  request: DocumentListRequest,
): DocumentListPage {
  const scoped = visible.filter((doc) => inScope(doc, request))
  const narrowed = scoped.filter((doc) => matches(doc, request))
  const { key, descending } = request.sort
  const keyed = narrowed
    .map((doc) => ({ doc, at: [sortKeyOf(doc, key), doc.documentId] as const }))
    .toSorted((a, b) => (descending ? -1 : 1) * compareKeys(a.at, b.at))

  const after = request.after === undefined ? null : decodeListCursor(request.after)
  const before = request.before === undefined ? null : decodeListCursor(request.before)
  const sign = descending ? -1 : 1
  const position = (cursor: { key: string; id: DocumentId }) =>
    keyed.findIndex((row) => sign * compareKeys(row.at, [cursor.key, cursor.id]) > 0)
  let start = 0
  if (after !== null) {
    const found = position(after)
    start = found === -1 ? keyed.length : found
  } else if (before !== null) {
    const found = keyed.findIndex((row) => sign * compareKeys(row.at, [before.key, before.id]) >= 0)
    start = Math.max((found === -1 ? keyed.length : found) - request.limit, 0)
  }
  const page = keyed.slice(start, start + request.limit)
  const first = page[0]
  const last = page.at(-1)

  const facets = Object.fromEntries(
    request.facets.map((facetKey) => {
      const counts = new Map<string, number>()
      for (const doc of scoped) {
        if (!matches(doc, request, new Set([facetKey]))) continue
        addCounts(
          counts,
          (doc.properties[facetKey] ?? []).map((value) => ({ value, count: 1 })),
        )
      }
      return [facetKey, rankFacetCounts(counts, FACET_LIMIT)]
    }),
  )

  return {
    rows: page.map(({ doc }) => ({
      documentId: doc.documentId,
      title: doc.title,
      updatedAt: doc.updatedAt,
      properties: Object.fromEntries(
        request.columns.flatMap((column) =>
          doc.properties[column] === undefined ? [] : [[column, doc.properties[column]]],
        ),
      ),
    })),
    matched: narrowed.length,
    total: scoped.length,
    first: first === undefined ? 0 : start + 1,
    ...(last !== undefined && start + page.length < keyed.length
      ? { next: encodeListCursor({ key: last.at[0], id: last.doc.documentId }) }
      : {}),
    ...(first !== undefined && start > 0
      ? { previous: encodeListCursor({ key: first.at[0], id: first.doc.documentId }) }
      : {}),
    facets,
  }
}

