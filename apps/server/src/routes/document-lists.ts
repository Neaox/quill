import { Type } from '@sinclair/typebox'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import {
  parseDocumentListSlotKey,
  parseDocumentListViewer,
  renderDocumentList,
} from '@quill/markdown'
import { visibilityFilter } from '@quill/search'
import type { WorkspaceId } from '@quill/domain'
import type { FastifyPluginAsync } from 'fastify'

import { authorizerFor, requireDocumentAccess } from '../application/authorization.ts'
import { resolveDocumentId } from '../application/references.ts'
import type { AppDependencies } from '../dependencies.ts'
import { unprocessable } from '../errors.ts'
import { documentListing } from '../document-lists/fill.ts'
import { sessionRateLimit } from '../plugins/rate-limit.ts'
import { IdParamsSchema } from './document-schemas.ts'

const DocumentListQuerySchema = Type.Object({
  /** The slot's key (`documents?columns=…`): what the body's block asks. */
  slot: Type.String({ maxLength: 512 }),
  /** The reader's choices, as they are in the page's address. */
  q: Type.Optional(Type.String({ maxLength: 200 })),
  state: Type.Optional(Type.String({ maxLength: 64 })),
  area: Type.Optional(Type.String({ maxLength: 64 })),
  decided: Type.Optional(Type.String({ maxLength: 8 })),
  sort: Type.Optional(Type.String({ maxLength: 40 })),
  after: Type.Optional(Type.String({ maxLength: 512 })),
  before: Type.Optional(Type.String({ maxLength: 512 })),
})

const DocumentListSchema = Type.Object({
  /** The list, drawn by the one template every surface shares. */
  html: Type.String(),
  /** How many rows this page has. */
  count: Type.Integer({ minimum: 0 }),
})

/**
 * `GET /api/documents/:id/document-list`: what fills a `::documents` slot in
 * the app (ADR-058, ADR-032).
 *
 * The body is cached for every reader (ADR-031); this is the part that depends
 * on who is reading, so it is answered per request and never kept. The reader
 * must be able to view the page that holds the block. The rows are the ones the
 * index lists under the reader's own permission filter, inside its query, so a
 * title the reader cannot open is never selected. It answers HTML from the one
 * template, escaped by the serialiser, with each row at its reading address by
 * short key (ADR-035; AGENTS.md rule 8).
 */
export function documentListRoutes(deps: AppDependencies): FastifyPluginAsync {
  return async (rawApp) => {
    const app = rawApp.withTypeProvider<TypeBoxTypeProvider>()

    app.get(
      '/api/documents/:id/document-list',
      {
        preHandler: app.requireSession,
        config: sessionRateLimit('document-list', deps.config.browseRateLimitMax),
        schema: {
          params: IdParamsSchema,
          querystring: DocumentListQuerySchema,
          response: { 200: DocumentListSchema },
        },
      },
      async (request, reply) => {
        const query = parseDocumentListSlotKey(request.query.slot)
        if (query === undefined) {
          throw unprocessable('invalid_slot', 'That is not the key of a document list')
        }
        const authorizer = authorizerFor(deps, request)
        const access = await requireDocumentAccess(
          authorizer,
          await resolveDocumentId(deps, request.params.id),
          'view',
        )
        const viewer = parseDocumentListViewer(
          new URLSearchParams(
            Object.entries(request.query).flatMap(([name, value]): [string, string][] =>
              name === 'slot' || typeof value !== 'string' ? [] : [[name, value]],
            ),
          ),
        )
        const listing = await documentListing(
          deps,
          {
            workspaceId: access.workspace.id as WorkspaceId,
            filter: visibilityFilter(
              [access.workspace.id as WorkspaceId],
              await authorizer.identities(),
            ),
            // By id: the reading route resolves it to the page's own address (ADR-035).
            hrefOf: (id) => `/w/${access.workspace.slug}/d/${id}`,
          },
          query,
          viewer,
        )
        reply.header('cache-control', 'private, no-cache')
        return { html: renderDocumentList(listing, query, viewer), count: listing.rows.length }
      },
    )
  }
}
