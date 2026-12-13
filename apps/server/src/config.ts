import { BRAND } from '@quill/brand'

import { loadOidcProviders } from './auth/oidc/provider-config.ts'
import { loadDrawioConfig } from './extensions/drawio/drawio-config.ts'
import type { DrawioConfig } from './extensions/drawio/drawio-config.ts'
import { loadLinkEmbedsConfig } from './infrastructure/link-preview/embed-config.ts'
import type { LinkEmbedsConfig } from './infrastructure/link-preview/embed-config.ts'
import type { OidcProviderConfig } from './auth/oidc/provider-config.ts'

/**
 * Server configuration, read once from the environment.
 *
 * Every variable is documented in `.env.example`. Secrets never have
 * defaults, except in the `dev` mailer driver, which never sends mail.
 */
export interface ServerConfig {
  readonly host: string
  readonly port: number
  readonly logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace'
  /** Base URL used to build absolute links (magic links, share links). */
  readonly appUrl: string
  /**
   * The scheme-host-port of `appUrl`, precomputed: what an `Origin` header
   * has to match on a state-changing request (ADR-011 CSRF).
   */
  readonly appOrigin: string
  /** True when `appUrl` is `https:`, which is what HSTS and `__Host-` cookies turn on. */
  readonly https: boolean
  /** Serves the Swagger UI; development only, so a deployment never publishes its route map. */
  readonly serveApiDocs: boolean
  /**
   * `WEB_ROOT`: the web app's build output (`apps/web/dist`), which the server
   * then serves itself (`plugins/web-app.ts`), as the container image does.
   * Null in development, where Vite serves the app and proxies to this server.
   */
  readonly webRoot: string | null
  readonly databaseUrl: string
  /**
   * What Fastify is told to trust in `X-Forwarded-For` (ADR-011 assumes TLS
   * and a proxy at the edge). `false` unless `TRUST_PROXY` says otherwise,
   * because believing the header from an untrusted peer hands every client a
   * free source address and with it an unlimited rate-limit budget.
   */
  readonly trustProxy: TrustProxyConfig
  readonly session: SessionConfig
  readonly rateLimit: RateLimitConfig
  /**
   * Search's own budget, per session, counted in the same window
   * `rateLimit.windowMs` sets (ADR-010: "public search is scoped to public
   * content and rate limited"). It is separate because the authentication
   * budget is deliberately tiny — ten attempts a minute is generous for
   * signing in and useless for a search box somebody types into.
   */
  readonly searchRateLimitMax: number
  /**
   * The budget, per session, for the signed-in reads that walk a tree on
   * every request: the navigation tree and child pages lists. Counted in the
   * same window `rateLimit.windowMs` sets, and far larger than search's,
   * because opening one page asks for several of them at once.
   */
  readonly browseRateLimitMax: number
  /**
   * The public site's own budget, per source address, counted in the same
   * window `rateLimit.windowMs` sets (ADR-023: "public search is scoped to
   * public content and rate limited"; `docs/product/personas.md`: a crawler
   * must not cost the instance more than it is worth).
   *
   * Separate, and far larger, because one page view is several requests and a
   * whole office — or a whole crawler fleet — arrives from one address.
   */
  readonly publicSiteRateLimitMax: number
  /**
   * What a public search may cost, per source address, in the same window.
   *
   * Its own bucket and far smaller than the page budget: a page is read from a
   * cache, and a search is a query against the index — the one request on this
   * surface a stranger can choose the cost of. Thirty a minute is a person
   * refining a question many times over; it is not a scraper's pace.
   */
  readonly publicSearchRateLimitMax: number
  /**
   * How many addresses one sitemap lists before a site answers with an index
   * of sitemaps instead (ADR-023).
   *
   * Far below the protocol's fifty thousand, because the number that matters
   * is not the limit but the work: one unauthenticated request should never
   * walk an unbounded number of documents.
   */
  readonly publicSitemapPageSize: number
  readonly breachedPasswords: BreachedPasswordConfig
  readonly mailer: MailerConfig
  readonly contentStore: ContentStoreConfig
  readonly shareLinks: ShareLinkConfig
  readonly masterKey: MasterKeyConfig
  /**
   * The configured OpenID Connect providers (ADR-011), empty on an instance
   * that has none. Validated here, at boot, so a misconfigured provider is a
   * server that refuses to start rather than a button that fails when
   * somebody presses it.
   */
  readonly oidcProviders: readonly OidcProviderConfig[]
  /**
   * The budget for the two OIDC browser endpoints, which is its own because
   * what they cost and who shares a key are both different (ADR-011).
   *
   * The auth endpoints' backing-off window is right for a password guess: a
   * wrong answer is cheap to repeat and the budget is per account as well as
   * per address. A sign-in redirect is neither. It is keyed only by source
   * address, and a whole office behind one NAT — or a school, or a customer
   * on carrier-grade NAT — is one key, so ten a minute between all of them
   * would lock the building out of single sign-on on a Monday morning. It
   * also cannot be brute-forced usefully: `start` mints a fresh secret and
   * `callback` needs the state cookie this browser was given, so a flood buys
   * an attacker nothing but their own traffic.
   *
   * So the budget is large and **flat** — `windowMs` and `maxWindowMs` are
   * equal, which makes the doubling in `auth/rate-limit.ts` a no-op — and it
   * exists to bound the outbound traffic a stranger can make this server
   * produce, not to slow a guess down.
   */
  readonly oidcRateLimit: RateLimitConfig
  readonly blobStore: BlobStoreConfig
  readonly attachments: AttachmentConfig
  /** Where the draw.io editor is served from, if anywhere (ADR-043; `extensions/drawio`). */
  readonly drawio: DrawioConfig
  /** Which live-embed providers the operator switched off (ADR-042; `LINK_EMBEDS_DISABLED`). */
  readonly linkEmbeds: LinkEmbedsConfig
  /** How the sync job reaches external Git sources (ADR-061). */
  readonly sources: SourcesConfig
  /**
   * Lets the OIDC identity-provider registry reach a provider that is really
   * listening on loopback — the in-process fake `e2e/sso.spec.ts` and manual
   * local testing run — despite the SSRF-safe outbound client's blanket
   * refusal of loopback and private addresses
   * (`infrastructure/http/outbound-client.ts`), which stays exactly as strict
   * for every provider that is not this one.
   *
   * `OIDC_DEV_LOOPBACK=true`, refused outright once `appUrl` names anything
   * but loopback (`isRealDeployment`) — the same "convenience that
   * hard-refuses outside development" shape as `DEVELOPMENT_MASTER_KEY` and
   * `MAIL_DRIVER=dev` above. Default `false`.
   */
  readonly oidcDevLoopback: boolean
}

/**
 * Whether this organisation allows share links at all (plan section 14).
 *
 * TODO(M3): this belongs to the organisation's settings, where an
 * administrator can change it — along with the maximum role a link may carry
 * — without a restart. The settings store has landed, and
 * `policies.shareLinksAllowed` in `.quill/organisation.yaml` is where this
 * moves to; until the share-link path reads it, the environment variable
 * stays, so that the policy is enforced from the first release rather than
 * being retrofitted onto links people already hold.
 */
export interface ShareLinkConfig {
  readonly enabled: boolean
}

/**
 * Where the instance master key comes from (ADR-034).
 *
 * It wraps the data key of every secret an administrator enters in the
 * product, and it is the one thing a restore cannot rebuild from the content
 * store: without it every document and setting survives and only the entered
 * secrets have to be entered again. So a production instance refuses to boot
 * without one being stated, rather than quietly inventing a key that the next
 * deployment would not have.
 *
 * `environment` is the self-host default; `file` reads the keys from a
 * mounted volume. Both list the current key first and any retired keys after
 * it, which is what makes a rotation possible without downtime. Cloud key
 * services are a third driver when they arrive; the port they implement,
 * `KeyProvider`, already assumes the key never leaves the service.
 */
export type MasterKeyConfig =
  | { readonly driver: 'environment'; readonly keys: readonly string[] }
  | { readonly driver: 'file'; readonly path: string }

/**
 * Where published content lives (ADR-014). `filesystem` is the default
 * self-host backend: one bare repository per workspace under
 * `CONTENT_STORE_PATH`, readable by the `git` CLI. `memory` keeps the same
 * layout in process and is for tests and throwaway instances.
 */
export type ContentStoreConfig =
  | { readonly driver: 'filesystem'; readonly path: string }
  | { readonly driver: 'memory' }

/**
 * Where attachments live (ADR-034: the blob store is a system of record).
 *
 * `filesystem` is the self-host default: content-addressed files under
 * `BLOB_STORE_PATH`, which a backup can copy wholesale. `s3` is any
 * S3-compatible service, which for local development is the RustFS in
 * `docker-compose.yml`.
 *
 * There is no in-process driver, deliberately. The content store has one
 * because a Git object model in memory is a hundredth of the cost of the same
 * model on disk (ADR-014); a blob is a file, and a file in a temporary
 * directory costs so little that a second implementation would buy nothing and
 * would let an integration test agree with an adapter nobody deploys.
 */
export type BlobStoreConfig =
  | { readonly driver: 'filesystem'; readonly path: string }
  | {
      readonly driver: 's3'
      readonly bucket: string
      readonly region: string
      /** Set for MinIO and every other non-AWS service; omitted, the AWS endpoint for the region. */
      readonly endpoint: string | undefined
      readonly accessKeyId: string
      readonly secretAccessKey: string
      /**
       * `bucket.host` (virtual-hosted) or `host/bucket` (path). MinIO and most
       * self-hosted gateways only do the latter, so an explicit endpoint
       * defaults to path style and AWS defaults to virtual-hosted.
       */
      readonly forcePathStyle: boolean
      /** A prefix inside the bucket, so one bucket can hold more than one instance. */
      readonly prefix: string
    }

export interface AttachmentConfig {
  /**
   * The largest file the platform accepts, counted as the bytes arrive
   * (ADR-011: uploads have size limits). It bounds both the multipart parser
   * and the use case, so neither can be the only thing enforcing it.
   */
  readonly maxBytes: number
  /**
   * Uploads per person per minute (ADR-011 abuse resistance).
   *
   * Flat, not backing off, which is what `maxWindowMs === windowMs` expresses:
   * the auth endpoints double a failing key's window because a wrong password
   * is evidence of an attack, and a budget that keeps halving is the point
   * there. Uploading a picture is ordinary work. A writer adding screenshots
   * to a runbook should meet a ceiling and then carry on a minute later, not a
   * penalty that grows while they work.
   */
  readonly rateLimit: RateLimitConfig
}

/**
 * `false` (trust nothing), a hop count from the socket inwards, or the exact
 * proxy addresses and CIDR ranges to believe — Fastify's own `trustProxy`
 * vocabulary, narrowed to the forms an operator can state in one variable.
 */
export type TrustProxyConfig = false | number | readonly string[]

export interface SessionConfig {
  readonly cookieName: string
  /**
   * The short-lived cookie that binds a magic link to the browser that asked
   * for it (ADR-011). Derived from the session cookie's name, so an instance
   * that carries the `__Host-` prefix on one carries it on both.
   */
  readonly linkCookieName: string
  /**
   * The cookie one OIDC round trip is bound to: state, nonce, and the PKCE
   * verifier (ADR-011). Named from the session cookie in the same way, so an
   * instance that carries the `__Host-` prefix on one carries it on all three.
   */
  readonly oidcCookieName: string
  /**
   * Absolute lifetime: a session dies this long after it was issued however
   * busy it has been (ADR-011: 30 days).
   */
  readonly ttlMs: number
  /**
   * Idle lifetime: a session dies this long after its last request
   * (ADR-011: 7 days). Enforced server-side against `last_seen_at`, never
   * by the cookie's own expiry, which a client controls.
   */
  readonly idleTtlMs: number
  /** Sent only over HTTPS; derived from the scheme of `appUrl` (ADR-011). */
  readonly secureCookie: boolean
}

/**
 * Abuse resistance on the authentication endpoints (ADR-011): a short window
 * that *grows* for a key that keeps failing, rather than a hard lockout an
 * attacker could aim at a victim's account.
 */
export interface RateLimitConfig {
  /** Requests allowed per window, per key. */
  readonly max: number
  /** The first window. Each consecutive exhausted window doubles it. */
  readonly windowMs: number
  /** The window stops doubling here, so a key always recovers. */
  readonly maxWindowMs: number
}

export interface BreachedPasswordConfig {
  /** Off only for an air-gapped instance; the check fails open either way. */
  readonly enabled: boolean
  /** The k-anonymity range endpoint, and the only host the checker may reach. */
  readonly rangeApiUrl: string
}

export type MailerConfig =
  | { readonly driver: 'dev' }
  | {
      readonly driver: 'smtp'
      readonly host: string
      readonly port: number
      readonly secure: boolean
      readonly from: string
      readonly user?: string
      /**
       * The secret name the SMTP password is stored under (ADR-034),
       * resolved at the moment of use — an outbox send, in
       * `auth/smtp-mailer.ts`. `SMTP_PASS` is the fallback for one release,
       * read fresh from the environment at that same moment
       * (`infrastructure/secrets/resolve-secret.ts`) rather than snapshotted
       * here — this field never holds the password's value.
       */
      readonly passwordSecretName: string
    }

/** Always this: one name, not an administrator's choice, like every OIDC client secret. */
export const SMTP_PASSWORD_SECRET_NAME = 'smtp/password'

/** Where a configuration warning goes. Injected so a test can capture it. */
export interface ConfigWarn {
  (message: string): void
}

/**
 * External Git sources (ADR-061): where their clones are kept, which private
 * hosts the operator vouches for, and the egress proxy, if any, that enforces
 * the outbound policy on every connection `git` makes.
 */
export interface SourcesConfig {
  /** `SOURCE_CACHE_PATH`: one disposable clone per sourced workspace beneath it. */
  readonly cachePath: string
  /**
   * `SOURCE_PRIVATE_HOSTS`: exact host names a source may be fetched from
   * although they resolve to private addresses — a self-hosted Git server.
   */
  readonly privateHostsAllowed: readonly string[]
  /** `SOURCE_EGRESS_PROXY`: an http(s) proxy every fetch goes through. */
  readonly egressProxy?: string
  /**
   * `SOURCE_RECONCILE_INTERVAL_MS`: how often every source is asked to sync,
   * the safety net for missed webhooks (ADR-061). A day by default.
   */
  readonly reconcileIntervalMs: number
}

const LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])

const DEFAULT_CONTENT_STORE_PATH = './data/content'
const DEFAULT_BLOB_STORE_PATH = './data/blobs'
const DEFAULT_SOURCE_CACHE_PATH = './data/sources'
const DEFAULT_SOURCE_RECONCILE_INTERVAL_MS = 24 * 60 * 60 * 1000
/** 25 MiB: enough for a page of screenshots, far short of anything a document needs. */
const DEFAULT_ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024

/**
 * The ceiling on the cap an operator may set.
 *
 * The S3 adapter holds an upload in memory while it computes the hash that
 * becomes the key (`infrastructure/blob/s3-blob-store.ts` explains why it
 * cannot do otherwise), so this number is also the most memory one request can
 * take there. 256 MiB is far above any document's needs and far below anything
 * that would put a server at risk; raising it is a decision about that
 * coupling, which is why the limit exists rather than being left open.
 */
const MAX_ATTACHMENT_MAX_BYTES = 256 * 1024 * 1024

/** Uploads a person may make in a minute. */
const DEFAULT_ATTACHMENT_RATE_LIMIT_MAX = 60
const ATTACHMENT_RATE_LIMIT_WINDOW_MS = 60_000

function loadContentStoreConfig(env: NodeJS.ProcessEnv): ContentStoreConfig {
  const driver = env['CONTENT_STORE'] ?? 'filesystem'
  if (driver === 'memory') return { driver: 'memory' }
  if (driver !== 'filesystem') {
    throw new Error(`CONTENT_STORE must be "filesystem" or "memory", received "${driver}"`)
  }
  const path = env['CONTENT_STORE_PATH'] ?? DEFAULT_CONTENT_STORE_PATH
  if (path.length === 0) {
    throw new Error('CONTENT_STORE_PATH must not be empty when CONTENT_STORE=filesystem')
  }
  return { driver: 'filesystem', path }
}

function loadSourcesConfig(env: NodeJS.ProcessEnv): SourcesConfig {
  const cachePath = env['SOURCE_CACHE_PATH'] ?? DEFAULT_SOURCE_CACHE_PATH
  if (cachePath.length === 0) throw new Error('SOURCE_CACHE_PATH must not be empty')
  const privateHostsAllowed = (env['SOURCE_PRIVATE_HOSTS'] ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter((host) => host.length > 0)
  const reconcileIntervalMs = parseDuration(
    env['SOURCE_RECONCILE_INTERVAL_MS'],
    'SOURCE_RECONCILE_INTERVAL_MS',
    DEFAULT_SOURCE_RECONCILE_INTERVAL_MS,
  )
  const egressProxy = env['SOURCE_EGRESS_PROXY'] ?? ''
  if (egressProxy === '') return { cachePath, privateHostsAllowed, reconcileIntervalMs }
  const protocol = URL.canParse(egressProxy) ? new URL(egressProxy).protocol : ''
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error(
      `SOURCE_EGRESS_PROXY must be an http or https address, received "${egressProxy}"`,
    )
  }
  return { cachePath, privateHostsAllowed, egressProxy, reconcileIntervalMs }
}

/**
 * `BLOB_STORE`, and the variables each driver needs.
 *
 * The S3 credentials are required rather than defaulted: a blob store that
 * silently pointed at an anonymous bucket would lose every attachment written
 * to it, and finding that out at the first upload is better than finding it
 * out at the first restore.
 */
function loadBlobStoreConfig(env: NodeJS.ProcessEnv): BlobStoreConfig {
  const driver = env['BLOB_STORE'] ?? 'filesystem'
  if (driver === 's3') return loadS3Config(env)
  if (driver !== 'filesystem') {
    throw new Error(`BLOB_STORE must be "filesystem" or "s3", received "${driver}"`)
  }
  const path = env['BLOB_STORE_PATH'] ?? DEFAULT_BLOB_STORE_PATH
  if (path.length === 0) {
    throw new Error('BLOB_STORE_PATH must not be empty when BLOB_STORE=filesystem')
  }
  return { driver: 'filesystem', path }
}

function required(env: NodeJS.ProcessEnv, variable: string): string {
  const value = env[variable]
  if (value === undefined || value.length === 0) {
    throw new Error(`${variable} is required when BLOB_STORE=s3`)
  }
  return value
}

function loadS3Config(env: NodeJS.ProcessEnv): BlobStoreConfig {
  const endpoint = env['S3_ENDPOINT']
  const hasEndpoint = endpoint !== undefined && endpoint.length > 0
  if (hasEndpoint && !isHttpUrl(endpoint)) {
    // `new URL` alone would accept `localhost:9000`, reading `localhost:` as
    // the scheme — which is exactly the typo an operator makes here, and which
    // would otherwise fail at the first upload rather than at boot.
    throw new Error(
      `S3_ENDPOINT must be an absolute http(s) URL, received "${endpoint}". ` +
        'For the RustFS in docker-compose.yml that is http://localhost:9000.',
    )
  }
  const pathStyle = env['S3_FORCE_PATH_STYLE']
  return {
    driver: 's3',
    bucket: required(env, 'S3_BUCKET'),
    // AWS requires a region in the signature; MinIO ignores it but still
    // wants one, so this has a default that is correct for both.
    region: env['S3_REGION'] ?? 'us-east-1',
    endpoint: hasEndpoint ? endpoint : undefined,
    accessKeyId: required(env, 'S3_ACCESS_KEY_ID'),
    secretAccessKey: required(env, 'S3_SECRET_ACCESS_KEY'),
    forcePathStyle: pathStyle === undefined ? hasEndpoint : pathStyle !== 'false',
    prefix: normalisePrefix(env['S3_PREFIX'] ?? ''),
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

/** A prefix is a key prefix, not a path: no leading slash, one trailing slash when it is set at all. */
function normalisePrefix(raw: string): string {
  const trimmed = raw.replaceAll(/^\/+|\/+$/gu, '')
  return trimmed === '' ? '' : `${trimmed}/`
}

function loadAttachmentConfig(env: NodeJS.ProcessEnv): AttachmentConfig {
  const maxBytes = parseCount(
    env['ATTACHMENT_MAX_BYTES'],
    'ATTACHMENT_MAX_BYTES',
    DEFAULT_ATTACHMENT_MAX_BYTES,
  )
  if (maxBytes > MAX_ATTACHMENT_MAX_BYTES) {
    throw new Error(
      `ATTACHMENT_MAX_BYTES must be at most ${MAX_ATTACHMENT_MAX_BYTES} (256 MiB), received ` +
        `${maxBytes}. The S3 backend holds one upload in memory while it computes the hash ` +
        'that becomes its key, so this is also the memory one request can take.',
    )
  }
  const max = parseCount(
    env['ATTACHMENT_RATE_LIMIT_MAX'],
    'ATTACHMENT_RATE_LIMIT_MAX',
    DEFAULT_ATTACHMENT_RATE_LIMIT_MAX,
  )
  return {
    maxBytes,
    // The same window for the cap as for the maximum is what makes it flat:
    // `createRateLimiter` only lengthens a window when there is a longer one
    // to reach for.
    rateLimit: {
      max,
      windowMs: ATTACHMENT_RATE_LIMIT_WINDOW_MS,
      maxWindowMs: ATTACHMENT_RATE_LIMIT_WINDOW_MS,
    },
  }
}

const DEFAULT_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
const DEFAULT_SESSION_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** Local development default; every deployment sets DATABASE_URL explicitly. */
const DEFAULT_DATABASE_URL = `postgres://${BRAND.slug}:${BRAND.slug}@localhost:5432/${BRAND.slug}`

const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  max: 10,
  windowMs: 60_000,
  maxWindowMs: 60 * 60_000,
}

/** Enough for a search box that answers as somebody types, and far short of a scraper. */
const DEFAULT_SEARCH_RATE_LIMIT_MAX = 60
const DEFAULT_BROWSE_RATE_LIMIT_MAX = 600
/** Enough for a crawler working through a site at a civil pace, per address, per minute. */
const DEFAULT_PUBLIC_SITE_RATE_LIMIT_MAX = 600

/** A person refining a question, and far short of a scraper. */
const DEFAULT_PUBLIC_SEARCH_RATE_LIMIT_MAX = 30
/** A thousand addresses is a large sitemap and a small amount of work. */
const DEFAULT_PUBLIC_SITEMAP_PAGE_SIZE = 1_000
/** Per source address, per minute, across both OIDC endpoints. */
const DEFAULT_OIDC_RATE_LIMIT_MAX = 300

const HIBP_RANGE_API_URL = 'https://api.pwnedpasswords.com/range'

/**
 * The only hosts ADR-011 lets the session cookie travel to without TLS.
 * `URL.hostname` keeps an IPv6 literal's brackets, so both spellings are here.
 */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

function parsePort(raw: string | undefined, variable: string, fallback: number): number {
  const port = Number(raw ?? String(fallback))
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`${variable} must be an integer between 1 and 65535, received "${raw}"`)
  }
  return port
}

/** A positive integer setting, whatever it counts. Both readers below are this, named for what they read. */
/**
 * A positive whole number from the environment: a count, a byte size, or a
 * duration in milliseconds. Named for what it checks rather than for the first
 * thing that needed it — the same rule reads every one of them.
 */
function parsePositiveInteger(raw: string | undefined, variable: string, fallback: number): number {
  const value = Number(raw ?? String(fallback))
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${variable} must be a positive integer, received "${raw}"`)
  }
  return value
}

/** A duration in milliseconds. */
function parseDuration(raw: string | undefined, variable: string, fallback: number): number {
  return parsePositiveInteger(raw, variable, fallback)
}

/** A count of things — requests in a window, say — which is not a duration however alike they read. */
function parseCount(raw: string | undefined, variable: string, fallback: number): number {
  return parsePositiveInteger(raw, variable, fallback)
}

function parseAppUrl(raw: string): URL {
  try {
    return new URL(raw)
  } catch {
    throw new Error(`APP_URL must be an absolute URL, received "${raw}"`)
  }
}

/**
 * Cookie security follows the app's own scheme, never `NODE_ENV` — a
 * deployment that forgets one environment variable must not silently ship
 * session cookies over plaintext HTTP (ADR-011).
 */
function loadSessionConfig(env: NodeJS.ProcessEnv, appUrl: URL, warn: ConfigWarn): SessionConfig {
  const https = appUrl.protocol === 'https:'
  if (!https && !LOOPBACK_HOSTS.has(appUrl.hostname)) {
    throw new Error(
      `APP_URL must use https: outside local development, received "${appUrl.href}". ` +
        'Plain http is permitted only for localhost (ADR-011).',
    )
  }

  const override = env['SECURE_COOKIES']
  if (override !== undefined) {
    warn(
      'SECURE_COOKIES is deprecated and will be removed: the session cookie now takes its ' +
        "Secure flag from APP_URL's scheme (ADR-011). Remove it and set APP_URL instead.",
    )
  }
  // An https instance keeps `Secure` whatever the override says. Turning it
  // off there would put the session cookie on the wire in plaintext on the
  // first http request a browser is tricked into making, which is exactly the
  // attack the flag exists to stop — so the override may only ever narrow
  // downwards, on an instance that has no TLS to lose.
  if (https && override === 'false') {
    warn(
      'SECURE_COOKIES=false is ignored on an https instance: the session cookie keeps its ' +
        'Secure flag (ADR-011).',
    )
  }
  const secureCookie = override === undefined || https ? https : override === 'true'

  const cookieName = env['SESSION_COOKIE_NAME']
  if (cookieName !== undefined && secureCookie && !cookieName.startsWith('__Host-')) {
    throw new Error(
      `SESSION_COOKIE_NAME must start with "__Host-" on a secure instance, received "${cookieName}". ` +
        'The prefix is what makes the browser enforce Secure, Path=/ and no Domain (ADR-011).',
    )
  }

  return {
    // `__Host-` is what makes the browser enforce Secure, Path=/ and no
    // Domain, so it is only correct on a cookie that really is Secure.
    cookieName:
      cookieName ?? (secureCookie ? `__Host-${BRAND.slug}_session` : `${BRAND.slug}_session`),
    linkCookieName: secureCookie ? `__Host-${BRAND.slug}_link` : `${BRAND.slug}_link`,
    oidcCookieName: secureCookie ? `__Host-${BRAND.slug}_oidc` : `${BRAND.slug}_oidc`,
    ttlMs: parseDuration(env['SESSION_TTL_MS'], 'SESSION_TTL_MS', DEFAULT_SESSION_TTL_MS),
    idleTtlMs: parseDuration(
      env['SESSION_IDLE_TTL_MS'],
      'SESSION_IDLE_TTL_MS',
      DEFAULT_SESSION_IDLE_TTL_MS,
    ),
    secureCookie,
  }
}

function loadRateLimitConfig(env: NodeJS.ProcessEnv): RateLimitConfig {
  return {
    max: parseCount(env['AUTH_RATE_LIMIT_MAX'], 'AUTH_RATE_LIMIT_MAX', DEFAULT_RATE_LIMIT.max),
    windowMs: parseDuration(
      env['AUTH_RATE_LIMIT_WINDOW_MS'],
      'AUTH_RATE_LIMIT_WINDOW_MS',
      DEFAULT_RATE_LIMIT.windowMs,
    ),
    maxWindowMs: parseDuration(
      env['AUTH_RATE_LIMIT_MAX_WINDOW_MS'],
      'AUTH_RATE_LIMIT_MAX_WINDOW_MS',
      DEFAULT_RATE_LIMIT.maxWindowMs,
    ),
  }
}

/**
 * `TRUST_PROXY`, in the three forms an operator actually has: nothing (the
 * default: trust no forwarding header at all), a hop count, or a list of
 * proxy addresses and CIDR ranges.
 *
 * Rate limiting keys on the source address (ADR-011), so a forwarded header
 * believed from an untrusted peer is not a logging nicety — it is a way to
 * spend an unlimited budget from one host.
 */
/**
 * Flat by construction: the window never grows, because `maxWindowMs` is the
 * window. See `ServerConfig.oidcRateLimit` for why this budget is not the
 * backing-off one.
 */
function loadOidcRateLimitConfig(env: NodeJS.ProcessEnv): RateLimitConfig {
  const windowMs = 60_000
  return {
    max: parseDuration(
      env['OIDC_RATE_LIMIT_MAX'],
      'OIDC_RATE_LIMIT_MAX',
      DEFAULT_OIDC_RATE_LIMIT_MAX,
    ),
    windowMs,
    maxWindowMs: windowMs,
  }
}

function loadTrustProxyConfig(env: NodeJS.ProcessEnv): TrustProxyConfig {
  const raw = env['TRUST_PROXY']
  if (raw === undefined || raw.length === 0 || raw === 'false') return false
  if (raw === 'true') {
    throw new Error(
      'TRUST_PROXY=true would believe X-Forwarded-For from any peer. Set the number of ' +
        'proxies in front of this server, or the addresses and CIDR ranges to trust (ADR-011).',
    )
  }
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw)
    if (hops < 1) {
      throw new Error(`TRUST_PROXY must name at least one hop, received "${raw}"`)
    }
    return hops
  }
  const addresses = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  if (addresses.length === 0) {
    throw new Error(`TRUST_PROXY must be a hop count or a list of addresses, received "${raw}"`)
  }
  return addresses
}

/** `SHARE_LINKS=on|off`, defaulting to on. Anything else is a typo worth refusing. */
function loadShareLinkConfig(env: NodeJS.ProcessEnv): ShareLinkConfig {
  const value = env['SHARE_LINKS'] ?? 'on'
  if (value !== 'on' && value !== 'off') {
    throw new Error(`SHARE_LINKS must be "on" or "off", received "${value}"`)
  }
  return { enabled: value === 'on' }
}

/**
 * The development master key: thirty-two zero bytes.
 *
 * Deliberately the most obviously worthless key there is, rather than one
 * generated per process. A generated key would make every restart lose the
 * secrets entered before it, which reads as a bug; this one makes a laptop
 * work across restarts and could never be mistaken for a real key. A real
 * deployment refuses to boot with it — including when an operator has pasted
 * it in deliberately.
 */
export const DEVELOPMENT_MASTER_KEY = Buffer.alloc(32).toString('base64')

/**
 * Whether this is a real deployment, from the same signal the session cookie
 * takes its `Secure` flag from: the app's own URL.
 *
 * `NODE_ENV` is a deployment convention and a variable somebody forgets;
 * `APP_URL` is what browsers actually reach, and an instance answering on a
 * name that is not loopback is serving somebody. Using the same source for
 * both means a deployment cannot be strict about its cookies and lax about
 * its master key, which is exactly the combination a single missing variable
 * used to produce (ADR-011's reasoning, applied to ADR-034's key).
 */
function isRealDeployment(appUrl: URL): boolean {
  return !LOOPBACK_HOSTS.has(appUrl.hostname)
}

const KEY_REQUIRED =
  'QUILL_MASTER_KEY wraps every secret an administrator enters in the product, and an instance ' +
  'that invents one cannot read what the last one wrote (ADR-034).'

function loadMasterKeyConfig(
  env: NodeJS.ProcessEnv,
  appUrl: URL,
  production: boolean,
  warn: ConfigWarn,
): MasterKeyConfig {
  const driver = env['MASTER_KEY_DRIVER'] ?? 'environment'
  if (driver === 'file') {
    const path = env['QUILL_MASTER_KEY_FILE']
    if (path === undefined || path.length === 0) {
      throw new Error('QUILL_MASTER_KEY_FILE is required when MASTER_KEY_DRIVER=file')
    }
    return { driver: 'file', path }
  }
  if (driver !== 'environment') {
    throw new Error(`MASTER_KEY_DRIVER must be "environment" or "file", received "${driver}"`)
  }

  const real = isRealDeployment(appUrl)
  const key = env['QUILL_MASTER_KEY']
  if (key === undefined || key.length === 0) {
    if (real) {
      throw new Error(
        `QUILL_MASTER_KEY is required on an instance serving "${appUrl.host}": ${KEY_REQUIRED}`,
      )
    }
    if (production) {
      throw new Error(`QUILL_MASTER_KEY is required under NODE_ENV=production: ${KEY_REQUIRED}`)
    }
    warn(
      'QUILL_MASTER_KEY is unset, so secrets entered in the product are wrapped with the ' +
        'all-zero development key. Set a real one before this instance holds anything.',
    )
  }
  // The same refusal, by value: an operator who copied the development key out
  // of `.env.example` into a deployment has the key nobody has to guess.
  if (key === DEVELOPMENT_MASTER_KEY && (real || production)) {
    throw new Error(
      'QUILL_MASTER_KEY is the all-zero development key, which is published in ' +
        '`.env.example` and is not a secret. Generate one: node -e ' +
        `"console.log(require('node:crypto').randomBytes(32).toString('base64'))"`,
    )
  }

  const previous = (env['QUILL_MASTER_KEY_PREVIOUS'] ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  return { driver: 'environment', keys: [key ?? DEVELOPMENT_MASTER_KEY, ...previous] }
}

/**
 * Refused on `isRealDeployment(appUrl) || production` — two independent
 * signals, not one, matching `loadMasterKeyConfig`'s refusal of the
 * development master key below: an instance whose `APP_URL` is merely
 * misconfigured back to loopback (a proxy-fronted instance behind a
 * forgotten default, say) is still caught by `NODE_ENV=production`, and one
 * that forgets to set `NODE_ENV` is still caught by its own public address.
 */
function loadOidcDevLoopback(env: NodeJS.ProcessEnv, appUrl: URL, production: boolean): boolean {
  const raw = env['OIDC_DEV_LOOPBACK']
  if (raw === undefined || raw === 'false') return false
  if (raw !== 'true') {
    throw new Error(`OIDC_DEV_LOOPBACK must be "true" or "false", received "${raw}"`)
  }
  if (isRealDeployment(appUrl) || production) {
    throw new Error(
      'OIDC_DEV_LOOPBACK is refused once APP_URL names anything but loopback, or under ' +
        'NODE_ENV=production: it exists only so a local OIDC provider can sit on loopback for ' +
        'development and end-to-end tests.',
    )
  }
  return true
}

function loadMailerConfig(env: NodeJS.ProcessEnv): MailerConfig {
  const driver = env['MAIL_DRIVER'] ?? 'dev'
  if (driver === 'dev') {
    return { driver: 'dev' }
  }
  if (driver !== 'smtp') {
    throw new Error(`MAIL_DRIVER must be "dev" or "smtp", received "${driver}"`)
  }

  const host = env['SMTP_HOST']
  const from = env['SMTP_FROM']
  if (host === undefined || host.length === 0) {
    throw new Error('SMTP_HOST is required when MAIL_DRIVER=smtp')
  }
  if (from === undefined || from.length === 0) {
    throw new Error('SMTP_FROM is required when MAIL_DRIVER=smtp')
  }

  const user = env['SMTP_USER']
  // `SMTP_PASS` itself is deliberately not read here: its value is read
  // fresh from the environment at the moment of use
  // (`infrastructure/secrets/resolve-secret.ts`), never snapshotted onto
  // this object, which is reachable from every route handler for the whole
  // deprecation window (`AppDependencies.config`).
  return {
    driver: 'smtp',
    host,
    port: parsePort(env['SMTP_PORT'], 'SMTP_PORT', 587),
    secure: env['SMTP_SECURE'] === 'true',
    from,
    ...(user === undefined ? {} : { user }),
    passwordSecretName: SMTP_PASSWORD_SECRET_NAME,
  }
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  warn: ConfigWarn = (message) => process.emitWarning(message),
): ServerConfig {
  const port = parsePort(env['PORT'], 'PORT', 3000)

  const logLevel = env['LOG_LEVEL'] ?? 'info'
  if (!LOG_LEVELS.has(logLevel)) {
    throw new Error(
      `LOG_LEVEL must be one of ${[...LOG_LEVELS].join(', ')}, received "${logLevel}"`,
    )
  }

  const appUrl = parseAppUrl(env['APP_URL'] ?? `http://localhost:${port}`)
  const production = env['NODE_ENV'] === 'production'
  // Computed before `oidcProviders` below, which needs it to decide whether
  // an issuer may be plain http (`loadOidcProviders`'s `allowInsecureIssuer`).
  const oidcDevLoopback = loadOidcDevLoopback(env, appUrl, production)

  const databaseUrl = env['DATABASE_URL']
  // Two defaults that are right on a laptop and dangerous anywhere else. A
  // production instance that silently pointed at a local database, or logged
  // live sign-in links to stdout, would be a data-loss or a credential
  // incident rather than a misconfiguration — so it refuses to boot, in the
  // same shape as the plain-http refusal above.
  if (production && (databaseUrl === undefined || databaseUrl.length === 0)) {
    throw new Error(
      'DATABASE_URL is required under NODE_ENV=production: the localhost default is for ' +
        'local development only.',
    )
  }
  const mailer = loadMailerConfig(env)
  if (production && mailer.driver === 'dev') {
    throw new Error(
      'MAIL_DRIVER=dev logs sign-in, verification and reset links to stdout and is for local ' +
        'development only. Set MAIL_DRIVER=smtp under NODE_ENV=production (ADR-011).',
    )
  }

  return {
    host: env['HOST'] ?? '0.0.0.0',
    port,
    logLevel: logLevel as ServerConfig['logLevel'],
    appUrl: appUrl.href.replace(/\/$/, ''),
    appOrigin: appUrl.origin,
    https: appUrl.protocol === 'https:',
    serveApiDocs: env['NODE_ENV'] !== 'production',
    webRoot: env['WEB_ROOT'] === undefined || env['WEB_ROOT'] === '' ? null : env['WEB_ROOT'],
    databaseUrl: databaseUrl ?? DEFAULT_DATABASE_URL,
    trustProxy: loadTrustProxyConfig(env),
    session: loadSessionConfig(env, appUrl, warn),
    rateLimit: loadRateLimitConfig(env),
    searchRateLimitMax: parseCount(
      env['SEARCH_RATE_LIMIT_MAX'],
      'SEARCH_RATE_LIMIT_MAX',
      DEFAULT_SEARCH_RATE_LIMIT_MAX,
    ),
    browseRateLimitMax: parseCount(
      env['BROWSE_RATE_LIMIT_MAX'],
      'BROWSE_RATE_LIMIT_MAX',
      DEFAULT_BROWSE_RATE_LIMIT_MAX,
    ),
    publicSiteRateLimitMax: parseCount(
      env['PUBLIC_SITE_RATE_LIMIT_MAX'],
      'PUBLIC_SITE_RATE_LIMIT_MAX',
      DEFAULT_PUBLIC_SITE_RATE_LIMIT_MAX,
    ),
    publicSearchRateLimitMax: parseCount(
      env['PUBLIC_SEARCH_RATE_LIMIT_MAX'],
      'PUBLIC_SEARCH_RATE_LIMIT_MAX',
      DEFAULT_PUBLIC_SEARCH_RATE_LIMIT_MAX,
    ),
    publicSitemapPageSize: parseCount(
      env['PUBLIC_SITEMAP_PAGE_SIZE'],
      'PUBLIC_SITEMAP_PAGE_SIZE',
      DEFAULT_PUBLIC_SITEMAP_PAGE_SIZE,
    ),
    breachedPasswords: {
      enabled: env['BREACHED_PASSWORD_CHECK'] !== 'false',
      rangeApiUrl: env['BREACHED_PASSWORD_RANGE_URL'] ?? HIBP_RANGE_API_URL,
    },
    mailer,
    contentStore: loadContentStoreConfig(env),
    shareLinks: loadShareLinkConfig(env),
    masterKey: loadMasterKeyConfig(env, appUrl, production, warn),
    oidcProviders: loadOidcProviders(env, oidcDevLoopback),
    oidcRateLimit: loadOidcRateLimitConfig(env),
    blobStore: loadBlobStoreConfig(env),
    attachments: loadAttachmentConfig(env),
    drawio: loadDrawioConfig(env, !isRealDeployment(appUrl), appUrl.origin),
    linkEmbeds: loadLinkEmbedsConfig(env),
    sources: loadSourcesConfig(env),
    oidcDevLoopback,
  }
}
