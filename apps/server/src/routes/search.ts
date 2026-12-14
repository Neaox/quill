import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import {
  listVisibleWorkspaces,
  readSearchProperties,
  suggestSearchValues,
} from '@quill/application'
import type { Authorizer, SearchProperty, VisibleWorkspace } from '@quill/application'
import type { CollectionId, WorkspaceId } from '@quill/domain'
import type { FacetCounts } from '@quill/application'
import type { QueryParseError, SearchServiceResults } from '@quill/search'
import { Type } from '@sinclair/typebox'
import type { FastifyPluginAsync } from 'fastify'

import { authorizerFor, isInstanceAdmin } from '../application/authorization.ts'
import { readableDocuments, resolveWorkspaceId } from '../application/references.ts'
import type { AppDependencies } from '../dependencies.ts'
import { AppError, notFound, unprocessable } from '../errors.ts'
import { decodeSearchCursor } from '../infrastructure/search/cursor.ts'
import { sessionRateLimit } from '../plugins/rate-limit.ts'
import {
  facetNamesFrom,
  FACET_VALUE_LIMIT,
  FACETS_PATTERN,
  toFacetsResponse,
} from './search-facets.ts'
import type { FacetsResponse } from './search-facets.ts'
import { unsearchable } from './search-query.ts'
import { SearchResultsSchema, toSearchResponse } from './search-response.ts'
import type { SearchContext } from './search-response.ts'
import { shareVisibility, visibilityFilter } from '@quill/search'

/**
 * `GET /api/search` (ADR-010, quill-plan.md §15;
 * `docs/architecture/api-contract-m2.md`).
 *
 * Search is the one surface that crosses workspaces, so the answer is shaped
 * that way rather than as one flat list: `current` is what matched in the
 * workspace the caller is looking at, and `elsewhere` is every other
 * workspace they may read, grouped, each group ordered by its own best match.
 * A client renders the first as results and the second as suggestions.
 *
 * Three things are deliberate:
 *
 * - **The workspaces searched are the ones the caller may read**, resolved by
 *   `listVisibleWorkspaces` — the same answer the workspace picker gives — and
 *   the per-document filter is applied inside the engine's query (ADR-012).
 *   Search never widens what a person can see; it only makes it findable.
 * - **Nothing is audited.** A search is a read, and an audit row per keystroke
 *   would be a log of what everybody was looking for, which is a privacy
 *   liability rather than a security record (ADR-011 audits without secrets;
 *   this is the same instinct applied to queries).
 * - **It has its own rate limit**, keyed by session, because a search box
 *   answers as somebody types and the authentication budget is deliberately
 *   far too small for that.
 */

const SearchQuerystringSchema = Type.Object({
  /**
   * At least one character, because an empty box is not a search: `GET
   * /api/search` with nothing in it would be an endpoint for enumerating
   * every document somebody may read, which is a different thing with
   * different rules.
   */
  q: Type.String({ minLength: 1, maxLength: 512 }),
  /** The workspace the caller is in, by id or slug. Absent means no workspace is preferred. */
  workspace: Type.Optional(Type.String({ minLength: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 50 })),
  cursor: Type.Optional(Type.String({ maxLength: 1024 })),
  /**
   * Which facets to count, comma-separated: `tag`, `status`, `collection`, and
   * the declared properties in effect whose `facet` is set. Absent means none
   * and costs nothing; anything else is a `400`.
   */
  facets: Type.Optional(Type.String({ pattern: FACETS_PATTERN, maxLength: 512 })),
})

const PropertiesQuerystringSchema = Type.Object({
  /** The workspace the caller is in, by id or slug: its declarations join the organisation's. */
  workspace: Type.Optional(Type.String({ minLength: 1 })),
})

const PropertiesResponseSchema = Type.Object({
  /** The declared properties in effect, the organisation's first (ADR-010, amendment of 2026-12-14). */
  properties: Type.Array(
    Type.Object({
      /** The front-matter key and the filter's name: `<name>:<value>`. */
      name: Type.String(),
      label: Type.String(),
      /** Whether `GET /api/search` counts it when it is named in `facets`. */
      facet: Type.Boolean(),
    }),
  ),
})

const SUGGESTION_FIELDS = ['by', 'team', 'tag', 'collection', 'in', 'status'] as const
type BuiltInSuggestionField = (typeof SUGGESTION_FIELDS)[number]

/** A built-in filter's name or a declared property's: `FACETS_PATTERN`'s one name. */
const SUGGESTION_FIELD_PATTERN = '^[a-z][a-z0-9_-]{0,63}$'

function isBuiltInSuggestionField(field: string): field is BuiltInSuggestionField {
  return (SUGGESTION_FIELDS as readonly string[]).includes(field)
}

const SuggestionsQuerystringSchema = Type.Object({
  /**
   * Which filter's value is being completed: one of the built-in filters, or a
   * declared property's name. Anything else is a `400`.
   */
  field: Type.String({ pattern: SUGGESTION_FIELD_PATTERN, maxLength: 64 }),
  /** What has been typed after the colon; empty offers the most relevant values outright. */
  prefix: Type.Optional(Type.String({ maxLength: 100 })),
  /** The workspace the caller is in, by id or slug, as for a search: it changes the order of the lookup, never the visibility. */
  workspace: Type.Optional(Type.String({ minLength: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 10 })),
})

const SuggestionsResponseSchema = Type.Object({
  field: Type.String(),
  suggestions: Type.Array(
    Type.Object({
      /** What goes after `field:`; the client quotes it when it needs to. */
      value: Type.String(),
      /** What the list shows. */
      label: Type.String(),
    }),
  ),
})

/** Ten is a dropdown; more is a list nobody reads, and a bigger bound is a bigger scan per keystroke. */
const DEFAULT_SUGGESTIONS = 8

export function searchRoutes(deps: AppDependencies): FastifyPluginAsync {
  return async (rawApp) => {
    const app = rawApp.withTypeProvider<TypeBoxTypeProvider>()

    app.get(
      '/api/search',
      {
        preHandler: app.requireSession,
        config: sessionRateLimit('search', deps.config.searchRateLimitMax),
        schema: {
          querystring: SearchQuerystringSchema,
          response: { 200: SearchResultsSchema },
        },
      },
      async (request) => {
        const authorizer = authorizerFor(deps, request)
        const identities = await authorizer.identities()
        const readable = await listVisibleWorkspaces(deps, {
          identities,
          seesEverything: await isInstanceAdmin(deps, request),
        })

        const currentWorkspaceId = await resolveCurrent(deps, request.query.workspace, readable)
        const properties = await readSearchProperties(deps, currentWorkspaceId)
        refuseUnsearchableQuery(request.query.q, properties)

        const cursor = request.query.cursor
        if (cursor !== undefined && decodeSearchCursor(cursor) === null) {
          throw unprocessable('invalid_cursor', 'That cursor did not come from a search here')
        }

        const filter = visibilityFilter(
          readable.workspaces.map((visible) => visible.workspace.id as WorkspaceId),
          identities,
        )
        const selection =
          request.query.facets === undefined
            ? { kind: 'facets' as const, facets: [], properties: [] }
            : facetNamesFrom(request.query.facets, properties)
        if (selection.kind === 'unknown') {
          throw new AppError(
            400,
            'unknown_facet',
            `"${selection.name}" is not a facet, or a property declared to be counted`,
          )
        }
        const counted = selection.facets.length + selection.properties.length > 0

        // The counts and the page are independent questions over the same
        // set, so they are asked together; the caller's visibility is worked
        // out once for both, which is most of what either costs.
        const visibility = shareVisibility(filter)
        const [results, facets, archivedHidden] = await Promise.all([
          deps.search.search({
            queryText: request.query.q,
            filter,
            visibility,
            properties,
            ...(currentWorkspaceId === null ? {} : { currentWorkspaceId }),
            ...(request.query.limit === undefined ? {} : { limit: request.query.limit }),
            ...(cursor === undefined ? {} : { cursor }),
          }),
          counted
            ? deps.search.facets({
                queryText: request.query.q,
                filter,
                visibility,
                properties,
                ...(currentWorkspaceId === null ? {} : { currentWorkspaceId }),
                facets: selection.facets,
                ...(selection.properties.length === 0
                  ? {}
                  : {
                      propertyFacets: selection.properties.map(({ name }) => name),
                    }),
                limit: FACET_VALUE_LIMIT,
              })
            : undefined,
          // Counted with the facets, so only the first page asks for it.
          request.query.facets === undefined
            ? undefined
            : deps.search.archivedHidden({
                queryText: request.query.q,
                filter,
                visibility,
                properties,
                ...(currentWorkspaceId === null ? {} : { currentWorkspaceId }),
              }),
        ])

        const page = answered(results)
        const response = toSearchResponse(
          request.query.q,
          page,
          await loadContext(deps, authorizer, page, readable.workspaces),
        )
        const hidden = archivedHidden === undefined ? 0 : answered(archivedHidden)
        return {
          ...response,
          ...(facets === undefined
            ? {}
            : { facets: await describeFacets(deps, answered(facets), selection.properties) }),
          ...(hidden === 0 ? {} : { archivedHidden: hidden }),
        }
      },
    )

    /**
     * `GET /api/search/properties`: the declared properties a search from a
     * workspace reads (ADR-010, amendment of 2026-12-14), so the search box,
     * its chips and the facets read the text as the server will.
     *
     * Names and labels an administrator chose, for anybody signed in who may
     * read the workspace: the same people who can search from it. It shares
     * the search rate-limit bucket, since the same page asks for both.
     */
    app.get(
      '/api/search/properties',
      {
        preHandler: app.requireSession,
        config: sessionRateLimit('search', deps.config.searchRateLimitMax),
        schema: {
          querystring: PropertiesQuerystringSchema,
          response: { 200: PropertiesResponseSchema },
        },
      },
      async (request) => {
        const authorizer = authorizerFor(deps, request)
        const readable = await listVisibleWorkspaces(deps, {
          identities: await authorizer.identities(),
          seesEverything: await isInstanceAdmin(deps, request),
        })
        const currentWorkspaceId = await resolveCurrent(deps, request.query.workspace, readable)
        return {
          properties: [...(await readSearchProperties(deps, currentWorkspaceId))],
        }
      },
    )

    /**
     * `GET /api/search/suggestions`: completes the value of a filter as it is
     * typed (ADR-010, amendment of 2026-10-17).
     *
     * It is a search with the document left off, and keeps a search's rules:
     * it is drawn from what the caller may already read, answers names and
     * never addresses, shares the search rate-limit bucket (a box asks as
     * somebody types, and the two come from the same box), and is not
     * audited — a log of what everybody was about to look for is a liability
     * and not a record. The orchestration is `suggestSearchValues`; this only
     * resolves who is asking and where.
     */
    app.get(
      '/api/search/suggestions',
      {
        preHandler: app.requireSession,
        config: sessionRateLimit('search', deps.config.searchRateLimitMax),
        schema: {
          querystring: SuggestionsQuerystringSchema,
          response: { 200: SuggestionsResponseSchema },
        },
      },
      async (request) => {
        const authorizer = authorizerFor(deps, request)
        const identities = await authorizer.identities()
        const readable = await listVisibleWorkspaces(deps, {
          identities,
          seesEverything: await isInstanceAdmin(deps, request),
        })
        const currentWorkspaceId = await resolveCurrent(deps, request.query.workspace, readable)

        const { field } = request.query
        const declared = isBuiltInSuggestionField(field)
          ? undefined
          : (await readSearchProperties(deps, currentWorkspaceId)).find(
              (property) => property.name === field,
            )
        if (!isBuiltInSuggestionField(field) && declared === undefined) {
          throw new AppError(
            400,
            'unknown_field',
            `"${field}" is not a filter, or a declared property`,
          )
        }

        const suggestions = await suggestSearchValues(deps, {
          field: declared === undefined && isBuiltInSuggestionField(field) ? field : 'property',
          ...(declared === undefined ? {} : { property: declared.name }),
          prefix: request.query.prefix ?? '',
          limit: request.query.limit ?? DEFAULT_SUGGESTIONS,
          identities,
          readable: readable.workspaces,
          ...(currentWorkspaceId === null ? {} : { currentWorkspaceId }),
        })

        return { field: request.query.field, suggestions: [...suggestions] }
      },
    )
  }
}

/**
 * The answer of a service call, or the refusal for a query it could not read.
 *
 * `refuseUnsearchableQuery` parsed this same text a moment ago and threw if it
 * would not parse, so the service's own refusal is unreachable from here; it
 * is answered rather than ignored because the day the two readings differ is
 * the day this matters.
 */
function answered<Value>(
  result:
    | { readonly ok: true; readonly value: Value }
    | { readonly ok: false; readonly error: QueryParseError },
): Value {
  /* v8 ignore next 6 -- see above: unreachable while the grammar has one reading. */
  if (!result.ok) {
    throw unprocessable('invalid_query', result.error.message, {
      kind: result.error.kind,
      position: result.error.position,
    })
  }
  return result.value
}

/**
 * The engine's counts as the response, with the collections named from one
 * lookup for all of them (rule 13: never one per value).
 */
async function describeFacets(
  deps: AppDependencies,
  counts: FacetCounts,
  properties: readonly SearchProperty[],
): Promise<FacetsResponse> {
  const collectionIds = (counts.collection ?? []).map((entry) => entry.value as CollectionId)
  const collections =
    collectionIds.length === 0 ? [] : await deps.uow.repos.collections.listByIds(collectionIds)
  return toFacetsResponse(
    counts,
    new Map(collections.map((collection) => [collection.id, collection.name])),
    FACET_VALUE_LIMIT,
    properties,
  )
}

/**
 * Refuses a query that asks for everything.
 *
 * The rule is `unsearchable` in `search-query.ts`, which the public site reads
 * too; what differs is the answer, and that is this route's to give. The parse
 * runs again inside the service a moment later — a few microseconds spent to
 * keep one grammar: the route decides what it will accept, `createSearchService`
 * owns the pipeline, and neither has a second reading of the language.
 */
function refuseUnsearchableQuery(queryText: string, properties: readonly SearchProperty[]): void {
  const refusal = unsearchable(queryText, { properties })
  if (refusal === null) return
  if (refusal.kind === 'unparsed') {
    throw unprocessable('invalid_query', refusal.error.message, {
      kind: refusal.error.kind,
      position: refusal.error.position,
    })
  }
  throw unprocessable(
    'invalid_query',
    'A search needs something to look for, not only things to leave out',
    { kind: 'nothing-to-search-for', position: 0 },
  )
}

/**
 * The workspace the caller says they are in, or null.
 *
 * It has to be one they may read, and it is checked against the readable set
 * rather than by a second permission call: a workspace that is not in that
 * set would contribute nothing to the results anyway, and answering "not
 * found" says no more than the picker already does.
 */
async function resolveCurrent(
  deps: AppDependencies,
  reference: string | undefined,
  readable: { readonly workspaces: readonly VisibleWorkspace[] },
): Promise<WorkspaceId | null> {
  if (reference === undefined) return null
  const workspaceId = await resolveWorkspaceId(deps, reference)
  const known = readable.workspaces.some((visible) => visible.workspace.id === workspaceId)
  if (!known) throw notFound('Workspace not found')
  return workspaceId
}

/**
 * Everything the response needs that the index does not hold: the document
 * rows behind the hits, and the collections they sit in.
 *
 * One query for every document on the page, one for everyone who has published
 * any of them, and one per workspace that actually appears in it — never one
 * per hit (AGENTS.md rule 13).
 */
async function loadContext(
  deps: AppDependencies,
  authorizer: Authorizer,
  results: SearchServiceResults,
  readable: readonly VisibleWorkspace[],
): Promise<SearchContext> {
  const hits = [...results.current, ...results.elsewhere.flatMap((group) => group.hits)]
  const documents = await deps.uow.repos.documents.listByIds(hits.map((hit) => hit.documentId))
  const workspaceIds = new Set(documents.map((document) => document.workspaceId))

  const [collections, contributorsById, replacements] = await Promise.all([
    Promise.all(
      [...workspaceIds].map((workspaceId) =>
        deps.uow.repos.collections.listByWorkspace(workspaceId),
      ),
    ),
    deps.uow.repos.revisions.listContributorsForDocuments(documents.map((document) => document.id)),
    // The pages deprecated hits name as their replacement, as this reader may
    // open them: one lookup for all of them, and a page they may not open is
    // simply not named (ADR-046).
    readableDocuments(
      deps,
      authorizer,
      hits.flatMap((hit) =>
        hit.lifecycle === 'deprecated' && hit.supersededBy !== undefined ? [hit.supersededBy] : [],
      ),
    ),
  ])

  return {
    documentsById: new Map(documents.map((document) => [document.id, document])),
    workspacesById: new Map(
      readable.map((visible) => [visible.workspace.id as WorkspaceId, visible.workspace]),
    ),
    collectionsById: new Map(
      collections.flat().map((collection) => [collection.id as CollectionId, collection]),
    ),
    contributorsById,
    replacements,
  }
}
