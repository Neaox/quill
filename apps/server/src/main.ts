import { resolve } from 'node:path'

import { createShareLinkPolicy } from './application/share-link-policy.ts'
import { buildApp } from './app.ts'
import { createLiveHub, DEFAULT_LIVE_OPTIONS } from './live/live-hub.ts'
import {
  createDisabledBreachedPasswordChecker,
  createHibpBreachedPasswordChecker,
  withLocalFallback,
} from './auth/breached-password.ts'
import type { BreachedPasswordChecker } from './auth/breached-password.ts'
import { createDevMailer } from './auth/dev-mailer.ts'
import type { Mailer } from './auth/mailer.ts'
import { createPasswordHasher } from './auth/password.ts'
import { createIdentityProviderRegistry, outboundClientFactory } from './auth/oidc/registry.ts'
import { createDevLoopbackOutboundClientFactory } from './auth/oidc/dev-loopback-client.ts'
import { providerVariablePrefix } from './auth/oidc/provider-config.ts'
import { createRateLimiter } from './auth/rate-limit.ts'
import { createTokenService } from './auth/tokens.ts'
import { createMessageAuthenticator } from './infrastructure/message-authenticator.ts'
import { createSmtpMailer } from './auth/smtp-mailer.ts'
import { loadConfig } from './config.ts'
import { createBlobStore, FilesystemBlobStore } from './infrastructure/blob/create-blob-store.ts'
import { createContentStore } from './infrastructure/content-store.ts'
import { createDatabase } from './infrastructure/db/connection.ts'
import { createHasher } from './infrastructure/hasher.ts'
import { createOutboundClient } from './infrastructure/http/outbound-client.ts'
import { createOutboundHostPolicy } from './infrastructure/http/outbound-host-policy.ts'
import { createExternalSourceProvider } from './infrastructure/sources/external-source-provider.ts'
import { createPostgresSourceSyncLock } from './infrastructure/sources/source-sync-lock.ts'
import { runMigrations } from './infrastructure/db/migrator.ts'
import { createDocumentFormat, createDocumentWorkPool, createDrawioText } from '@quill/format'
import { CHILD_PAGES_CACHE_TTL_MS, createChildPagesCache } from './child-pages/cache.ts'
import { subscribeChildPagesInvalidation } from './child-pages/invalidation.ts'
import { createOpenWebClient } from './infrastructure/http/open-web-client.ts'
import { linkPublicPolicy, linkSettingsPolicy } from './application/link-settings.ts'
import { createLinkPreviewAudiences } from './infrastructure/link-preview/audiences.ts'
import { createConnectorCredentialSource } from './infrastructure/link-preview/connectors/credentials.ts'
import {
  GITHUB_API_HOST,
  createGitHubConnector,
} from './infrastructure/link-preview/connectors/github-connector.ts'
import { createFetchObserver } from './infrastructure/link-preview/fetch-log.ts'
import { createImageIngestor } from './infrastructure/link-preview/image-ingestor.ts'
import { createIsolatedTranscoder } from './infrastructure/link-preview/isolated-transcoder.ts'
import { linkEmbedRegistry } from './infrastructure/link-preview/embed-config.ts'
import { createLinkPreviewProvider } from './infrastructure/link-preview/link-preview-provider.ts'
import { OEMBED_PROVIDERS } from './infrastructure/link-preview/oembed-providers.gen.ts'
import { createOembedRegistry } from './infrastructure/link-preview/oembed-registry.ts'
import { createLinkPreviewRateLimits } from './infrastructure/link-preview/rate-limits.ts'
import { linkPreviewUserAgent } from './infrastructure/link-preview/user-agent.ts'
import { pollOutboxLane } from './infrastructure/outbox/lane.ts'
import { createPostgresSearchIndex } from './infrastructure/search/postgres-search-index.ts'
import { createVisibleDocumentResolver } from './infrastructure/search/visible-documents.ts'
import { pollOutboxOnce } from './infrastructure/outbox/poller.ts'
import { createUnitOfWork } from './infrastructure/repositories/unit-of-work.ts'
import { createEnvelopeCipher } from './infrastructure/secrets/envelope-cipher.ts'
import { createKeyProvider } from './infrastructure/secrets/key-provider.ts'
import { createSecretResolver } from './infrastructure/secrets/resolve-secret.ts'
import { ensureGroupGrants } from './application/group-grants.ts'
import { validateSecretsConfigured } from './infrastructure/secrets/boot-validation.ts'
import type { SecretExistenceCheck } from './infrastructure/secrets/boot-validation.ts'
import { createSettingsStore } from './infrastructure/settings-store.ts'
import { createPublicSiteCache, PUBLIC_SITE_CACHE_TTL_MS } from './public-site/cache.ts'
import { subscribePublicSiteInvalidation } from './public-site/invalidation.ts'
import { createPublicStylesheets, loadDesignSystemCss } from './public-site/stylesheet.ts'
import { loadFaceFiles } from './theme/face-files.ts'
import { createThemeStylesheets } from './theme/theme-stylesheet.ts'
import { createSystemClock } from './infrastructure/system-clock.ts'
import { createUuidGenerator } from './infrastructure/uuid-generator.ts'
import { createJobRunner } from './jobs/job-runner.ts'
import { laneLimits, registerOutboxConsumers } from './jobs/register-consumers.ts'
import { createShutdown } from './shutdown.ts'
import { createSweepJob } from './jobs/sweep-expired.ts'
import {
  createEventBus,
  createLinkConnectorRegistry,
  refuseWritesToSourcedWorkspaces,
} from '@quill/application'
import { createSweepLinkPreviewsJob } from './jobs/sweep-link-previews.ts'
import { createReconcileSourcesJob } from './jobs/reconcile-sources.ts'
import { createReindexStaleJob } from './jobs/reindex-stale.ts'
import { indexDocument } from './infrastructure/search/index-document.ts'
import { createStaleDocuments } from './infrastructure/search/stale-documents.ts'
import { createSearchService } from '@quill/search'

/**
 * Startup warnings are collected and replayed through the app's own logger
 * once it exists, rather than going to `process.emitWarning`: a deployment
 * reads structured JSON logs and has no reason to be watching stderr for
 * Node's warning channel. Configuration is loaded before the logger exists,
 * which is the only reason they are held rather than logged as they happen.
 */
const startupWarnings: Array<{ details: object; message: string }> = []
const warnAtStartup = (details: object, message: string): void =>
  void startupWarnings.push({ details, message })

/** How long a half-written upload has to sit before it is somebody's crash rather than somebody's work. */
const STALE_UPLOAD_MS = 60 * 60 * 1000

const config = loadConfig(process.env, (message) => warnAtStartup({ source: 'config' }, message))
const clock = createSystemClock()
const ids = createUuidGenerator()
const hasher = createHasher()
const tokens = createTokenService()

const database = createDatabase({ connectionString: config.databaseUrl })
await runMigrations(database.pool)

// What a transaction recorded is announced here once it has committed
// (ADR-056). A listener that fails is logged and never fails the request that
// made the change, which has already happened; `app` exists by the time any
// request can.
const eventBus = createEventBus({
  onError: (error, event) => {
    app.log.error({ err: error, eventType: event.type }, 'an event listener failed')
  },
})
const uow = createUnitOfWork(database.db, database.pool, ids, eventBus)
// The live streams (ADR-063) hear what this process commits, through the bus.
const live = createLiveHub(eventBus, {
  ...DEFAULT_LIVE_OPTIONS,
  onError: (error) => {
    app.log.error({ err: error }, 'a live stream check failed')
  },
})
// The store that writes is for the sync job of a sourced workspace, its
// only writer (ADR-061). Everything a person asks for is composed with the
// one that refuses to write a sourced workspace, so a route that forgot its
// capability check still cannot.
const writingContentStore = createContentStore(config.contentStore, clock)
const contentStore = refuseWritesToSourcedWorkspaces(writingContentStore, uow.repos.workspaces)
// Settings are files in a system workspace of that same content store, and
// secrets are envelope-encrypted rows under the instance master key (ADR-034).
const settings = createSettingsStore(contentStore)
const secrets = createEnvelopeCipher(
  await createKeyProvider(config.masterKey, { warn: warnAtStartup }),
)
// Resolves a provider's client secret or the SMTP password at the moment of
// use, from the secrets store, falling back to the environment variable this
// migration is retiring (ADR-034). Built once so every caller shares it.
const secretResolver = createSecretResolver({ uow, secrets, clock, ids })

const mailer: Mailer =
  config.mailer.driver === 'smtp'
    ? createSmtpMailer(config.mailer, secretResolver)
    : createDevMailer((message) => process.stdout.write(`${message}\n`))

// Every server-side fetch goes through the one SSRF-safe client, with the
// breached-password corpus's own host as its entire allowlist (ADR-011).
// The bundled list sits behind whichever checker is configured, so a corpus
// that cannot be reached still refuses the passwords everybody guesses first.
const breachedPasswords: BreachedPasswordChecker = withLocalFallback(
  config.breachedPasswords.enabled
    ? createHibpBreachedPasswordChecker({
        rangeApiUrl: config.breachedPasswords.rangeApiUrl,
        client: createOutboundClient({
          allowedHosts: [new URL(config.breachedPasswords.rangeApiUrl).hostname],
        }),
      })
    : createDisabledBreachedPasswordChecker(),
)

// One registry for the process, so a provider's discovery document and key
// set are fetched once rather than on every sign-in (ADR-011). Every outbound
// call it makes goes through the SSRF-safe client, on an allowlist built from
// the issuer and the endpoints its own discovery document names — except a
// provider whose issuer is plain http, which only exists at all under
// `OIDC_DEV_LOOPBACK` (`provider-config.ts`'s `checkIssuer`), and which alone
// is diverted to loopback (`registry.ts`'s `isInsecureIssuer`); a real
// provider's issuer is `https:` and is never diverted, whatever else is
// configured on the same instance (`auth/oidc/dev-loopback-client.ts`).
const identityProviders = createIdentityProviderRegistry({
  providers: config.oidcProviders,
  appUrl: config.appUrl,
  createClient: outboundClientFactory,
  ...(config.oidcDevLoopback
    ? { devLoopbackClient: createDevLoopbackOutboundClientFactory() }
    : {}),
  clock,
  secretResolver,
})
// Diverting a provider's traffic is worth saying out loud even though it is
// never a real provider's (see above): silently changing where a request
// goes is exactly the kind of thing a startup log should name.
if (config.oidcDevLoopback) {
  for (const provider of config.oidcProviders) {
    if (new URL(provider.issuer).protocol === 'http:') {
      warnAtStartup(
        { source: 'oidc-dev-loopback', provider: provider.id },
        `OIDC_DEV_LOOPBACK is diverting the "${provider.id}" provider's traffic to loopback ` +
          `because its issuer is plain http.`,
      )
    }
  }
}

// Every secret a provider or the mailer might read at the moment of use has
// to name a value *somewhere* before this instance takes traffic — checked
// without opening a single ciphertext (`describeSecret`, not `getSecret`), so
// a missing secret is a boot failure in the same shape as a misconfigured
// provider or a missing master key, not a sign-in or a mail send that fails
// on whoever happens to trigger it first.
const secretChecks: SecretExistenceCheck[] = config.oidcProviders.map((provider) => ({
  name: provider.clientSecretName,
  envVarName: `${providerVariablePrefix(provider.id)}CLIENT_SECRET`,
  description: `the "${provider.id}" OIDC provider's client secret`,
}))
if (config.mailer.driver === 'smtp' && config.mailer.user !== undefined) {
  secretChecks.push({
    name: config.mailer.passwordSecretName,
    envVarName: 'SMTP_PASS',
    description: 'the SMTP password',
  })
}
await validateSecretsConfigured({ uow, secrets, clock, ids }, secretChecks, (message) =>
  warnAtStartup({ source: 'secrets' }, message),
)
// A group the provider fills can be given its role over the instance here, so
// it does not wait for somebody to grant it by hand (`OIDC_<ID>_GROUP_GRANTS`).
const groupGrants = await Promise.all(
  config.oidcProviders.map(async (provider) => ({
    provider,
    ...(await ensureGroupGrants({ uow, clock, ids }, provider.groupPolicy.grants)),
  })),
)
for (const { provider, granted, unmatched } of groupGrants) {
  for (const name of granted) {
    process.stdout.write(
      `Granted the "${name}" group its role over the instance (${provider.id})\n`,
    )
  }
  for (const name of unmatched) {
    warnAtStartup(
      { source: 'oidc-group-grants', provider: provider.id },
      `${providerVariablePrefix(provider.id)}GROUP_GRANTS names "${name}", ` +
        `which matches no group, or more than one: create it, or give the groups distinct names.`,
    )
  }
}
const blobStore = createBlobStore(config.blobStore)
// A server killed mid-upload leaves a half-written temporary file behind; on
// disk they would accumulate for ever. An hour is far longer than any upload
// the cap allows can take, so nothing in flight is ever swept.
if (blobStore instanceof FilesystemBlobStore) {
  const swept = await blobStore.sweepTemporary(STALE_UPLOAD_MS, clock.now())
  if (swept > 0) process.stdout.write(`Swept ${swept} abandoned upload(s) from the blob store\n`)
}
const format = createDocumentFormat()
// The sync's inspections and renders, on threads of their own (ADR-062, step 3).
const documentWork = createDocumentWorkPool({ extensions: format.extensions ?? '' })
const rateLimiter = createRateLimiter({ clock, config: config.rateLimit })
const oidcRateLimiter = createRateLimiter({ clock, config: config.oidcRateLimit })
// Its own budget, flat rather than backing off: see `config.attachments`.
const attachmentRateLimiter = createRateLimiter({ clock, config: config.attachments.rateLimit })
// One Argon2id hash at startup, so no request ever pays for the dummy.
const passwords = await createPasswordHasher()
const publicSiteCache = createPublicSiteCache({ clock, ttlMs: PUBLIC_SITE_CACHE_TTL_MS })
const childPagesCache = createChildPagesCache({ clock, ttlMs: CHILD_PAGES_CACHE_TTL_MS })
const searchIndex = createPostgresSearchIndex({
  db: database.db,
  visibility: createVisibleDocumentResolver({ uow }),
  clock,
})
// The curated faces are read once, here, so that serving a font or naming one
// in a stylesheet never touches the filesystem (ADR-028).
const faceFiles = await loadFaceFiles()
const themeStylesheets = createThemeStylesheets({ hasher, faceFiles })
// Link previews (ADR-042). Fetching goes through the open-web client, a second
// instance with its own stricter limits, never the allowlisted one above, and
// images are decoded in a child process with no environment. What Quill may
// fetch, and what the public site may draw, is the organisation's own setting,
// read on each request so that a change takes effect at once.
const openWeb = createOpenWebClient({
  userAgent: linkPreviewUserAgent(config.appUrl),
  // One log line per fetch: the host and how it went, never the path or the response.
  observe: createFetchObserver(() => app.log),
})
// Connectors (layer 1) carry credentials, so they never use the open-web client: the GitHub
// connector reaches its API through the allowlisted client, whose one host is the API's, and
// reads its token from the secrets store at the moment of use (ADR-042, ADR-034).
const connectorUserAgent = linkPreviewUserAgent(config.appUrl)
const gitHubApi = createOutboundClient({
  allowedHosts: [GITHUB_API_HOST],
  timeoutMs: 8_000,
  // A file's contents arrive base64-encoded inside JSON.
  maxResponseBytes: 2 * 1024 * 1024,
})
const linkConnectors = createLinkConnectorRegistry([
  createGitHubConnector({ client: gitHubApi, clock, userAgent: connectorUserAgent }),
])
const linkPreviewPorts = {
  audiences: createLinkPreviewAudiences(
    () => linkSettingsPolicy(settings),
    () => linkPublicPolicy(settings),
  ),
  resolver: createLinkPreviewProvider({
    reader: openWeb,
    images: createImageIngestor({
      reader: openWeb,
      transcoder: createIsolatedTranscoder(),
      blobs: blobStore,
    }),
    oembed: createOembedRegistry(OEMBED_PROVIDERS),
    embeds: linkEmbedRegistry(config.linkEmbeds),
    clock,
    connectors: linkConnectors,
    credentials: createConnectorCredentialSource({ uow, secrets, clock, ids }),
  }),
  limits: createLinkPreviewRateLimits(clock),
}

// The sync job of a sourced workspace (ADR-061): the store that writes, the
// `git` adapter behind the outbound policy, and a lock that holds across
// processes. Each source's clone lives under the cache path and is disposable.
const sourceSync = {
  contentStore: writingContentStore,
  sources: createExternalSourceProvider({
    secrets: { uow, secrets, clock, ids },
    outboundPolicy: createOutboundHostPolicy({
      privateHostsAllowed: config.sources.privateHostsAllowed,
    }),
    cacheRoot: resolve(config.sources.cachePath),
    egressProxy: config.sources.egressProxy,
  }),
  lock: createPostgresSourceSyncLock(database.pool),
  allowFileRemotesForTesting: false,
}

const deps = {
  linkPreviewPorts,
  live,
  sourceSync,
  uow,
  searchIndex,
  search: createSearchService(searchIndex),
  // The design system's plain CSS is read once, here, so that serving a public
  // page never touches the filesystem (ADR-023).
  faceFiles,
  themeStylesheets,
  publicStylesheets: createPublicStylesheets({
    hasher,
    themeStylesheets,
    designSystemCss: await loadDesignSystemCss(),
  }),
  publicSiteCache,
  childPagesCache,
  contentStore,
  settings,
  secrets,
  blobStore,
  format,
  documentWork,
  clock,
  ids,
  hasher,
  tokens,
  messageAuthenticator: createMessageAuthenticator(),
  shareLinkPolicy: createShareLinkPolicy(config),
  mailer,
  breachedPasswords,
  rateLimiter,
  oidcRateLimiter,
  attachmentRateLimiter,
  drawingText: createDrawioText(),
  passwords,
  identityProviders,
  config,
}
const app = buildApp({ logLevel: config.logLevel, deps })
for (const { details, message } of startupWarnings) app.log.warn(details, message)

const jobRunner = createJobRunner({
  clock,
  poll: (consumers, now) => pollOutboxOnce(database.pool, consumers, { now }),
  // Slow work on other people's servers has its own lane, so it never delays a publish or a mail.
  pollLane: (consumers, now, lane) =>
    pollOutboxLane(database.pool, consumers, { now, ...laneLimits(lane) }),
})
registerOutboxConsumers(jobRunner, { deps, mailer })
// The public site's cache is this process's own, so the bus tells it, the
// moment a commit that changes what a site shows (or who may read it) lands.
subscribePublicSiteInvalidation(eventBus, publicSiteCache)
// The child pages lists (ADR-058) are this process's own in the same way.
subscribeChildPagesInvalidation(eventBus, childPagesCache, deps)
jobRunner.schedule(createSweepJob({ uow, clock, session: config.session }))
jobRunner.schedule(createSweepLinkPreviewsJob({ uow, clock }))
// The daily safety net for missed push webhooks (ADR-061).
jobRunner.schedule(createReconcileSourcesJob({ uow, clock }, config.sources.reconcileIntervalMs))
// Rows an older projection wrote are rebuilt in the background, so a release that raises the index
// version needs no `quill reindex` (ADR-010). The first walk starts now and never holds up listening.
const reindexStaleJob = createReindexStaleJob({
  stale: createStaleDocuments(database.db),
  reindexOne: (documentId) => indexDocument(deps, documentId),
  onSwept: ({ rebuilt, failed }) =>
    app.log.info({ rebuilt, failed }, 'rebuilt search entries written by an older version'),
  onFailure: (documentId, error) =>
    app.log.warn({ err: error, documentId }, 'a search entry could not be rebuilt'),
})
jobRunner.schedule(reindexStaleJob)
jobRunner.start()
reindexStaleJob.run(clock.now()).catch((error: unknown) => app.log.error(error))

// The order matters and is pinned by `shutdown.test.ts`: the job runner
// before the app, the app before the document work pool and the database.
const shutdown = createShutdown({ jobRunner, app, documentWork, database })

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    shutdown()
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        app.log.error(error)
        process.exit(1)
      })
  })
}

try {
  await app.listen({ host: config.host, port: config.port })
} catch (error) {
  app.log.error(error)
  await shutdown()
  process.exit(1)
}
