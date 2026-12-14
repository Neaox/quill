import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import type { ApiClient } from '@quill/api-client'

import { importOnDemand } from '../on-demand-imports.ts'
import { useApiClient } from './client-context.tsx'
import { toApiError } from './errors.ts'
import { request } from './http.ts'
import { queryKeys } from './query-keys.ts'
import type {
  DocumentEnvelope,
  DocumentHistory,
  PublishedContent,
  Comparison,
  RenderedDocument,
  SourceComparison,
} from './types.ts'

/**
 * The read side of the M2 content API: the cached body, the live envelope,
 * the revision list, and the comparison of two versions (ADR-031,
 * `docs/architecture/api-contract-m2.md`).
 */

/**
 * A rendered body, plus the `ETag` the render cache set for it.
 *
 * The tag is kept with the body rather than in a store beside the cache so
 * the two can never disagree: an entry evicted by TanStack Query takes its
 * validator with it, and a 304 can only ever be answered from the entry that
 * produced the tag in the first place.
 */
export interface CachedRenderedDocument {
  readonly body: RenderedDocument
  readonly etag: string | null
}

/**
 * Fetches a rendered body, revalidating with `If-None-Match` when one is
 * already cached.
 *
 * `GET /documents/:id/rendered` tags its reply with the revision plus the
 * render version (ADR-031), so a document that has not been republished
 * answers `304 Not Modified` with no body at all. Returning the cached entry
 * unchanged on a 304 is what makes that saving real: the identical object
 * goes back into the cache, so React re-renders nothing and the highlighting
 * effect below does not run again.
 */
async function fetchRendered(
  client: ApiClient,
  queryClient: QueryClient,
  documentId: string,
  revision: string | undefined,
): Promise<CachedRenderedDocument> {
  const key = queryKeys.rendered(documentId, revision)
  const cached = queryClient.getQueryData<CachedRenderedDocument>(key)

  // Read straight off the client rather than through `request`: a 304 is
  // neither a success nor a failure to it, and the validator this revalidates
  // with lives in a response header rather than in the body.
  const { data, error, response } = await client.GET('/api/documents/{id}/rendered', {
    params: {
      path: { id: documentId },
      ...(revision === undefined ? {} : { query: { revision } }),
    },
    ...(cached?.etag == null ? {} : { headers: { 'If-None-Match': cached.etag } }),
  })

  if (response.status === 304 && cached !== undefined) return cached
  if (!response.ok) throw toApiError(response.status, error)
  if (data === undefined) {
    throw new Error('The server answered a rendered-body request with no body')
  }
  return { body: data, etag: response.headers.get('etag') }
}

/**
 * The rendered body of a document, at its head revision or at a named one.
 *
 * `staleTime: Infinity` is not a guess: the body is a pure function of the
 * Markdown and the renderer (ADR-031), so an entry keyed by an explicit
 * revision can never go stale. The head entry is invalidated by a publish or
 * a restore (`publishing.ts`), which is the only thing that can change it.
 */
export function renderedQueryOptions(
  client: ApiClient,
  queryClient: QueryClient,
  documentId: string,
  revision?: string,
) {
  return {
    queryKey: queryKeys.rendered(documentId, revision),
    queryFn: () => fetchRendered(client, queryClient, documentId, revision),
    staleTime: Number.POSITIVE_INFINITY,
  }
}

/** How long to wait before looking again for link previews that were being fetched, doubling each time. */
const PENDING_LINKS_FIRST_WAIT_MS = 2_000
const PENDING_LINKS_LOOKS = 5

/**
 * When to read a body again because some of its link previews were still
 * being fetched (ADR-042): 2, 4, 8, 16 seconds, then give up. The links stay
 * plain until a preview arrives, so giving up costs the reader nothing, and a
 * reader never polls for a site that is slow or down.
 */
export function pendingLinksInterval(pendingLinks: number, looks: number): number | false {
  if (pendingLinks === 0 || looks >= PENDING_LINKS_LOOKS) return false
  return PENDING_LINKS_FIRST_WAIT_MS * 2 ** (looks - 1)
}

export function useRenderedDocument(documentId: string, revision?: string) {
  const client = useApiClient()
  const queryClient = useQueryClient()
  return useQuery({
    ...renderedQueryOptions(client, queryClient, documentId, revision),
    refetchInterval: (query) =>
      pendingLinksInterval(query.state.data?.body.pendingLinks ?? 0, query.state.dataUpdateCount),
  })
}

/**
 * The live envelope: permissions, the lock holder, the last publish, review
 * status, and health signals (ADR-031).
 *
 * Deliberately *not* cached with the body. It is a property of now, so it is
 * re-read whenever the window regains focus rather than held until something
 * invalidates it.
 */
export function useDocumentEnvelope(documentId: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: queryKeys.envelope(documentId ?? ''),
    queryFn: () =>
      request<DocumentEnvelope>(
        client.GET('/api/documents/{id}/envelope', {
          params: { path: { id: documentId ?? '' } },
        }),
      ),
    // The frame asks on every place in a workspace; only a document has one.
    enabled: documentId !== undefined,
  })
}

/**
 * A document's published Markdown and front matter.
 *
 * Only the template picker reads this so far: a template *is* an ordinary
 * published document (ADR-029), and its questions live in its front matter,
 * so choosing one means reading the document it is.
 */
export function usePublishedContent(documentId: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: queryKeys.publishedContent(documentId ?? ''),
    queryFn: () => {
      if (documentId === undefined) {
        throw new Error('usePublishedContent: documentId is required once enabled')
      }
      return request<PublishedContent>(
        client.GET('/api/documents/{id}/content', { params: { path: { id: documentId } } }),
      )
    },
    enabled: documentId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
  })
}

/**
 * The published Markdown of a document as a reader may copy it: front matter
 * and presenter notes removed, title first (`readerMarkdown`). Read when
 * asked, from the content route, so it is always the head revision and never
 * a stale copy; the Markdown pipeline is fetched on first use, as most
 * readers never copy a page.
 */
export function usePublishedMarkdownLoader(documentId: string, title: string) {
  const client = useApiClient()
  return useCallback(async () => {
    const [content, { readerMarkdown }] = await Promise.all([
      request<PublishedContent>(
        client.GET('/api/documents/{id}/content', { params: { path: { id: documentId } } }),
      ),
      importOnDemand(() => import('@quill/markdown/reader-markdown')),
    ])
    return readerMarkdown({ markdown: content.markdown, title })
  }, [client, documentId, title])
}

/** Every revision that touched this document, newest first. */
export function useDocumentHistory(
  documentId: string,
  options: { readonly enabled?: boolean } = {},
) {
  const client = useApiClient()
  return useQuery({
    queryKey: queryKeys.history(documentId),
    queryFn: () =>
      request<DocumentHistory>(
        client.GET('/api/documents/{id}/history', { params: { path: { id: documentId } } }),
      ),
    enabled: options.enabled ?? true,
  })
}

/** The draft, as the newer side of a comparison: what the next publish would write. */
export const DRAFT_SIDE = 'draft'

export interface ComparisonRange {
  /** `null` compares against the empty document, which is what the route means by an absent `from`. */
  readonly from: string | null
  /** A revision, or `DRAFT_SIDE`. */
  readonly to: string
}

function comparisonQuery(range: ComparisonRange) {
  return { to: range.to, ...(range.from === null ? {} : { from: range.from }) }
}

/**
 * Two versions as one page (`GET /documents/:id/compare`). Two revisions are
 * immutable, so their comparison is too; a comparison with the draft is
 * asked for again whenever it is shown, because the draft is being written.
 */
export function useComparison(
  documentId: string,
  range: ComparisonRange,
  options: {
    /**
     * The version of the draft the answer is for, when the caller follows a draft being
     * written: a new version is a new question, and between one and the next the last
     * answer is the best there is, which keeps a summary of it from flickering.
     */
    readonly version?: number
  } = {},
) {
  const client = useApiClient()
  return useQuery({
    queryKey: queryKeys.comparison(documentId, range.from, range.to, options.version),
    placeholderData: (previous: Comparison | undefined) =>
      options.version === undefined ? undefined : previous,
    queryFn: () =>
      request<Comparison>(
        client.GET('/api/documents/{id}/compare', {
          params: { path: { id: documentId }, query: comparisonQuery(range) },
        }),
      ),
    staleTime: range.to === DRAFT_SIDE ? 0 : Number.POSITIVE_INFINITY,
  })
}

/** The two versions' Markdown by line, fetched only when the source view is open. */
export function useSourceComparison(
  documentId: string,
  range: ComparisonRange,
  options: { readonly enabled: boolean },
) {
  const client = useApiClient()
  return useQuery({
    queryKey: queryKeys.sourceComparison(documentId, range.from, range.to),
    queryFn: () =>
      request<SourceComparison>(
        client.GET('/api/documents/{id}/compare/source', {
          params: { path: { id: documentId }, query: comparisonQuery(range) },
        }),
      ),
    enabled: options.enabled,
    staleTime: range.to === DRAFT_SIDE ? 0 : Number.POSITIVE_INFINITY,
  })
}
