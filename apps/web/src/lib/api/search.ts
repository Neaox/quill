import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'

import type { ApiClient } from '@quill/api-client'

import { useApiClient } from './client-context.tsx'
import { ApiError } from './errors.ts'
import { request } from './http.ts'
import { queryKeys } from './query-keys.ts'
import type {
  FacetName,
  SearchPropertyDeclaration,
  SearchResults,
  SearchSuggestionField,
  SearchSuggestions,
} from './types.ts'

/**
 * `GET /api/search`, for both surfaces that read it: the command palette,
 * which asks for one short page as somebody types, and the results page,
 * which pages through the whole answer.
 *
 * One module, because they are the same request with different limits, and a
 * second spelling of it would be a second chance for the two to disagree
 * about what a cursor means or which workspace the search was run from.
 */

/**
 * The longest query the server will read: `GET /api/search`'s `q` is capped at
 * 512 by its schema, so anything longer is a `400` rather than a search. It
 * lives here, beside the request, because it is a fact about the route rather
 * than about either surface.
 */
export const MAX_QUERY_LENGTH = 512

export function queryTooLong(query: string): boolean {
  return query.length > MAX_QUERY_LENGTH
}

/** What the palette shows without scrolling; the results page asks for more. */
export const PALETTE_LIMIT = 8

/** The results page's page size. The server's own default and maximum are 20 and 50. */
export const RESULTS_LIMIT = 20

/**
 * The facets the results page asks for, in the order it shows them. The route's
 * loader and the page's hook both read this, so they share one cache entry
 * (the key carries the facets).
 */
export const RESULTS_FACETS: readonly FacetName[] = ['tag', 'status', 'collection']

/** The facets the results page asks for: the built-in ones, then each declared property counted. */
export function resultsFacets(properties: readonly SearchPropertyDeclaration[]): readonly string[] {
  return [
    ...RESULTS_FACETS,
    ...properties.filter((property) => property.facet).map(({ name }) => name),
  ]
}

/** Declarations change when an administrator saves settings: rarely, and never mid-search. */
const PROPERTIES_STALE_MS = 5 * 60 * 1000

/**
 * `GET /api/search/properties`: the declared properties a search from this
 * workspace reads (ADR-010, amendment of 2026-12-14), so the chips and the
 * facets read the text as the server does.
 */
export function searchPropertiesQueryOptions(client: ApiClient, workspaceId: string | null) {
  return {
    queryKey: queryKeys.searchProperties(workspaceId),
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      (
        await request(
          client.GET('/api/search/properties', {
            signal,
            params: { query: workspaceId === null ? {} : { workspace: workspaceId } },
          }),
        )
      ).properties,
    staleTime: PROPERTIES_STALE_MS,
  }
}

/** The declarations in effect; none until they have arrived, which reads the text as plain words. */
export function useSearchProperties(
  workspaceId: string | null,
): readonly SearchPropertyDeclaration[] {
  const client = useApiClient()
  return useQuery(searchPropertiesQueryOptions(client, workspaceId)).data ?? NO_PROPERTIES
}

const NO_PROPERTIES: readonly SearchPropertyDeclaration[] = []

export interface SearchInput {
  /** Exactly what was typed. Trimmed here, so a trailing space is not a new search. */
  readonly query: string
  /**
   * The workspace the search is being run *from*, by id or slug (ADR-035), or
   * `null` outside one. It changes what is preferred, never what is visible:
   * matches there come back in `current` and everything else is grouped under
   * `elsewhere` (quill-plan.md §15).
   */
  readonly workspaceId: string | null
  readonly limit?: number
}

export interface SearchResultsInput extends SearchInput {
  /**
   * The facets to count alongside the first page. Only the results page asks:
   * counting is extra work for the server, and the palette has no room to show
   * the answer.
   */
  readonly facets?: readonly string[] | undefined
}

/**
 * `signal` is TanStack Query's own, and it aborts the moment its observer is
 * superseded or unmounted. Typeahead is where that earns its keep: every
 * debounced word starts a request, and without this each one runs to
 * completion against the server's 300 ms budget (quill-plan.md section 31)
 * long after the key it belonged to has been replaced. `openapi-fetch` passes
 * it straight to `fetch`.
 */
function fetchPage(
  client: ApiClient,
  input: SearchInput,
  cursor: string | undefined,
  signal: AbortSignal,
  facets: readonly string[] = [],
): Promise<SearchResults> {
  return request(
    client.GET('/api/search', {
      signal,
      params: {
        query: {
          q: input.query.trim(),
          ...(input.workspaceId === null ? {} : { workspace: input.workspaceId }),
          ...(input.limit === undefined ? {} : { limit: input.limit }),
          ...(cursor === undefined ? {} : { cursor }),
          // Counted over the whole match set, so later pages add nothing.
          ...(cursor !== undefined || facets.length === 0 ? {} : { facets: facets.join(',') }),
        },
      },
    }),
  )
}

/**
 * One page, for the palette.
 *
 * `enabled` on a query with something in it: `q` has a minimum length of one
 * on the wire, so asking with an empty box would be a 400 rather than an
 * empty list — and an empty box is not a search anyway.
 */
export function searchQueryOptions(client: ApiClient, input: SearchInput) {
  const query = input.query.trim()
  return {
    queryKey: queryKeys.search(input.workspaceId, query, null),
    queryFn: ({ signal }: { signal: AbortSignal }) => fetchPage(client, input, undefined, signal),
    enabled: query !== '' && !queryTooLong(query),
    // The previous answer stays on screen while the next one is fetched, so a
    // list does not blink to empty between keystrokes; `isFetching` is what
    // the field's busy state reads (`docs/design/feedback.md`).
    placeholderData: keepPreviousData,
  }
}

export function useSearch(input: SearchInput) {
  const client = useApiClient()
  return useQuery(searchQueryOptions(client, { limit: PALETTE_LIMIT, ...input }))
}

/**
 * Every page, for the results route: keyset paging through `nextCursor`,
 * which also pins the instant the first page was ranked at, so the recency
 * boost cannot shuffle later pages
 * (`docs/architecture/api-contract-m2.md`).
 */
export function searchResultsQueryOptions(client: ApiClient, input: SearchResultsInput) {
  const query = input.query.trim()
  const facets = input.facets ?? []
  return {
    queryKey: queryKeys.searchResults(input.workspaceId, query, facets.join(',')),
    queryFn: ({ pageParam, signal }: { pageParam: string | undefined; signal: AbortSignal }) =>
      fetchPage(client, { limit: RESULTS_LIMIT, ...input }, pageParam, signal, facets),
    initialPageParam: undefined,
    getNextPageParam: (lastPage: SearchResults) => lastPage.nextCursor,
    enabled: query !== '' && !queryTooLong(query),
  }
}

export function useSearchResults(input: SearchResultsInput) {
  const client = useApiClient()
  return useInfiniteQuery(searchResultsQueryOptions(client, input))
}

/** How long a list of suggestions is trusted: a name that was just added should turn up soon. */
const SUGGESTIONS_STALE_MS = 30_000

export interface SearchSuggestionsInput {
  /** The filter being typed; undefined when the caret is not in one, which asks nothing. */
  readonly field: SearchSuggestionField | undefined
  /** What has been typed after the colon. Debounce it at the call site, not here. */
  readonly prefix: string
  /** The workspace the search is run from, by id or slug, or `null` outside one. */
  readonly workspaceId: string | null
}

/**
 * `GET /api/search/suggestions`: the values a filter could take, for the
 * typeahead under a search field.
 *
 * The previous answer stays while the next is fetched (`keepPreviousData`), so
 * the list narrows in place rather than flickering to nothing between
 * keystrokes, and the abort `signal` cancels the request a newer prefix has
 * made pointless. The wait for a pause in typing belongs to the caller
 * (`useDebouncedValue`): this hook asks about exactly what it is given.
 */
export function useSearchSuggestions({ field, prefix, workspaceId }: SearchSuggestionsInput) {
  const client = useApiClient()
  return useQuery({
    queryKey: queryKeys.searchSuggestions(workspaceId, field ?? null, prefix),
    queryFn: ({ signal }): Promise<SearchSuggestions> =>
      request(
        client.GET('/api/search/suggestions', {
          signal,
          params: {
            query: {
              // `enabled` below guarantees a field by the time this runs.
              field: field ?? 'by',
              ...(prefix === '' ? {} : { prefix }),
              ...(workspaceId === null ? {} : { workspace: workspaceId }),
            },
          },
        }),
      ),
    enabled: field !== undefined,
    staleTime: SUGGESTIONS_STALE_MS,
    placeholderData: keepPreviousData,
  })
}

/** The three ways a query is refused, so a field can say which and point at it. */
export type InvalidQueryKind = 'unterminated-quote' | 'empty-filter-value' | 'nothing-to-search-for'

export interface InvalidQuery {
  readonly kind: string
  /** The offset into the query the server could not get past. */
  readonly position: number
  readonly message: string
}

function isInvalidQueryDetails(value: unknown): value is { kind: string; position: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    'position' in value &&
    typeof value.position === 'number'
  )
}

/**
 * `422 invalid_query` as something a search box can draw: which of the three
 * refusals it was, and the character it happened at
 * (`docs/architecture/api-contract-m2.md`). Anything else — a network
 * failure, a 500, a body that does not carry the documented details — reads
 * as `undefined`, and the caller shows its ordinary error state instead.
 */
export function readInvalidQuery(error: unknown): InvalidQuery | undefined {
  if (!(error instanceof ApiError) || error.code !== 'invalid_query') return undefined
  if (!isInvalidQueryDetails(error.details)) return undefined
  return { kind: error.details.kind, position: error.details.position, message: error.message }
}
