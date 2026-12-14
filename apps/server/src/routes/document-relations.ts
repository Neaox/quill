import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import type { FastifyPluginAsync } from 'fastify'

import { authorizerFor, requireDocumentAccess } from '../application/authorization.ts'
import { documentRelations } from '../application/document-relations.ts'
import { resolveDocumentId } from '../application/references.ts'
import type { AppDependencies } from '../dependencies.ts'
import { sessionRateLimit } from '../plugins/rate-limit.ts'
import { IdParamsSchema } from './document-schemas.ts'

const RelatedPageSchema = Type.Object({
  documentId: Type.String(),
  title: Type.String(),
  /** The page's reading address in the app (ADR-035). */
  href: Type.String(),
})

const RelationsSchema = Type.Object({
  /** The pages whose bodies link here that the reader may open, by title: the count is its length. */
  referencedBy: Type.Array(RelatedPageSchema),
  /** At most five pages sharing the most tags, never archived or deprecated. */
  related: Type.Array(RelatedPageSchema),
})

/**
 * `GET /api/documents/:id/relations`: "Referenced by" and "Related" beside a
 * page in the app (ADR-031, "Backlinks and related documents").
 *
 * Both lists come from the same permission-filtered paths everything else a
 * reader sees does, and name only pages this reader may open; the page itself
 * is a `404` to somebody who may not read it (ADR-012). It depends on the
 * reader and on other pages' titles, so it is never shared.
 */
export function documentRelationsRoutes(deps: AppDependencies): FastifyPluginAsync {
  return async (rawApp) => {
    const app = rawApp.withTypeProvider<TypeBoxTypeProvider>()

    app.get(
      '/api/documents/:id/relations',
      {
        preHandler: app.requireSession,
        // Each answer runs a search per tag, so a reader's budget bounds how often.
        config: sessionRateLimit('document-relations', deps.config.browseRateLimitMax),
        schema: { params: IdParamsSchema, response: { 200: RelationsSchema } },
      },
      async (request, reply) => {
        const authorizer = authorizerFor(deps, request)
        const access = await requireDocumentAccess(
          authorizer,
          await resolveDocumentId(deps, request.params.id),
          'view',
        )
        reply.header('cache-control', 'private, no-cache')
        const { referencedBy, related } = await documentRelations(deps, authorizer, access.document)
        return { referencedBy: [...referencedBy], related: [...related] }
      },
    )
  }
}
