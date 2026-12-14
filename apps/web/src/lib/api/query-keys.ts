/**
 * Every TanStack Query key used by `src/lib/api`, in one place, so a cache
 * invalidation in one hook can never silently drift from the key another
 * hook reads with (ADR-013: server state lives in TanStack Query). Each
 * resource gets its own top-level segment rather than nesting (for example
 * `['workspace', id]` and `['workspace-documents', id]` instead of
 * `['workspaces', id]` and `['workspaces', id, 'documents']`) so a partial
 * match on one resource's key can never also match another's.
 */
export const queryKeys = {
  me: ['me'] as const,
  /**
   * The signed-in person's own preferences (ADR-034). One entry per session;
   * signing out clears every entry, so the next person never sees these.
   */
  personPreferences: () => ['person-preferences'] as const,
  /** The sign-in page's provider buttons (ADR-011). One list per instance. */
  oidcProviders: ['oidc-providers'] as const,
  units: (parentId?: string) => ['units', parentId ?? null] as const,
  /** Every unit at every depth, flat: what a unit picker reads. */
  allUnits: () => ['units', 'all'] as const,
  /**
   * The organisation's settings (ADR-034). One entry for the instance: every
   * screen that renders with the theme, the navigation or the policies reads
   * it, and a save replaces it with what the server answered rather than
   * invalidating, because the response *is* the new state plus its revision.
   */
  organisationSettings: () => ['organisation-settings'] as const,
  /**
   * The organisation's theme as the page applies it: its identity and the
   * stylesheet to link (ADR-028). Its own segment, because it is read by
   * every page — signed in or not — while the settings above need a session,
   * and a save invalidates it so every open screen re-themes.
   */
  organisationTheme: () => ['organisation-theme'] as const,
  /**
   * A workspace's settings, keyed by the spelling that asked for them — the
   * route carries a slug, a write carries the id — exactly as `workspace`
   * above is. `workspace-settings` is the prefix they share.
   */
  workspaceSettings: (idOrSlug: string) => ['workspace-settings', idOrSlug] as const,
  /**
   * What the documents and collections a public menu names are now — title,
   * place, public or not — keyed by the sorted ids, so reordering a menu
   * asks nothing new (`public-menu.ts`).
   */
  publicMenuTargets: (documents: readonly string[], collections: readonly string[]) =>
    ['public-menu-targets', documents, collections] as const,
  /** Collections whose name contains what was typed into a menu link's combobox. */
  collectionCandidates: (query: string) => ['collection-candidates', query] as const,
  /** Every secret's name and key id. Never a value: none is ever sent. */
  secrets: () => ['secrets'] as const,
  workspaceList: () => ['workspace-list'] as const,
  /** The latest reference snapshot and its history for one workspace and kind (ADR-065). */
  reference: (workspaceId: string, kind: string) => ['reference', workspaceId, kind] as const,
  /** One snapshot's artifact, immutable and fetched only when a reader asks for it. */
  referenceArtifact: (workspaceId: string, kind: string, snapshotId: string) =>
    ['reference-artifact', workspaceId, kind, snapshotId] as const,
  /** A sourced workspace's source and its sync state (ADR-061), by workspace id. */
  workspaceSource: (workspaceId: string) => ['workspace-source', workspaceId] as const,
  /** Whether an open sourced document has moved on (ADR-061), by document id. */
  sourceFreshness: (documentId: string) => ['source-freshness', documentId] as const,
  /** Every open document's freshness, for a live message that names a page by id alone. */
  sourceFreshnessAll: () => ['source-freshness'] as const,
  /** Every group, with its unit path and member count (instance admin). */
  groups: () => ['groups'] as const,
  /** Who is in one group. */
  groupMembers: (groupId: string) => ['groups', groupId, 'members'] as const,
  /** People whose name or email starts with what was typed, for adding to a group. */
  groupPeople: (query: string) => ['group-people', query] as const,
  /**
   * The signed-in home's summary. One entry per session; the home page asks
   * again every time it is opened (`staleTime` is zero), so no write needs to
   * reach it.
   */
  home: (scope?: string) => ['home', scope ?? 'default'] as const,
  /** Every scope of the home summary, for a write that changes all of them. */
  homeAll: () => ['home'] as const,
  /**
   * A workspace is addressable two ways — its id and its slug (ADR-035) — and
   * a query is keyed by whichever spelling asked for it. `workspaces` is the
   * prefix they share, for a write that has to reach both.
   */
  workspaces: () => ['workspace'] as const,
  workspace: (idOrSlug: string) => ['workspace', idOrSlug] as const,
  workspaceDocuments: (workspaceId: string) => ['workspace-documents', workspaceId] as const,
  workspaceTree: (workspaceId: string) => ['workspace-tree', workspaceId] as const,
  /**
   * A document is addressable three ways (its id, its short key, and a
   * title-slug plus that key — ADR-035), and a query is keyed by whichever
   * spelling asked for it, so one document can hold more than one entry.
   * `documents` is the prefix every one of them shares: a write invalidates
   * that, so no spelling can be left showing yesterday's title.
   */
  documents: () => ['document'] as const,
  document: (id: string) => ['document', id] as const,
  draft: (documentId: string) => ['draft', documentId] as const,
  attachments: (documentId: string) => ['attachments', documentId] as const,
  /** Where this instance's draw.io editor is (ADR-043): instance configuration, read once. */
  drawioEditor: () => ['drawio-editor'] as const,
  lock: (documentId: string) => ['lock', documentId] as const,
  /**
   * The rendered body is content-addressed (ADR-031), so the revision is part
   * of the key: asking for an older revision is a different entry rather than
   * an invalidation of the current one, and `undefined` (the head revision)
   * is its own entry that a publish invalidates.
   */
  /** One link's preview as the signed-in viewer is shown it (ADR-042), keyed by the address as written. */
  linkPreview: (url: string) => ['link-preview', url] as const,
  rendered: (documentId: string, revision?: string) =>
    ['rendered', documentId, revision ?? null] as const,
  envelope: (documentId: string) => ['envelope', documentId] as const,
  /**
   * The people directory as one document's editor sees it: the names behind
   * the addresses it holds, and searches for the owner picker. Under the
   * document, because the server only answers someone who may edit it.
   */
  people: (documentId: string) => ['people', documentId] as const,
  /** Every share link on one document, as the share dialog lists them. */
  shareLinks: (documentId: string) => ['share-links', documentId] as const,
  /** A document's review request (ADR-052): one entry, replaced by what the server answers to a write. */
  review: (documentId: string) => ['review', documentId] as const,
  /** Who could be asked to review a document, for what was typed. */
  reviewerCandidates: (documentId: string, query: string) =>
    ['reviewer-candidates', documentId, query] as const,
  /** What is waiting on the signed-in person: review requests and the answers to theirs. */
  attention: () => ['attention'] as const,
  /** The notification list and its unread count. */
  notifications: () => ['notifications'] as const,
  /**
   * The anonymous reading surface, keyed by the token that is the whole of
   * the capability. Its own top-level segments, sharing nothing with the
   * signed-in world's entries: a share-link page is a different reader
   * looking at a different thing, and an invalidation on either side must
   * never reach across.
   */
  sharedDocument: (token: string) => ['shared-document', token] as const,
  sharedBody: (token: string, reference: string) => ['shared-body', token, reference] as const,
  publishedContent: (documentId: string) => ['published-content', documentId] as const,
  history: (documentId: string) => ['history', documentId] as const,
  comparison: (documentId: string, from: string | null, to: string, version?: number) =>
    ['comparison', documentId, from, to, version] as const,
  sourceComparison: (documentId: string, from: string | null, to: string) =>
    ['comparison-source', documentId, from, to] as const,
  /**
   * One page of search results, keyed by the workspace the search was run
   * *from*, the query, and the cursor — the three things that decide what
   * comes back. The workspace is part of the key even though search crosses
   * workspaces (quill-plan.md §15), because it is what puts a hit in `current`
   * rather than in `elsewhere`; `null` is a search with no workspace in scope.
   *
   * The palette asks for one page at a time (`search`); the results page pages
   * through with `useInfiniteQuery`, whose cursors are page params rather than
   * part of the key, and so has its own segment.
   */
  search: (workspaceId: string | null, query: string, cursor: string | null) =>
    ['search', workspaceId, query, cursor] as const,
  /** `facets` is part of the key: an answer with counts is not the same answer as one without. */
  searchResults: (workspaceId: string | null, query: string, facets: string) =>
    ['search-results', workspaceId, query, facets] as const,
  /** The declared properties in effect where a search is run from. */
  searchProperties: (workspaceId: string | null) => ['search-properties', workspaceId] as const,
  /** Values a filter could take, by the workspace asked from, the filter, and what is typed of it. */
  searchSuggestions: (workspaceId: string | null, field: string | null, prefix: string) =>
    ['search-suggestions', workspaceId, field, prefix] as const,
}
