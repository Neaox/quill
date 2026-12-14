import { Type } from '@sinclair/typebox'
import type { Static } from '@sinclair/typebox'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import {
  createShareLink,
  documentReference,
  findShareLink,
  listShareLinks,
  readPublicFacts,
  readPublished,
  recordShareLinkUse,
  renderDocument,
  resolveDocumentReference,
  revokeShareLink,
  shareLinkNavigation,
  surfaceLinkRewriter,
  surfaceReplacement,
} from '@quill/application'
import type {
  Authorizer,
  DocumentRow,
  ResolvedShareLink,
  SharedNavigationNode,
  ShareLinkRow,
} from '@quill/application'
import { readerMarkdown, rewriteLinks } from '@quill/markdown'
import { isUuid, ROLES, SHARE_LINK_ROLES, SHARE_LINK_SCOPES, slugify } from '@quill/domain'
import type { DocumentId, Role, ShareLinkId, ShareLinkRole, ShareLinkScope } from '@quill/domain'
import type { FastifyPluginAsync, FastifyReply } from 'fastify'

import {
  authorizerFor,
  requireDocumentAccess,
  requireSharedDocument,
  SHARE_REFUSAL,
} from '../application/authorization.ts'
import {
  drawnTag,
  fillLinksForPublic,
  internalLinks,
  linkPreviewDependencies,
} from '../application/fill-links.ts'
import { linkEmbedRegistry } from '../infrastructure/link-preview/embed-config.ts'
import { resolveDocumentId } from '../application/references.ts'
import type { AppDependencies } from '../dependencies.ts'
import { AppError, notFound, notModified, unprocessable } from '../errors.ts'
import { requireAuthenticatedSession } from '../plugins/session.ts'
import { addressRateLimit } from '../plugins/rate-limit.ts'
import {
  IdParamsSchema,
  PublicFactsSchema,
  publicFactsResponse,
  RenderedSchema,
} from './document-schemas.ts'

/**
 * Share links (plan section 14; ADR-011; ADR-012).
 *
 * Two halves that barely speak to each other. The **managing** half sits
 * inside the application like every other route: a session, `manage` on the
 * document, and the ordinary error shape. The **reading** half is the only
 * unauthenticated, non-public surface the platform has, and everything about
 * it is shaped by what `docs/product/surfaces.md` says must never appear on a
 * share-link page:
 *
 * - **The token is the credential**, carried in the path because that is what
 *   makes a link a link. It never reaches a log — `plugins/logging.ts`
 *   redacts it from every request line — and never reaches an audit row,
 *   which names the link's id instead.
 * - **Every refusal is the same `404`.** An unknown token, an expired one, a
 *   revoked one, a document outside the link's scope, an unpublished
 *   document, and a document that does not exist are indistinguishable.
 * - **No drafts, no lock, no workspace.** The response carries the published
 *   body, the document's own name, and — for a subtree link — the published
 *   documents under it. Nothing else about the organisation travels.
 * - **Rate limited per address**, because the surface is anonymous and its
 *   security rests entirely on a token nobody can guess (ADR-011).
 * - **`noindex`**, on every response.
 *
 * A signed-in member who opens a share link gets the share-link page, not the
 * application: the session cookie is not read on these routes at all, so the
 * link looks the same to everyone who holds it — the same rule the public
 * site follows (`surfaces.md`).
 */

/** One bucket for the whole anonymous reading surface, keyed by source address. */
export const SHARE_READ_BUCKET = 'share:read'

const ShareLinkScopeSchema = Type.Unsafe<ShareLinkScope>({
  type: 'string',
  enum: [...SHARE_LINK_SCOPES],
})

/**
 * What a link a *reader* is holding carries: view only in the first release;
 * comment and edit arrive in M7 (plan section 14). `resolveShareLink`
 * refuses a link carrying anything else rather than reading it down, so this
 * is what the reading surface can ever answer.
 */
const ShareLinkRoleSchema = Type.Unsafe<ShareLinkRole>({
  type: 'string',
  enum: [...SHARE_LINK_ROLES],
})

/**
 * Any of the platform's roles: what a request may *ask* for, and what a
 * listed link may turn out to carry.
 *
 * Wider than the reading surface on purpose, in both directions. A schema
 * rejection says only that a value was not in a list; `422
 * share_link_role_unavailable` says which role was asked for and that this
 * release does not carry it, which is what the share dialog shows. And an
 * administrator must be able to see, and revoke, a link written by a newer
 * release — so the listing reports what is stored rather than asserting what
 * it hopes is stored.
 */
const RoleSchema = Type.Unsafe<Role>({ type: 'string', enum: [...ROLES] })

const NullableDateTime = Type.Union([Type.String({ format: 'date-time' }), Type.Null()])

export const ShareLinkSchema = Type.Object(
  {
    id: Type.String(),
    documentId: Type.String(),
    scope: ShareLinkScopeSchema,
    /** Today always `viewer`; see `RoleSchema`. */
    role: RoleSchema,
    expiresAt: NullableDateTime,
    createdBy: Type.String(),
    createdAt: Type.String({ format: 'date-time' }),
    revokedAt: NullableDateTime,
    /** When the link was last followed, so the list answers "is anyone using this?" */
    lastUsedAt: NullableDateTime,
  },
  { $id: 'ShareLink' },
)

export const ShareLinkListSchema = Type.Object({ links: Type.Array(Type.Ref(ShareLinkSchema)) })

export const CreateShareLinkBodySchema = Type.Object({
  scope: ShareLinkScopeSchema,
  role: Type.Optional(RoleSchema),
  /** Omitted for a link that never expires; a JSON `null` means the same. */
  expiresAt: Type.Optional(Type.Union([Type.String({ format: 'date-time' }), Type.Null()])),
})

export const CreatedShareLinkSchema = Type.Object({
  link: Type.Ref(ShareLinkSchema),
  /**
   * The raw token, returned exactly once. Only its SHA-256 is stored, so no
   * later request — by anyone, holding any permission — can produce it again.
   */
  token: Type.String(),
  /** The address to send someone, built from `APP_URL`. */
  url: Type.String(),
})

/** A document a share-link reader may move to, and the ones below it. */
export const SharedNodeSchema = Type.Recursive(
  (Self) =>
    Type.Object({
      id: Type.String(),
      shortId: Type.String(),
      title: Type.String(),
      slug: Type.String(),
      children: Type.Array(Self),
    }),
  { $id: 'SharedNode' },
)

const SharedDocumentFields = {
  id: Type.String(),
  shortId: Type.String(),
  title: Type.String(),
  /** Derived from the current title, exactly as `Document.slug` is (ADR-035). */
  slug: Type.String(),
  updatedAt: Type.String({ format: 'date-time' }),
}

export const SharedBodySchema = Type.Object({
  document: Type.Object(SharedDocumentFields),
  rendered: RenderedSchema,
  /** What the document states about itself that an outsider may see (ADR-059). */
  facts: PublicFactsSchema,
})

export const SharedDocumentSchema = Type.Object({
  link: Type.Object({
    scope: ShareLinkScopeSchema,
    role: ShareLinkRoleSchema,
    expiresAt: NullableDateTime,
  }),
  document: Type.Object(SharedDocumentFields),
  rendered: RenderedSchema,
  facts: PublicFactsSchema,
  /** Empty for a document-scoped link: the page offers no way out of its scope. */
  children: Type.Array(Type.Ref(SharedNodeSchema)),
})

/**
 * The two named schemas this file adds, registered so the OpenAPI description
 * carries one definition each and a generator can follow the self-reference
 * (see `document-schemas.ts`).
 */
export const SHARE_SCHEMAS = [ShareLinkSchema, SharedNodeSchema]

const TOKEN_MAX_LENGTH = 200

const TokenParamsSchema = Type.Object({
  token: Type.String({ minLength: 1, maxLength: TOKEN_MAX_LENGTH }),
})

const TokenDocumentParamsSchema = Type.Object({
  token: Type.String({ minLength: 1, maxLength: TOKEN_MAX_LENGTH }),
  id: Type.String(),
})

export function shareLinkResponse(row: ShareLinkRow): Static<typeof ShareLinkSchema> {
  return {
    id: row.id,
    documentId: row.documentId,
    scope: row.scope,
    role: row.role,
    expiresAt: row.expiresAt?.toISOString() ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    revokedAt: row.revokedAt?.toISOString() ?? null,
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }
}

/** What a reader is told about the document itself: its name, and when it moved. */
function sharedDocument(row: DocumentRow): Static<typeof SharedBodySchema>['document'] {
  return {
    id: row.id,
    shortId: row.shortId,
    title: row.title,
    slug: slugify(row.title),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** The address to send somebody. The token is the whole of the capability. */
export function shareLinkUrl(appUrl: string, token: string): string {
  return `${appUrl}/share/${token}`
}

/**
 * An expiry from the request.
 *
 * Ajv coerces a JSON `null` to an empty string for a `string | null` field
 * before the null branch is tried, so "never expires" arrives as `undefined`,
 * as `null`, or as `''`, and all three mean the same thing here.
 */
function readExpiry(value: string | null | undefined): Date | null {
  return typeof value === 'string' && value.length > 0 ? new Date(value) : null
}

/**
 * A share-link page belongs in no index and in no sitemap
 * (`docs/product/surfaces.md`). The header goes on the API response the page
 * is built from as well as on the page, because the API response is itself a
 * URL somebody can be handed.
 */
function noIndex(reply: FastifyReply): void {
  reply.header('x-robots-tag', 'noindex, nofollow')
  // The token is in the address, so no answer here tells another origin it.
  reply.header('referrer-policy', 'no-referrer')
}

export function shareLinkRoutes(deps: AppDependencies): FastifyPluginAsync {
  /**
   * A document reference from a share URL: its UUID or its short key
   * (ADR-035), or null.
   *
   * `resolveDocumentId` would do the same job, but it answers a reference
   * that names nothing with its own `404`, and on this surface every refusal
   * has to read identically — so the miss comes back as a value here and the
   * caller raises the one refusal this file ever raises.
   */
  const sharedDocumentId = async (reference: string): Promise<DocumentId | null> => {
    if (isUuid(reference)) return reference.toLowerCase() as DocumentId
    const resolved = await resolveDocumentReference(deps, { reference })
    return resolved.kind === 'resolved' ? resolved.document.id : null
  }

  /**
   * The published body of a document on the share surface, or a `404`.
   *
   * A document with no published revision has nothing to show here — drafts
   * never appear on a share-link page — and saying so would confirm that the
   * document exists, so it is refused exactly like everything else.
   */
  // The shape is checked against `SharedBodySchema` where it is returned, by
  // the route's own response schema, rather than annotated here: the type
  // provider's view of a `$ref` and TypeBox's `Static` of one are not the
  // same type, and the schema is the contract either way.
  const publishedBody = async (
    document: DocumentRow,
    scope: ShareScope,
    authorizer: Authorizer,
  ) => {
    const rendered = await renderDocument(deps, { documentId: document.id })
    if (rendered.kind !== 'rendered') throw notFound(SHARE_REFUSAL)
    const facts = await readPublicFacts(deps, document, deps.clock.now())
    // Whoever holds the link reads stored previews only; they cannot cause a fetch (ADR-042).
    // The documents it links to are shown only if this link reaches them (ADR-042, "Internal links").
    const filled = await fillLinksForPublic(
      linkPreviewDependencies(deps),
      rendered.content.html,
      linkEmbedRegistry(deps.config.linkEmbeds),
      internalLinks(deps, { kind: 'authorized', authorizer }),
    )
    // Then every link, the drawn previews' among them, is readdressed for this
    // link's scope, so a card names no id the holder was not given (ADR-046).
    const html = await sharedLinks(filled.html, scope)
    const replacement =
      facts?.lifecycle?.state === 'deprecated'
        ? await sharedReplacement(facts.lifecycle.supersededBy, scope)
        : undefined
    return {
      // The render-cache key is the body's identity — what it was rendered
      // from, and the render version (ADR-031) — until previews are drawn into
      // it and its links readdressed for this link's scope, which the key
      // does not cover.
      etag: drawnTag(rendered.key, rendered.content.html, html),
      body: {
        document: sharedDocument(document),
        rendered: {
          revision: rendered.revision,
          html,
          outline: [...rendered.content.outline],
          slots: [...rendered.content.slots],
          pendingLinks: filled.pending,
        },
        /* v8 ignore next -- a document that rendered has a head revision to read. */
        facts: publicFactsResponse(
          facts ?? { status: undefined, lifecycle: undefined, tags: [], lastReviewed: undefined },
          replacement,
        ),
      },
    }
  }

  /**
   * The Markdown of a shared document, as a reader may copy it
   * (`readerMarkdown`): the published source only, with no front matter,
   * presenter notes or draft. Refused as everything else here is when there is
   * nothing published, and drawn the same for whoever holds the link — a
   * directive that would list other pages stays as its text, so nothing
   * outside the link's scope can enter it.
   */
  const sharedMarkdown = async (document: DocumentRow): Promise<string> => {
    const published = await readPublished(deps, { documentId: document.id })
    if (published.kind !== 'found') throw notFound(SHARE_REFUSAL)
    return readerMarkdown({ markdown: published.markdown, title: document.title })
  }

  /** Sends Markdown with a validator, as a private answer: it is for whoever holds the token. */
  const sendMarkdown = (
    request: { readonly headers: Record<string, unknown> },
    reply: FastifyReply,
    markdown: string,
  ) => {
    const etag = `"${deps.hasher.contentHash(markdown)}"`
    reply.header('etag', etag)
    reply.header('cache-control', 'private, no-cache')
    reply.type('text/markdown; charset=utf-8')
    if (request.headers['if-none-match'] === etag) throw notModified()
    return markdown
  }

  /**
   * A shared body with its links to other documents readdressed (ADR-035,
   * ADR-046): a page inside the link's scope is read under the same token,
   * the shared page itself at the token's own address, and every other page
   * is reduced to the link's words — its id, workspace and title are none of
   * the holder's business, and a link into the application is a dead end for
   * somebody without an account. The scope is only walked when the body
   * links into the application at all.
   */
  const sharedLinks = async (html: string, scope: ShareScope): Promise<string> => {
    // Any href with a `/d/` or `/w/` in it, absolute or not, in either case:
    // the rewriter decides which of them are the application's.
    if (!/href="[^"]*\/(?:d|w)\//iu.test(html)) return html
    const root = scope.resolved.document
    const reachable = [root, ...flattenNavigation(await scope.navigation())]
    const base = `/share/${scope.token}`
    return rewriteLinks(
      html,
      surfaceLinkRewriter(
        reachable,
        (document) => (document.id === root.id ? base : `${base}/d/${documentReference(document)}`),
        [deps.config.appOrigin],
      ),
    )
  }

  /**
   * A deprecated document's replacement on this link: named and linked under
   * the same token when it is inside the link's scope, and not mentioned at
   * all when it is not — the rule its body's links follow (ADR-046).
   */
  const sharedReplacement = async (reference: string | undefined, scope: ShareScope) => {
    if (reference === undefined) return undefined
    const root = scope.resolved.document
    const base = `/share/${scope.token}`
    return surfaceReplacement(
      reference,
      [root, ...flattenNavigation(await scope.navigation())],
      (document) => (document.id === root.id ? base : `${base}/d/${documentReference(document)}`),
    )
  }

  return async (rawApp) => {
    const app = rawApp.withTypeProvider<TypeBoxTypeProvider>()

    app.post(
      '/api/documents/:id/share-links',
      {
        preHandler: app.requireVerifiedSession,
        schema: {
          params: IdParamsSchema,
          body: CreateShareLinkBodySchema,
          response: { 201: CreatedShareLinkSchema },
        },
      },
      async (request, reply) => {
        const documentId = await resolveDocumentId(deps, request.params.id)
        const session = requireAuthenticatedSession(request)
        await requireDocumentAccess(authorizerFor(deps, request), documentId, 'manage')

        const result = await createShareLink(deps, {
          documentId,
          scope: request.body.scope as ShareLinkScope,
          role: (request.body.role ?? 'viewer') as Role,
          expiresAt: readExpiry(request.body.expiresAt),
          createdBy: session.userId,
        })

        switch (result.kind) {
          case 'created':
            return reply.code(201).send({
              link: shareLinkResponse(result.link),
              token: result.token,
              url: shareLinkUrl(deps.config.appUrl, result.token),
            })
          case 'not-allowed':
            // Its own code, not a plain `forbidden`: this is a statement
            // about the organisation rather than about the person, and the
            // share dialog says so rather than offering a control that fails.
            throw new AppError(
              403,
              'share_links_disabled',
              'This organisation does not allow share links',
            )
          case 'role-unavailable':
            throw unprocessable(
              'share_link_role_unavailable',
              'Share links carry view only in this release',
              { role: result.role },
            )
          case 'expiry-in-the-past':
            throw unprocessable(
              'share_link_expiry_in_the_past',
              'A share link cannot expire in the past',
            )
        }
      },
    )

    app.get(
      '/api/documents/:id/share-links',
      {
        preHandler: app.requireSession,
        schema: { params: IdParamsSchema, response: { 200: ShareLinkListSchema } },
      },
      async (request) => {
        const documentId = await resolveDocumentId(deps, request.params.id)
        await requireDocumentAccess(authorizerFor(deps, request), documentId, 'manage')
        const links = await listShareLinks(deps, { documentId })
        return { links: links.map(shareLinkResponse) }
      },
    )

    app.delete(
      '/api/share-links/:id',
      { preHandler: app.requireVerifiedSession, schema: { params: IdParamsSchema } },
      async (request, reply) => {
        const session = requireAuthenticatedSession(request)
        const shareLinkId = request.params.id as ShareLinkId
        const link = await findShareLink(deps, shareLinkId)
        if (link === null) throw notFound('Share link not found')

        // Managing a link is managing the document it opens: whoever may
        // grant access there may close a door into it.
        await requireDocumentAccess(authorizerFor(deps, request), link.documentId, 'manage')
        await revokeShareLink(deps, { shareLinkId, revokedBy: session.userId })
        reply.status(204)
      },
    )

    app.get(
      '/api/share/:token',
      {
        config: addressRateLimit(SHARE_READ_BUCKET),
        schema: { params: TokenParamsSchema, response: { 200: SharedDocumentSchema } },
      },
      async (request, reply) => {
        noIndex(reply)
        // Resolution happens inside the authorizer, so the link behind the
        // token and the permission it confers are decided once, from one row.
        const authorizer = authorizerFor(deps, request, request.params.token)
        const resolved = await authorizer.shareLink()
        if (resolved === null) throw notFound(SHARE_REFUSAL)

        const access = await requireSharedDocument(authorizer, resolved.document.id, request.log)
        const children = await shareLinkNavigation(deps, resolved)
        const { body } = await publishedBody(
          access.document,
          {
            token: request.params.token,
            resolved,
            navigation: () => Promise.resolve(children),
          },
          authorizer,
        )
        await recordShareLinkUse(deps, {
          link: resolved.link,
          documentId: access.document.id,
          actorUserId: null,
          address: request.ip,
        })

        return {
          link: {
            scope: resolved.link.scope,
            // Narrowed by `resolveShareLink`, so nothing here has to assert it.
            role: resolved.role,
            expiresAt: resolved.link.expiresAt?.toISOString() ?? null,
          },
          ...body,
          children: [...children],
        }
      },
    )

    app.get(
      '/api/share/:token/documents/:id/rendered',
      {
        config: addressRateLimit(SHARE_READ_BUCKET),
        schema: { params: TokenDocumentParamsSchema, response: { 200: SharedBodySchema } },
      },
      async (request, reply) => {
        noIndex(reply)
        const authorizer = authorizerFor(deps, request, request.params.token)
        const resolved = await authorizer.shareLink()
        if (resolved === null) throw notFound(SHARE_REFUSAL)

        // The link's scope is what refuses a document outside its subtree,
        // and it refuses as a `404`: a reader must not learn which ids exist
        // by asking for them (ADR-011).
        const documentId = await sharedDocumentId(request.params.id)
        if (documentId === null) throw notFound(SHARE_REFUSAL)
        const access = await requireSharedDocument(authorizer, documentId, request.log)
        const { body, etag } = await publishedBody(
          access.document,
          {
            token: request.params.token,
            resolved,
            navigation: () => shareLinkNavigation(deps, resolved),
          },
          authorizer,
        )
        await recordShareLinkUse(deps, {
          link: resolved.link,
          documentId: access.document.id,
          actorUserId: null,
          address: request.ip,
        })

        reply.header('etag', etag)
        reply.header('cache-control', 'private, no-cache')
        // An exact match, which is what a client that was handed this tag
        // sends back. A weak validator (`W/"…"`) and a list of tags are not
        // honoured: the body is then re-sent, which is correct if wasteful,
        // and no client of this API produces either.
        if (request.headers['if-none-match'] === etag) throw notModified()
        return body
      },
    )

    app.get(
      '/api/share/:token/markdown',
      {
        config: addressRateLimit(SHARE_READ_BUCKET),
        schema: { params: TokenParamsSchema, hide: true },
      },
      async (request, reply) => {
        noIndex(reply)
        const authorizer = authorizerFor(deps, request, request.params.token)
        const resolved = await authorizer.shareLink()
        if (resolved === null) throw notFound(SHARE_REFUSAL)

        const access = await requireSharedDocument(authorizer, resolved.document.id, request.log)
        const markdown = await sharedMarkdown(access.document)
        // Copying a page is reading it: the same audited use of the link.
        await recordShareLinkUse(deps, {
          link: resolved.link,
          documentId: access.document.id,
          actorUserId: null,
          address: request.ip,
        })
        return sendMarkdown(request, reply, markdown)
      },
    )

    app.get(
      '/api/share/:token/documents/:id/markdown',
      {
        config: addressRateLimit(SHARE_READ_BUCKET),
        schema: { params: TokenDocumentParamsSchema, hide: true },
      },
      async (request, reply) => {
        noIndex(reply)
        const authorizer = authorizerFor(deps, request, request.params.token)
        const resolved = await authorizer.shareLink()
        if (resolved === null) throw notFound(SHARE_REFUSAL)

        const documentId = await sharedDocumentId(request.params.id)
        if (documentId === null) throw notFound(SHARE_REFUSAL)
        const access = await requireSharedDocument(authorizer, documentId, request.log)
        const markdown = await sharedMarkdown(access.document)
        await recordShareLinkUse(deps, {
          link: resolved.link,
          documentId: access.document.id,
          actorUserId: null,
          address: request.ip,
        })
        return sendMarkdown(request, reply, markdown)
      },
    )
  }
}

/** What a shared body's links may reach: the link, and the pages its scope offers. */
interface ShareScope {
  readonly token: string
  readonly resolved: ResolvedShareLink
  readonly navigation: () => Promise<readonly SharedNavigationNode[]>
}

function* flattenNavigation(
  nodes: readonly SharedNavigationNode[],
): Generator<SharedNavigationNode> {
  for (const node of nodes) {
    yield node
    yield* flattenNavigation(node.children)
  }
}
