import type { Result } from '@quill/domain'
import { ok } from '@quill/domain'

import { parseQuery, type QueryLanguageOptions, type QueryParseError } from '../query/parse.ts'
import { filter } from '../query/query.ts'
import { archivedPolicy } from './archived.ts'
import type { PhraseClause, SearchQuery, TermClause } from '../query/query.ts'
import { DEFAULT_RANKING_PROFILE, type RankingProfile } from '../ranking/ranking-profile.ts'
import { buildSnippet } from '../snippet/snippet.ts'
import { alsoCalled } from './also-called.ts'
import { groupByWorkspaceAffinity } from './group-by-workspace-affinity.ts'
import type { FacetsRequest, SearchRequest, SearchScope } from './search-request.ts'
import type { FacetCounts, SearchHit, SearchIndex } from './search-index.ts'
import type { SearchServiceHit, SearchServiceResults } from './search-result.ts'

const DEFAULT_LIMIT = 20

export interface SearchService {
  readonly profile: RankingProfile
  search(request: SearchRequest): Promise<Result<SearchServiceResults, QueryParseError>>
  /** What the query matches, counted by tag, status, collection and declared properties: see `SearchIndex.facets`. */
  facets(request: FacetsRequest): Promise<Result<FacetCounts, QueryParseError>>
  /**
   * How many archived pages the query matches that its results leave out, or 0
   * when they are included, asked for, or cannot match (`archivedPolicy`).
   */
  archivedHidden(request: ArchivedHiddenRequest): Promise<Result<number, QueryParseError>>
}

/** What counting the archived pages a search left out needs: the search's own text, visibility and scope. */
export type ArchivedHiddenRequest = Omit<FacetsRequest, 'facets' | 'limit' | 'propertyFacets'>

/**
 * Composes the search core end to end — the factory-plus-strategy shape
 * `docs/architecture/patterns.md` prescribes: `createX(config)` returning a
 * ready-to-use `X`, here choosing the ranking profile it runs with.
 *
 * The pipeline is parse -> the engine's `search` (which applies the
 * request's mandatory `VisibilityFilter` *inside* the query and the
 * `RankingProfile` to its own scoring) -> a snippet built from each hit's
 * own body text -> grouping by workspace affinity. `index` is this
 * package's own `SearchIndex` (`./search-index.ts`; see its doc comment for
 * how it relates to `@quill/application`'s port of the same name).
 * `profile` defaults to `DEFAULT_RANKING_PROFILE` when a caller has no
 * reason to override it.
 */
export function createSearchService(
  index: SearchIndex,
  profile: RankingProfile = DEFAULT_RANKING_PROFILE,
): SearchService {
  return {
    profile,

    async facets(request) {
      const parsed = parseQuery(request.queryText, languageOf(request))
      if (!parsed.ok) return parsed
      return ok(
        await index.facets(
          scoped(archivedPolicy(parsed.value).query, request.scope),
          request.filter,
          {
            facets: request.facets,
            ...(request.propertyFacets === undefined ? {} : { properties: request.propertyFacets }),
            limit: request.limit,
            ...(request.currentWorkspaceId === undefined
              ? {}
              : { currentWorkspaceId: request.currentWorkspaceId }),
            ...(request.visibility === undefined ? {} : { visibility: request.visibility }),
          },
        ),
      )
    },

    async archivedHidden(request) {
      const parsed = parseQuery(request.queryText, languageOf(request))
      if (!parsed.ok) return parsed
      const { query, hidden } = archivedPolicy(parsed.value)
      if (!hidden) return ok(0)
      // The same query with the exclusion turned round: what it left out.
      const asked = {
        clauses: [
          ...query.clauses.filter(
            (clause) =>
              !(
                clause.kind === 'filter' &&
                clause.key === 'status' &&
                clause.negated &&
                clause.value.toLowerCase() === 'archived'
              ),
          ),
          filter('status', 'archived'),
        ],
      }
      const counts = await index.facets(scoped(asked, request.scope), request.filter, {
        facets: ['status'],
        limit: 8,
        ...(request.currentWorkspaceId === undefined
          ? {}
          : { currentWorkspaceId: request.currentWorkspaceId }),
        ...(request.visibility === undefined ? {} : { visibility: request.visibility }),
      })
      return ok(counts.status?.find((entry) => entry.value === 'archived')?.count ?? 0)
    },

    async search(request) {
      const parsed = parseQuery(request.queryText, languageOf(request))
      if (!parsed.ok) return parsed
      const { query } = archivedPolicy(parsed.value)

      const hits = await index.search(scoped(query, request.scope), request.filter, profile, {
        limit: request.limit ?? DEFAULT_LIMIT,
        ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
        ...(request.currentWorkspaceId === undefined
          ? {}
          : { currentWorkspaceId: request.currentWorkspaceId }),
        ...(request.visibility === undefined ? {} : { visibility: request.visibility }),
      })

      const terms = matchableTerms(query.clauses)
      const scored = hits.hits.map((hit) => toServiceHit(hit, terms))
      const { current, elsewhere } = groupByWorkspaceAffinity(scored, request.currentWorkspaceId)

      return ok({
        current,
        elsewhere,
        ...(hits.nextCursor === undefined ? {} : { nextCursor: hits.nextCursor }),
      })
    },
  }
}

/** The query language a request is read in: with its declared properties, if it has any. */
function languageOf(request: Pick<SearchRequest, 'properties'>): QueryLanguageOptions {
  return request.properties === undefined ? {} : { properties: request.properties }
}

/**
 * The query with the caller's scope as one more required filter.
 *
 * Expressed in the query language rather than as a new engine option, so every
 * adapter already knows how to apply it — and applies it, like any filter,
 * inside the query where the limit is spent.
 */
function scoped(query: SearchQuery, scope: SearchScope | undefined): SearchQuery {
  return scope === undefined
    ? query
    : { clauses: [...query.clauses, filter('collection', scope.collectionId)] }
}

/** The words worth highlighting: positive terms and phrases, never an exclusion or a field filter's value. */
function matchableTerms(clauses: SearchQuery['clauses']): readonly string[] {
  return clauses
    .filter(
      (clause): clause is TermClause | PhraseClause => clause.kind !== 'filter' && !clause.negated,
    )
    .map((clause) => clause.value)
}

function toServiceHit(hit: SearchHit, terms: readonly string[]): SearchServiceHit {
  return {
    documentId: hit.documentId,
    workspaceId: hit.workspaceId,
    title: hit.title,
    snippet: buildSnippet(hit.body, terms),
    tags: hit.tags,
    alsoCalled: alsoCalled(terms, hit.title, hit.aliases),
    status: hit.status,
    lifecycle: hit.lifecycle,
    supersededBy: hit.supersededBy,
    supersededOn: hit.supersededOn,
    score: hit.score,
  }
}
