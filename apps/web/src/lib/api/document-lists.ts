import { useCallback } from 'react'

import { documentListSlotKey } from '@quill/markdown/document-list-slot'
import type { DocumentListQuery } from '@quill/markdown/document-list-slot'

import { useApiClient } from './client-context.tsx'
import { request } from './http.ts'
import type { DocumentList } from './types.ts'

/** Lists the documents for one `::documents` slot, with the reader's choices from the address (ADR-058). */
export type DocumentListLoader = (
  documentId: string,
  query: DocumentListQuery,
  choices: URLSearchParams,
  signal: AbortSignal,
) => Promise<DocumentList>

/**
 * `GET /api/documents/:id/document-list`, as the reading view fills a slot with
 * it. Not a query: the table depends on who is reading and on the address, so
 * it is asked for afresh each time the body is mounted or the reader narrows it.
 */
export function useDocumentListLoader(): DocumentListLoader {
  const client = useApiClient()
  return useCallback<DocumentListLoader>(
    (documentId, query, choices, signal) =>
      request(
        client.GET('/api/documents/{id}/document-list', {
          params: {
            path: { id: documentId },
            query: {
              slot: documentListSlotKey(query),
              ...Object.fromEntries(
                (['q', 'state', 'area', 'decided', 'sort', 'after', 'before'] as const).flatMap(
                  (name) => {
                    const value = choices.get(name)
                    return value === null || value === '' ? [] : [[name, value]]
                  },
                ),
              ),
            },
          },
          signal,
        }),
      ),
    [client],
  )
}

/** One document's list loader, for its body's slots; stable while the document is. */
export function useDocumentListsOf(
  documentId: string,
): (
  query: DocumentListQuery,
  choices: URLSearchParams,
  signal: AbortSignal,
) => Promise<DocumentList> {
  const load = useDocumentListLoader()
  return useCallback(
    (query: DocumentListQuery, choices: URLSearchParams, signal: AbortSignal) =>
      load(documentId, query, choices, signal),
    [load, documentId],
  )
}
