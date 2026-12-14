import { BRAND } from '@quill/brand'
import { Type } from '@sinclair/typebox'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import {
  publicPageHref,
  publicSiteHref,
  publishedAt,
  readPublicFacts,
  readSourceRemoval,
  readPublished,
  renderDocument,
  surfaceLinkRewriter,
  surfaceReplacement,
} from '@quill/application'
import type { DocumentRow, PublicSite } from '@quill/application'
import {
  documentListQueries,
  parseDocumentListViewer,
  readerMarkdown,
  rewriteLinks,
} from '@quill/markdown'
import { PUBLIC_PRINCIPAL, tagQuery } from '@quill/domain'
import type { CollectionId, DocumentId, WorkspaceId } from '@quill/domain'
import { visibilityFilter } from '@quill/search'
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify'

import { fillChildPages } from '../child-pages/fill.ts'
import { fillDocumentLists } from '../document-lists/fill.ts'
import {
  fillLinksForPublic,
  internalLinks,
  linkPreviewDependencies,
} from '../application/fill-links.ts'
import { linkEmbedRegistry } from '../infrastructure/link-preview/embed-config.ts'
import type { AppDependencies } from '../dependencies.ts'
import { notFound } from '../errors.ts'
import { OPEN_WEB_LIMITS } from '../infrastructure/http/open-web-client.ts'
import { GITHUB_SERVICE } from '../infrastructure/link-preview/connectors/github-connector.ts'
import { linkPreviewUserAgent } from '../infrastructure/link-preview/user-agent.ts'
import { DEFAULT_RATE_LIMITS } from '../infrastructure/link-preview/rate-limits.ts'
import type { CachedPage } from '../public-site/cache.ts'
import {
  articleStructuredData,
  firstParagraph,
  renderDocumentMain,
  renderIndexMain,
  renderBotPage,
  renderNoSitePage,
  renderNotFoundMain,
  renderRemovedMain,
  renderSearchMain,
} from '../public-site/pages.ts'
import type { SearchRefusalView, SearchResultView } from '../public-site/pages.ts'
import { createTrailReader } from '../public-site/trail.ts'
import { renderRobots, renderSitemap, renderSitemapIndex } from '../public-site/sitemap.ts'
import { createReaderScript } from '../public-site/reader-script.ts'
import { cachedHeaderMenu, cachedPublicSiteLoader } from '../public-site/menu.ts'
import { createSchemeScript } from '../public-site/scheme-script.ts'
import { ASSET_MAX_AGE_SECONDS } from '../public-site/stylesheet.ts'
import { renderByline } from '../public-site/templates/byline.ts'
import { renderSupersededBanner } from '../public-site/templates/superseded-banner.ts'
import { navigationSection } from '../public-site/templates/navigation.ts'
import { renderPage } from '../public-site/templates/page.ts'
import { pageLayoutAttributes } from '../theme/page-attributes.ts'
import { addressRateLimit } from '../plugins/rate-limit.ts'
import { decodeSearchCursor } from '../infrastructure/search/cursor.ts'
import { searchesPrivateFields, unsearchable } from './search-query.ts'

/**
 * The public site (ADR-023, ADR-035; `docs/architecture/public-site.md`).
 *
 * These routes answer with HTML, not JSON, and they are deliberately not part
 * of the API: nothing here is in the OpenAPI description or the generated
 * client, because a page is not an endpoint and a crawler is not a client
 * (`docs/product/surfaces.md`).
 *
 * What makes this surface different from every other one in the server:
 *
 * - **No session is read.** Not by a `preHandler`, not by a cookie check, not
 *   anywhere. A public page is the same page for everybody who asks for it,
 *   which is what lets it be cached for everybody who asks for it, and it is
 *   the same rule the share-link surface follows for the opposite reason.
 * - **The reader is the public principal**, so a document carved out with a
 *   deny at document scope is absent from the navigation, from the sitemap and
 *   from its own address (ADR-012's amendment, use case 30).
 * - **Only published revisions exist.** `loadPublicSite` keeps documents with
 *   no head revision out of the site entirely, and the body comes from the
 *   render cache's published entry (ADR-031) — there is no path through this
 *   file that can reach a draft.
 * - **Rate limited per source address**, because the surface is anonymous and
 *   a crawler that misbehaves must not cost the instance more than it is worth
 *   (`docs/product/personas.md`).
 * - **Never `noindex` on a published document.** That header belongs to share
 *   links. The search results and the not-found page are not published
 *   documents and do carry it, so an address whose text anybody can choose
 *   never becomes an indexable page under the organisation's name.
 * - **Answered from an in-process cache** (`public-site/cache.ts`), because
 *   the cost of resolving a site is an amplification primitive in front of no
 *   account at all. The cache is invalidated by the events the server already
 *   consumes and by its own writes, and expires on a clock in any case.
 */

/** One budget for the whole anonymous HTML surface, keyed by source address. */
export const PUBLIC_SITE_BUCKET = 'public-site'

/** Searches are counted apart from page views: one is a cache read, the other an index query. */
export const PUBLIC_SEARCH_BUCKET = 'public-search'

/** How long a shared cache may hold a page before asking again (ADR-031). */
export const PAGE_SHARED_MAX_AGE_SECONDS = 60

const SiteParams = Type.Object({ siteSlug: Type.String({ minLength: 1, maxLength: 200 }) })
const PageParams = Type.Object({
  siteSlug: Type.String({ minLength: 1, maxLength: 200 }),
  '*': Type.String({ maxLength: 400 }),
})
const AssetParams = Type.Object({ file: Type.String({ maxLength: 100 }) })
const SearchQuery = Type.Object({
  q: Type.Optional(Type.String({ maxLength: 512 })),
  /** Where the previous page stopped; opaque, and one that is not ours is a first page. */
  cursor: Type.Optional(Type.String({ maxLength: 1024 })),
})
const SitemapPageParams = Type.Object({
  siteSlug: Type.String({ minLength: 1, maxLength: 200 }),
  page: Type.String({ maxLength: 10 }),
})

/**
 * What the search results and the not-found page tell a crawler.
 *
 * `follow`, because the links on them lead to pages that *should* be indexed;
 * `noindex`, because the page itself is an address whose text the person
 * following the link chose, and it would otherwise be an indexable page under
 * the organisation's name saying whatever they typed.
 */
const NOT_A_PUBLISHED_DOCUMENT = 'noindex,follow'

/** What turns a page's address into the address of its Markdown. */
export const MARKDOWN_SUFFIX = '.md'

/** The cache key for a site's home, which has no path of its own. */
const HOME_PATH = ''

/** `theme-<32 hex characters>.css`, and nothing else. */
const ASSET_FILE = /^theme-([0-9a-f]{32})\.css$/u

/** `scheme-` or `reader-` and 32 hex characters, `.js`, and nothing else. */
const SCRIPT_FILE = /^(scheme|reader)-([0-9a-f]{32})\.js$/u

export function publicSiteRoutes(deps: AppDependencies): FastifyPluginAsync {
  const budget = addressRateLimit(PUBLIC_SITE_BUCKET, deps.config.publicSiteRateLimitMax)
  const searchBudget = addressRateLimit(PUBLIC_SEARCH_BUCKET, deps.config.publicSearchRateLimitMax)
  const pageSize = deps.config.publicSitemapPageSize
  const schemeScript = createSchemeScript(deps.hasher)
  const readerScript = createReaderScript(deps.hasher)
  const scripts = { scheme: schemeScript, reader: readerScript } as const

  /** The absolute form of a path on this instance, for canonical links and the sitemap. */
  const absolute = (path: string): string => `${deps.config.appUrl}${path}`

  /**
   * Sends HTML with the validator every page carries.
   *
   * The tag is a hash of the finished page, which is the whole of its
   * identity: the revision it was rendered from, the theme that styled it and
   * the navigation around it all change the bytes, so a tag of the body alone
   * — or of the revision alone — would tell a reader nothing had changed when
   * something had (the same reasoning as ADR-031's tag on the rendered route).
   * Nothing on the page varies per response — there is no nonce on it (see
   * `templates/page.ts`) — so the page *is* its identity, and two readers
   * asking for the same page get the same bytes and the same tag.
   */
  const sendPage = (
    request: FastifyRequest,
    reply: FastifyReply,
    page: CachedPage,
    status = 200,
  ): FastifyReply => {
    reply.header('etag', page.etag)
    reply.header(
      'cache-control',
      status === 200
        ? `public, max-age=0, s-maxage=${PAGE_SHARED_MAX_AGE_SECONDS}`
        : 'public, max-age=0, no-cache',
    )
    reply.type('text/html; charset=utf-8')
    if (status === 200 && request.headers['if-none-match'] === page.etag) {
      return reply.status(304).send()
    }
    return reply.status(status).send(page.html)
  }

  /** A rendered page and the tag that identifies it. */
  const finished = (html: string): CachedPage => ({
    html,
    etag: `"${deps.hasher.contentHash(html)}"`,
  })

  /**
   * Everything the shell needs that is the same on every page of a site, bar
   * which document is open in the navigation and which address the header
   * menu marks as the one being read.
   */
  const shellOf = async (
    site: PublicSite,
    currentDocumentId: DocumentId | null,
    currentHref: string | null,
  ) => {
    const stylesheet = deps.publicStylesheets.forTheme(site.organisation.theme)
    return {
      siteName: site.organisation.name,
      homeHref: publicSiteHref(site.siteSlug),
      menu: await cachedHeaderMenu(deps, site.organisation),
      currentHref,
      audience: 'public' as const,
      searchHref: `${publicSiteHref(site.siteSlug)}/search`,
      sections: [
        navigationSection({
          name: site.collection.name,
          nodes: site.navigation,
          hrefOf: (node) => publicPageHref(site.siteSlug, node.path),
          currentDocumentId,
          open: true,
        }),
      ],
      stylesheetHref: stylesheet.href,
      themeId: stylesheet.identity,
      scriptHref: schemeScript.href,
      readerHref: readerScript.href,
      preview: null,
      htmlAttributes: pageLayoutAttributes([
        site.organisation.layout.default,
        site.organisation.theme.variants,
      ]),
    }
  }

  const notFoundPage = async (request: FastifyRequest, reply: FastifyReply, site: PublicSite) =>
    sendPage(
      request,
      reply,
      finished(
        renderPage({
          ...(await shellOf(site, null, null)),
          title: 'Not found',
          description: null,
          // No canonical: this address is not the authoritative home of
          // anything, and saying it was would invite it into an index.
          canonical: null,
          robots: NOT_A_PUBLISHED_DOCUMENT,
          outline: [],
          main: renderNotFoundMain({ siteSlug: site.siteSlug }),
          updatedAt: null,
          structuredData: null,
          query: null,
        }),
      ),
      404,
    )

  /**
   * A page removed from the repository its site is read from (ADR-061): a
   * `301` to the page the manifest's redirects name when that one is on the
   * site, and otherwise `410 Gone`, which it is (ADR-046).
   */
  const removedPage = async (
    request: FastifyRequest,
    reply: FastifyReply,
    site: PublicSite,
    document: DocumentRow,
  ) => {
    const removal = await readSourceRemoval(deps, document)
    const replacement = removal?.replacement ?? null
    const to = replacement === null ? undefined : site.pathById.get(replacement)
    if (to !== undefined && site.pages.has(to)) {
      reply.header('cache-control', `public, max-age=0, s-maxage=${PAGE_SHARED_MAX_AGE_SECONDS}`)
      return reply.redirect(publicPageHref(site.siteSlug, to), 301)
    }
    return sendPage(
      request,
      reply,
      finished(
        renderPage({
          ...(await shellOf(site, null, null)),
          title: 'Removed',
          description: null,
          canonical: null,
          robots: NOT_A_PUBLISHED_DOCUMENT,
          outline: [],
          main: renderRemovedMain({ siteSlug: site.siteSlug, title: document.title }),
          updatedAt: null,
          structuredData: null,
          query: null,
        }),
      ),
      410,
    )
  }

  /**
   * A miss that is not *within* a site: an unknown slug, a site taken down, an
   * organisation that no longer publishes, settings this release cannot read.
   *
   * It is still HTML, because everything else this surface answers with is —
   * a crawler or a reader meeting the platform's JSON error shape here would
   * be meeting the application, which is the one thing a public address must
   * never show. It carries no site name and no navigation, because there is no
   * site: the four reasons stay indistinguishable (ADR-011).
   */
  const noSitePage = (request: FastifyRequest, reply: FastifyReply) =>
    sendPage(request, reply, finished(renderNoSitePage()), 404)

  /**
   * The site at this slug, from the cache when it is fresh.
   *
   * `null` is the one answer every reason gives, and the caller turns it into
   * the page above.
   */
  const siteAt = cachedPublicSiteLoader(deps)

  /**
   * One page of a site's addresses, newest-first stamps and all.
   *
   * The order is the address, so the pages of a large site's sitemap are
   * stable between requests: a crawler working through them must not be handed
   * a different slice because two documents were published in between.
   */
  const sitemapEntries = async (site: PublicSite, page: number) => {
    const ordered = [...site.pages]
      .map(([path, document]) => ({ path, document }))
      .toSorted((left, right) => left.path.localeCompare(right.path))
    const slice = ordered.slice((page - 1) * pageSize, page * pageSize)
    const stamps = await publishedAt(
      deps,
      slice.map((entry) => entry.document),
    )
    const pages = slice.map((entry) => ({
      loc: absolute(publicPageHref(site.siteSlug, entry.path)),
      /* v8 ignore next -- every page's document was just passed to `publishedAt`. */
      lastmod: stamps.get(entry.document.id) ?? entry.document.updatedAt,
    }))
    // The site's own address belongs on the first page and nowhere else.
    return page === 1
      ? [
          {
            loc: absolute(publicSiteHref(site.siteSlug)),
            lastmod: newest(stamps.values()) ?? site.collection.createdAt,
          },
          ...pages,
        ]
      : pages
  }

  /**
   * The `.md` twin of a page: its published Markdown for reading, copying and
   * pasting into another tool (`readerMarkdown`). It answers for exactly the
   * pages the site lists, so a draft, an unpublished page and one a deny
   * carved out of the site never have one, and its miss is the site's own
   * not-found page, as the page's is. It carries `X-Robots-Tag: noindex`, so
   * it never competes with the page in a search index, and is in no sitemap.
   * The validator and the cache lifetime are the page's own.
   */
  const markdownTwin = async (
    request: FastifyRequest,
    reply: FastifyReply,
    site: PublicSite,
    document: DocumentRow,
    path: string,
  ) => {
    const key = `${path}\u0000md`
    let twin = deps.publicSiteCache.page(site.siteSlug, key)
    if (twin === null) {
      const published = await readPublished(deps, { documentId: document.id })
      /* v8 ignore next -- the site only holds documents with a head revision. */
      if (published.kind !== 'found') return notFoundPage(request, reply, site)
      twin = finished(readerMarkdown({ markdown: published.markdown, title: document.title }))
      deps.publicSiteCache.rememberPage(site.siteSlug, key, twin)
    }
    reply.header('x-robots-tag', 'noindex')
    const sent = sendPage(request, reply, twin)
    // `sendPage` types a page; the same headers carry the Markdown.
    return sent.type('text/markdown; charset=utf-8')
  }

  /** A document page, rendered from the cache (ADR-031). */
  const documentPage = async (
    request: FastifyRequest,
    reply: FastifyReply,
    site: PublicSite,
    document: DocumentRow,
    path: string,
  ) => {
    const held = deps.publicSiteCache.page(site.siteSlug, path)
    if (held !== null) return sendPage(request, reply, held)

    // The link index is not touched: an anonymous `GET` must not make the
    // server write, and the publish path maintains it on every revision.
    const rendered = await renderDocument(deps, { documentId: document.id, indexLinks: false })
    /* v8 ignore next 2 -- the site only holds documents with a head revision. */
    if (rendered.kind !== 'rendered') return notFoundPage(request, reply, site)

    const workspace = await deps.uow.repos.workspaces.findById(site.collection.workspaceId)
    /* v8 ignore next -- a collection's workspace cannot be missing: the row cascades from it. */
    if (workspace === null) return notFoundPage(request, reply, site)
    // Stored previews only: an anonymous page load never causes a fetch (ADR-042).
    const { html: drawn } = await fillLinksForPublic(
      linkPreviewDependencies(deps),
      rendered.content.html,
      linkEmbedRegistry(deps.config.linkEmbeds),
      // Documents published on this site are previewed and linked to their public pages; no others exist here.
      internalLinks(deps, { kind: 'site', site }),
    )
    // The pages under this one, as the site lists them (ADR-058): only
    // published, public pages, at the site's own addresses. Filled before the
    // page is cached, and the cache is emptied by the same events that change
    // the list.
    const filled = await fillChildPages(deps, {
      html: drawn,
      parent: document,
      workspace,
      audience: { kind: 'public' },
      /* v8 ignore next -- every document in the collection is in the path table. */
      hrefOf: (child) => publicPageHref(site.siteSlug, site.pathById.get(child.id) ?? ''),
    })
    // The document lists (ADR-058) depend on the reader's address (`?state=`,
    // `?after=`), so a page holding one is answered per request and never
    // cached. They list the site's own collection to the public and nobody
    // else, at the site's own addresses.
    const hasLists = documentListQueries(filled).length > 0
    const listed = hasLists
      ? await fillDocumentLists(deps, {
          html: filled,
          viewer: parseDocumentListViewer(new URL(request.url, 'http://site.invalid').searchParams),
          workspaceId: site.collection.workspaceId,
          collectionId: site.collection.id as CollectionId,
          filter: visibilityFilter([site.collection.workspaceId], [PUBLIC_PRINCIPAL]),
          hrefOf: (id) => {
            const listedPath = site.pathById.get(id)
            return listedPath === undefined ? undefined : publicPageHref(site.siteSlug, listedPath)
          },
        })
      : filled
    // Links to other documents (`/d/<id>`, ADR-035) go to their address on
    // this site when they are on it, and are reduced to their words when
    // they are not: a stranger is never handed the id, workspace or title of
    // a page the site does not show (ADR-046), nor a link into the app. The
    // previews drawn above are links like any other, so they are readdressed too.
    const bodyHtml = rewriteLinks(
      listed,
      surfaceLinkRewriter(
        site.pages.values(),
        /* v8 ignore next -- every page of the site is in the path table. */
        (page) => publicPageHref(site.siteSlug, site.pathById.get(page.id) ?? ''),
        [deps.config.appOrigin],
      ),
    )

    // What the page states about itself that a stranger may see (ADR-059):
    // its tags lead to this site's own search, never into the application.
    const facts = await readPublicFacts(deps, document, deps.clock.now())
    const searchHref = `${publicSiteHref(site.siteSlug)}/search`
    // A deprecated page names its replacement only when this site shows it,
    // by the rule a link in its body follows (ADR-046).
    const banner =
      facts?.lifecycle?.state === 'deprecated'
        ? renderSupersededBanner({
            supersededOn: facts.lifecycle.supersededOn,
            replacement: surfaceReplacement(
              facts.lifecycle.supersededBy,
              site.pages.values(),
              /* v8 ignore next -- every page of the site is in the path table. */
              (page) => publicPageHref(site.siteSlug, site.pathById.get(page.id) ?? ''),
            ),
          })
        : undefined
    /* v8 ignore next -- the page was just rendered from its published source, which has facts. */
    const byline =
      facts === null
        ? undefined
        : renderByline({
            facts,
            tagHref: (tag) => `${searchHref}?q=${encodeURIComponent(tagQuery(tag))}`,
          })

    const stamps = await publishedAt(deps, [document])
    /* v8 ignore next -- `publishedAt` answers for every document it is given. */
    const updatedAt = stamps.get(document.id) ?? document.updatedAt
    const canonical = absolute(publicPageHref(site.siteSlug, path))
    const description = firstParagraph(rendered.content.text)

    const page = finished(
      renderPage({
        ...(await shellOf(site, document.id, publicPageHref(site.siteSlug, path))),
        title: document.title,
        description,
        canonical,
        robots: null,
        outline: rendered.content.outline,
        main: renderDocumentMain({
          collectionName: site.collection.name,
          title: document.title,
          bodyHtml,
          rules: site.organisation.layout.default.rules,
          byline,
          banner,
          markdownHref: `${publicPageHref(site.siteSlug, path)}${MARKDOWN_SUFFIX}`,
        }),
        updatedAt,
        structuredData: articleStructuredData({
          title: document.title,
          description,
          canonical,
          updatedAt,
          organisationName: site.organisation.name,
        }),
        query: null,
      }),
    )
    if (!hasLists) deps.publicSiteCache.rememberPage(site.siteSlug, path, page)
    return sendPage(request, reply, page)
  }

  return async (rawApp) => {
    const app = rawApp.withTypeProvider<TypeBoxTypeProvider>()

    /**
     * The page the link preview bot's user agent names (ADR-042).
     *
     * Public and static, with nothing taken from any document, because the person
     * reading it is a stranger whose server was visited and who is owed an
     * explanation. At the root, as the user agent says.
     */
    app.get('/bot', { config: budget, schema: { hide: true } }, async (request, reply) => {
      const settings = await deps.settings.readOrganisation()
      const instanceName = settings.kind === 'settings' ? settings.document.name : BRAND.name
      return sendPage(
        request,
        reply,
        finished(
          renderBotPage({
            userAgent: linkPreviewUserAgent(deps.config.appUrl),
            instanceName,
            limits: OPEN_WEB_LIMITS,
            connectors: [GITHUB_SERVICE],
            perHost: {
              burst: DEFAULT_RATE_LIMITS.perHost.capacity,
              perSecond: DEFAULT_RATE_LIMITS.perHost.refillPerSecond,
            },
          }),
        ),
      )
    })

    /**
     * `robots.txt`, naming a sitemap per published site (use case 29).
     *
     * At the root rather than under `/s`, because that is the only place a
     * crawler looks for it.
     */
    app.get('/robots.txt', { config: budget, schema: { hide: true } }, async (_request, reply) => {
      // The policy decides whether there are any sites at all, so an
      // organisation that has turned publishing off offers no sitemap either —
      // the rules still stand, because they are about what must never be
      // indexed rather than about what is published today.
      const settings = await deps.settings.readOrganisation()
      const published =
        settings.kind === 'settings' && settings.document.policies.publicPublishingAllowed
      const sites = published ? await deps.uow.repos.collections.listPublicSites() : []
      reply.type('text/plain; charset=utf-8')
      reply.header('cache-control', `public, max-age=0, s-maxage=${PAGE_SHARED_MAX_AGE_SECONDS}`)
      /* v8 ignore next -- `listPublicSites` only answers with rows that have a site. */
      const slugs = sites.flatMap((site) =>
        site.publicSite === null ? [] : [site.publicSite.siteSlug],
      )
      return renderRobots({ appUrl: deps.config.appUrl, siteSlugs: slugs })
    })

    /**
     * The stylesheet, addressed by the hash of the theme that produced it, and
     * therefore immutable: a theme change is a different address, so a reader
     * downloads this once and never revalidates it.
     *
     * The organisation's current theme is generated first, so a server that
     * has just restarted still serves the address its own pages are about to
     * link to; then the answer is a plain lookup by hash, which is what keeps
     * every sheet this process has ever generated servable — a reader holding
     * a page from before a theme change still gets the stylesheet that page
     * was written against.
     */
    app.get(
      '/s/_assets/:file',
      { config: budget, schema: { params: AssetParams, hide: true } },
      async (request, reply) => {
        // The colour-scheme script (`public-site/scheme-script.ts`) and the
        // reader (`public-site/reader-script.ts`): one file each
        // per release, addressed by its own hash like the stylesheet.
        const script = SCRIPT_FILE.exec(request.params.file)
        if (script !== null) {
          const served = script[1] === 'reader' ? scripts.reader : scripts.scheme
          if (script[2] !== served.hash) throw notFound('No such asset')
          reply.type('text/javascript; charset=utf-8')
          reply.header('cache-control', `public, max-age=${ASSET_MAX_AGE_SECONDS}, immutable`)
          reply.header('etag', `"${served.hash}"`)
          if (request.headers['if-none-match'] === `"${served.hash}"`) {
            return reply.status(304).send()
          }
          return served.source
        }

        const hash = ASSET_FILE.exec(request.params.file)?.[1]
        if (hash === undefined) throw notFound('No such asset')
        const settings = await deps.settings.readOrganisation()
        if (settings.kind === 'settings') deps.publicStylesheets.forTheme(settings.document.theme)
        const sheet = deps.publicStylesheets.byHash(hash)
        if (sheet === null) throw notFound('No such asset')

        reply.type('text/css; charset=utf-8')
        reply.header('cache-control', `public, max-age=${ASSET_MAX_AGE_SECONDS}, immutable`)
        reply.header('etag', `"${sheet.hash}"`)
        if (request.headers['if-none-match'] === `"${sheet.hash}"`) return reply.status(304).send()
        return sheet.css
      },
    )

    /** The site's home: its home document, or an index of what is on it. */
    app.get(
      '/s/:siteSlug',
      { config: budget, schema: { params: SiteParams, hide: true } },
      async (request, reply) => {
        const site = await siteAt(request.params.siteSlug)
        if (site === null) return noSitePage(request, reply)
        const home = site.home
        if (home !== null) {
          const path = site.pathById.get(home.id)
          /* v8 ignore next -- a home document on the site is always in the path table. */
          if (path === undefined) return notFoundPage(request, reply, site)
          return documentPage(request, reply, site, home, path)
        }

        const held = deps.publicSiteCache.page(site.siteSlug, HOME_PATH)
        if (held !== null) return sendPage(request, reply, held)
        const page = finished(
          renderPage({
            ...(await shellOf(site, null, publicSiteHref(site.siteSlug))),
            title: site.collection.name,
            description: null,
            canonical: absolute(publicSiteHref(site.siteSlug)),
            robots: null,
            outline: [],
            main: renderIndexMain({
              siteSlug: site.siteSlug,
              title: site.collection.name,
              navigation: site.navigation,
            }),
            updatedAt: null,
            structuredData: null,
            query: null,
          }),
        )
        deps.publicSiteCache.rememberPage(site.siteSlug, HOME_PATH, page)
        return sendPage(request, reply, page)
      },
    )

    /**
     * Search within the site, server-rendered (use case 28).
     *
     * The engine applies the permission filter inside its own query, with the
     * public principal and the site's workspace, so nothing a reader may not
     * see can come back. The site's own page table is then what confines the
     * results to this collection: it is already the authority on what is on
     * the site, and re-deriving the same answer as a query filter would be a
     * second place for "what is published here" to be decided.
     */
    app.get(
      '/s/:siteSlug/search',
      {
        config: searchBudget,
        schema: { params: SiteParams, querystring: SearchQuery, hide: true },
      },
      async (request, reply) => {
        const site = await siteAt(request.params.siteSlug)
        if (site === null) return noSitePage(request, reply)
        const query = request.query.q?.trim() ?? ''
        // A cursor this engine did not issue starts again from the top, rather
        // than being an error page for somebody who edited an address — and is
        // settled here, before the cache, so garbage cannot make keys.
        const cursor =
          request.query.cursor !== undefined && decodeSearchCursor(request.query.cursor) !== null
            ? request.query.cursor
            : undefined

        const held = deps.publicSiteCache.search(site.siteSlug, query, cursor)
        if (held !== null) return sendPage(request, reply, held)

        const found = query === '' ? EMPTY_SEARCH : await searchSite(deps, site, query, cursor)
        const page = finished(
          renderPage({
            ...(await shellOf(site, null, `${publicSiteHref(site.siteSlug)}/search`)),
            // The query is *not* in the title. A search page is an address
            // anybody can choose the text of, and a title built from it
            // unfurls in a chat client as the organisation's own page saying
            // whatever the linker wrote. It is in the page, where the person
            // who typed it is looking, and nowhere a crawler quotes.
            title: 'Search',
            description: null,
            canonical: null,
            robots: NOT_A_PUBLISHED_DOCUMENT,
            outline: [],
            main: renderSearchMain({ siteSlug: site.siteSlug, query, ...found }),
            updatedAt: null,
            structuredData: null,
            query,
          }),
        )
        // Only an answer that cost an engine query is worth keeping: an empty
        // box and a refused query are rendered without one, and remembering
        // them would spend the bound on questions nobody asked.
        if (query !== '' && found.refusal === null) {
          deps.publicSiteCache.rememberSearch(site.siteSlug, query, cursor, page)
        }
        return sendPage(request, reply, page)
      },
    )

    /**
     * The sitemap: every current address, and nothing else (use case 29).
     *
     * Never a redirect, never a draft, never a document this reader may not
     * see — it is generated from the same page table the navigation and the
     * pages themselves come from.
     */
    app.get(
      '/s/:siteSlug/sitemap.xml',
      { config: budget, schema: { params: SiteParams, hide: true } },
      async (request, reply) => {
        const site = await siteAt(request.params.siteSlug)
        if (site === null) return noSitePage(request, reply)
        sitemapHeaders(reply)

        // A site larger than one sitemap answers with an index of them, which
        // is what the protocol asks for and what stops one unauthenticated
        // request walking an unbounded number of documents.
        const pageCount = Math.ceil(site.pages.size / pageSize)
        if (pageCount > 1) {
          return renderSitemapIndex(
            Array.from({ length: pageCount }, (_unused, index) =>
              absolute(`${publicSiteHref(site.siteSlug)}/sitemap/${index + 1}`),
            ),
          )
        }
        return renderSitemap(await sitemapEntries(site, 1))
      },
    )

    /** One page of a large site's sitemap, named by the index above. */
    app.get(
      '/s/:siteSlug/sitemap/:page',
      { config: budget, schema: { params: SitemapPageParams, hide: true } },
      async (request, reply) => {
        const site = await siteAt(request.params.siteSlug)
        if (site === null) return noSitePage(request, reply)
        const page = Number(request.params.page)
        if (!Number.isInteger(page) || page < 1) throw notFound('No such sitemap')
        sitemapHeaders(reply)
        return renderSitemap(await sitemapEntries(site, page))
      },
    )

    /** A document page, an old address, or the site's own not-found page. */
    app.get(
      '/s/:siteSlug/*',
      { config: budget, schema: { params: PageParams, hide: true } },
      async (request, reply) => {
        const site = await siteAt(request.params.siteSlug)
        if (site === null) return noSitePage(request, reply)
        const path = request.params['*'].replace(/\/+$/u, '')
        const document = site.pages.get(path)
        if (document !== undefined) return documentPage(request, reply, site, document, path)
        if (path.endsWith(MARKDOWN_SUFFIX)) {
          const twinPath = path.slice(0, -MARKDOWN_SUFFIX.length)
          const twin = site.pages.get(twinPath)
          if (twin !== undefined) return markdownTwin(request, reply, site, twin, twinPath)
        }
        const removed = site.removed.get(path)
        if (removed !== undefined) return removedPage(request, reply, site, removed)

        const moved = await deps.uow.repos.publicRedirects.find(site.siteSlug, path)
        const to = moved === null ? undefined : site.pathById.get(moved.documentId)
        // A redirect only leads somewhere if the document it names is still on
        // the site: one that has been unpublished or carved out must answer as
        // missing, not as a hop to a page that would then refuse.
        if (to !== undefined && site.pages.has(to)) {
          // Revalidated like a page, not kept for ever. The redirect table is
          // mutable by design — a page renamed back reclaims its address — so
          // a `301` a browser cached permanently would keep sending a reader
          // off a live page with nothing the server could do about it.
          reply.header(
            'cache-control',
            `public, max-age=0, s-maxage=${PAGE_SHARED_MAX_AGE_SECONDS}`,
          )
          return reply.redirect(publicPageHref(site.siteSlug, to), 301)
        }
        return notFoundPage(request, reply, site)
      },
    )
  }
}

/** The headers a sitemap carries, wherever it is served from. */
function sitemapHeaders(reply: FastifyReply): void {
  reply.type('application/xml; charset=utf-8')
  reply.header('cache-control', `public, max-age=0, s-maxage=${PAGE_SHARED_MAX_AGE_SECONDS}`)
}

/** The newest of a set of publish stamps, or null when there are none. */
function newest(stamps: Iterable<Date>): Date | null {
  let latest: Date | null = null
  for (const stamp of stamps) {
    if (latest === null || stamp > latest) latest = stamp
  }
  return latest
}

/** What a search page is made of, apart from the query that was typed. */
interface SiteSearch {
  readonly results: readonly SearchResultView[]
  readonly refusal: SearchRefusalView | null
  readonly more: string | null
}

const EMPTY_SEARCH: SiteSearch = { results: [], refusal: null, more: null }

/** One trail reader per loaded site: the cached site is the same object until it is invalidated. */
const trailReaders = new WeakMap<PublicSite, (documentId: DocumentId) => readonly string[]>()

function trailReaderFor(site: PublicSite): (documentId: DocumentId) => readonly string[] {
  const held = trailReaders.get(site)
  if (held !== undefined) return held
  const reader = createTrailReader(site.pages.values())
  trailReaders.set(site, reader)
  return reader
}

/**
 * One page of the site's own matches, in rank order, each with the address it
 * is published at, where it sits, and when it was published — or the reason
 * the query was not run, which a person typing into a box is owed in words.
 */
async function searchSite(
  deps: AppDependencies,
  site: PublicSite,
  query: string,
  cursor: string | undefined,
): Promise<SiteSearch> {
  const workspaceId = site.collection.workspaceId as WorkspaceId
  // The same rule `/api/search` refuses with: a query naming only exclusions
  // is an enumeration of the whole site rather than a search (ADR-010). Here
  // it is answered as a sentence on the page, not as an error status.
  if (searchesPrivateFields(query)) {
    return { ...EMPTY_SEARCH, refusal: { kind: 'people-not-offered' } }
  }
  const refusal = unsearchable(query)
  if (refusal !== null) {
    return {
      ...EMPTY_SEARCH,
      refusal:
        refusal.kind === 'unparsed'
          ? { kind: 'unparsed', message: refusal.error.message }
          : refusal,
    }
  }

  const results = await deps.search.search({
    queryText: query,
    filter: visibilityFilter([workspaceId], [PUBLIC_PRINCIPAL]),
    currentWorkspaceId: workspaceId,
    scope: { collectionId: site.collection.id as CollectionId },
    limit: PUBLIC_SEARCH_LIMIT,
    ...(cursor === undefined ? {} : { cursor }),
  })
  /* v8 ignore next -- `unsearchable` parsed this very text a moment ago. */
  if (!results.ok) return EMPTY_SEARCH

  const onSite = results.value.current.flatMap((hit) => {
    const path = site.pathById.get(hit.documentId)
    const document = path === undefined ? undefined : site.pages.get(path)
    return path === undefined || document === undefined ? [] : [{ hit, path, document }]
  })
  // One query for the whole page, never one per result (AGENTS.md rule 13).
  const stamps = await publishedAt(
    deps,
    onSite.map((match) => match.document),
  )
  const trailOf = trailReaderFor(site)

  return {
    results: onSite.map(({ hit, path, document }) => ({
      title: hit.title,
      path,
      snippet: hit.snippet,
      trail: trailOf(document.id),
      /* v8 ignore next -- `publishedAt` answers for every document it is given. */
      publishedAt: stamps.get(document.id) ?? document.updatedAt,
    })),
    refusal: null,
    more:
      results.value.nextCursor === undefined
        ? null
        : `${publicSiteHref(site.siteSlug)}/search?${new URLSearchParams({ q: query, cursor: results.value.nextCursor })}`,
  }
}

/**
 * How many matches a public search asks the engine for.
 *
 * The engine is scoped to the site's collection, so this is a page of the
 * site's own best matches. The site's page table still has the last word on
 * what is shown, so a document carved out of the site between the index and
 * this request is dropped rather than linked to.
 */
export const PUBLIC_SEARCH_LIMIT = 20
