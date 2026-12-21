import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'

/**
 * Drizzle schema for all system data (plan §11; ADR-012 tenancy; ADR-021
 * drafts and locking; plan §22 outbox; plan §23 authentication).
 *
 * Document content itself never lives here — only its metadata (`documents`)
 * and unpublished drafts. Published content lives in the content store
 * (`packages/content-store`), which this package does not yet depend on.
 *
 * Status and role columns are plain `text`, not Postgres enums, so the
 * extensible-string-union statuses and roles declared in the domain package
 * can grow without a schema migration (plan §35.14).
 */

export const instance = pgTable('instance', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const organisationalUnits = pgTable('organisational_units', {
  id: text('id').primaryKey(),
  parentId: text('parent_id'),
  name: text('name').notNull(),
  slug: text('slug').notNull().default(''),
  /** The administrator's noun for this level, such as "company" or "team" (ADR-012). */
  label: text('label').notNull().default('unit'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

/**
 * One mailbox, one account.
 *
 * `email` is stored in the canonical form the service normalises to (trimmed
 * and lower-cased), and the index on `lower(email)` is what makes that a
 * guarantee rather than a convention: without it a second account could be
 * created for `Ada@example.com` beside `ada@example.com`, and the
 * existing-account protection that keeps sign-up from enumerating would
 * simply never fire across casings (ADR-011).
 */
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull().unique(),
    displayName: text('display_name').notNull(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    isInstanceAdmin: boolean('is_instance_admin').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [uniqueIndex('users_email_lower_key').on(sql`lower(${table.email})`)],
)

export const passwordCredentials = pgTable('password_credentials', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

/**
 * `id` is the opaque row key — what `document_locks.holder_session_id` and
 * the session-management routes name. The cookie carries a 256-bit token
 * whose SHA-256 is `token_hash`, so a database read yields nothing usable
 * (ADR-011). Both added columns are nullable because ADR-033 makes
 * migrations expand-only: rows written before this change simply have no
 * token hash, and `last_seen_at` falls back to `created_at`.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    /** Stamped on every authenticated request: the input to the idle timeout. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // Every "sign out everywhere", every rotation on a credential or
    // privilege change, and the account settings list filter on the user.
    index('sessions_user_id_idx').on(table.userId),
    // The sweep reads by expiry (`jobs/sweep-expired.ts`).
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
)

export const magicLinkTokens = pgTable(
  'magic_link_tokens',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    purpose: text('purpose').notNull(),
    /**
     * SHA-256 of the "requested here" secret the issuing browser was given,
     * so consuming a link needs the browser that asked for it or an explicit
     * confirmation (ADR-011). Nullable because migrations are expand-only
     * (ADR-033): a token issued before this column existed simply has no
     * binding to check.
     */
    bindingHash: text('binding_hash'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // Supersession retires every unconsumed token of one user and purpose on
    // every issue, so this is on the hot path of sending any link at all.
    index('magic_link_tokens_user_purpose_idx').on(table.userId, table.purpose),
    // The sweep reads by expiry (`jobs/sweep-expired.ts`).
    index('magic_link_tokens_expires_at_idx').on(table.expiresAt),
  ],
)

/**
 * One account at one OpenID Connect provider (ADR-011, "Identity, not email,
 * is the key").
 *
 * The unique index is on `(issuer, subject)` and not on the configured
 * provider id: two configured providers pointed at the same directory are
 * the same directory, and keying on the pair would let one person end up
 * with two accounts by pressing a different button. `provider_id` is kept
 * for the audit trail and for account settings.
 *
 * No email column, deliberately. A provider's `email` is an attribute that
 * can be reassigned to somebody else; matching on the subject is what stops
 * a recycled address inheriting an account. The address the platform knows
 * lives on `users`, where it always has.
 */
export const identities = pgTable(
  'identities',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    providerId: text('provider_id').notNull(),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    lastSignInAt: timestamp('last_sign_in_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('identities_issuer_subject_key').on(table.issuer, table.subject),
    // Account settings lists a person's identities, and deleting a user
    // cascades through this column.
    index('identities_user_id_idx').on(table.userId),
  ],
)

export const groups = pgTable('groups', {
  id: text('id').primaryKey(),
  unitId: text('unit_id')
    .notNull()
    .references(() => organisationalUnits.id, { onDelete: 'cascade' }),
  parentId: text('parent_id'),
  name: text('name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('group_members_group_id_user_id_key').on(table.groupId, table.userId),
    // Resolving a request's identity starts from the user, not the group.
    index('group_members_user_id_idx').on(table.userId),
  ],
)

/**
 * A principal is the thing a grant attaches a role to: a user, a group, the
 * singleton `public` principal, or a share link. `refId` is null only for
 * `public`. `GrantRepository`'s Drizzle implementation upserts rows here as
 * an implementation detail; the port never exposes this table directly.
 */
export const principals = pgTable(
  'principals',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    refId: text('ref_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [unique('principals_kind_ref_id_key').on(table.kind, table.refId)],
)

/**
 * A grant attaches a role to a principal at a scope (ADR-012).
 *
 * Two of the model's rules are constraints here and not only checks in the
 * `CreateGrant` command, because a row that broke either of them would widen
 * access and nothing reading the table could tell it was a mistake: a deny is
 * only ever attached to a single document, and the public principal is never
 * an owner, because "anybody at all may administer this" is not something the
 * product offers.
 *
 * `principal_kind` is that second rule's price: a check constraint cannot read
 * another table, so the kind is materialised here beside the reference to the
 * principal. It is nullable because migrations are expand-only (ADR-033) —
 * rows written before the column existed carry null and are backfilled — and
 * `GrantRepository` writes it on every insert.
 */
export const grants = pgTable(
  'grants',
  {
    id: text('id').primaryKey(),
    principalId: text('principal_id')
      .notNull()
      .references(() => principals.id, { onDelete: 'cascade' }),
    principalKind: text('principal_kind'),
    scopeKind: text('scope_kind').notNull(),
    scopeId: text('scope_id'),
    role: text('role').notNull(),
    effect: text('effect').notNull(),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // Every request resolves a whole scope chain at once.
    index('grants_scope_idx').on(table.scopeKind, table.scopeId),
    // And every permission walk asks for the grants its own principals hold,
    // wherever they are attached (`listVisibleDocuments`), which is the far
    // cheaper way to ask the same question of a whole workspace.
    index('grants_principal_idx').on(table.principalId),
    check(
      'grants_deny_is_document_scoped',
      sql`${table.effect} <> 'deny' OR ${table.scopeKind} = 'document'`,
    ),
    check(
      'grants_public_is_never_owner',
      sql`${table.principalKind} IS NULL OR ${table.principalKind} <> 'public' OR ${table.role} <> 'owner'`,
    ),
  ],
)

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  unitId: text('unit_id')
    .notNull()
    .references(() => organisationalUnits.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

/**
 * The slugs workspaces have stopped using, so links written before a rename
 * keep working (ADR-035).
 *
 * The slug is the primary key, not the pair: a slug belongs to one workspace
 * at a time, and retiring one a second time — after another workspace has
 * taken and released it — replaces the claim rather than adding a second one
 * that nothing could choose between. Entries older than a year are ignored by
 * the resolver and swept later.
 */
export const workspaceSlugHistory = pgTable(
  'workspace_slug_history',
  {
    slug: text('slug').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    retiredAt: timestamp('retired_at', { withTimezone: true }).notNull(),
  },
  // Every slug one workspace has ever used, for its settings page and for the sweep.
  (table) => [index('workspace_slug_history_workspace_idx').on(table.workspaceId)],
)

/**
 * One ingestion of a workspace's reference index (ADR-065): the commit and
 * instant the artifact was produced, and where in the blob store its bytes
 * are. The code and schema artifacts are separate snapshots of the same
 * workspace, so each is kept and served on its own.
 *
 * Two snapshots of identical bytes share one blob object: the hash is the
 * address. This row is what makes the artifact readable, and deleting the
 * workspace takes its provenance with it, but not the object: nothing removes
 * a stored artifact yet (issue #106). A sweep must treat this table's
 * `artifact_hash` as referenced as well as `attachments.sha256`.
 */
export const referenceSnapshots = pgTable(
  'reference_snapshots',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** `code` or `schema`; the artifact's own reader is chosen by it. */
    kind: text('kind').notNull(),
    /** The commit the producer read, which a page shows with the capture time. */
    sourceCommit: text('source_commit').notNull(),
    /** When the producer read the source, not when this row was written. */
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
    /** Lower-case hex SHA-256 of the artifact's bytes. */
    artifactHash: text('artifact_hash').notNull(),
    artifactSize: integer('artifact_size').notNull(),
    /** The artifact's own format version, so a reader dispatches before parsing. */
    artifactVersion: integer('artifact_version').notNull(),
    /** Symbols in a code artifact; 0 in a schema artifact. */
    symbolCount: integer('symbol_count').notNull().default(0),
    /** Tables in a schema artifact; 0 in a code artifact. */
    tableCount: integer('table_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    check('reference_snapshots_kind', sql`${table.kind} IN ('code', 'schema')`),
    check(
      'reference_snapshots_sizes',
      sql`${table.artifactSize} >= 0 AND ${table.artifactVersion} >= 1 AND ${table.symbolCount} >= 0 AND ${table.tableCount} >= 0`,
    ),
    unique('reference_snapshots_source_key').on(
      table.workspaceId,
      table.kind,
      table.sourceCommit,
      table.capturedAt,
    ),
    index('reference_snapshots_latest_idx').on(table.workspaceId, table.kind, table.capturedAt),
  ],
)

export const collections = pgTable(
  'collections',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    /**
     * What this collection publishes to the web (ADR-023).
     *
     * Three columns rather than one document, because the address has to be
     * unique across the instance and a unique index is the only thing that can
     * promise that. `public_site_slug` survives an unpublish — the switch is
     * `public_enabled` — so a site taken down keeps its address and nobody else
     * can claim it while it is off.
     */
    publicEnabled: boolean('public_enabled').notNull().default(false),
    publicSiteSlug: text('public_site_slug'),
    /**
     * The page the site's home shows; null means an index of the collection.
     * Deleting that document clears the setting rather than the site, so the
     * home falls back to the index instead of naming a page that is gone.
     */
    publicHomeDocumentId: text('public_home_document_id').references(
      // The annotation is what stops the two tables' types chasing each other:
      // `documents` already references `collections`, so without it Drizzle
      // infers each table from the other and gives up on both.
      (): AnyPgColumn => documents.id,
      { onDelete: 'set null' },
    ),
  },
  (table) => [
    unique('collections_workspace_id_slug_key').on(table.workspaceId, table.slug),
    unique('collections_public_site_slug_key').on(table.publicSiteSlug),
  ],
)

/**
 * An address a public page used to answer at (ADR-035).
 *
 * A public URL carries the collection's slug and the document's current title,
 * so a rename or a move changes it; a row here is what keeps the old address
 * working, as a `301` to wherever the document lives now. The row never says
 * where a document *is* — only where it *was* — so it cannot become a second,
 * stale opinion about a page's address.
 */
export const publicRedirects = pgTable(
  'public_redirects',
  {
    id: text('id').primaryKey(),
    siteSlug: text('site_slug').notNull(),
    /** The path under the site, with no leading slash: `guides/old-name`. */
    path: text('path').notNull(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // One row per address: a document renamed back and forth keeps one entry
    // per address, pointing wherever that address leads today.
    unique('public_redirects_site_slug_path_key').on(table.siteSlug, table.path),
    index('public_redirects_document_idx').on(table.documentId),
  ],
)

export const documents = pgTable(
  'documents',
  {
    id: text('id').primaryKey(),
    /**
     * The short public handle a readable URL carries (ADR-035): ten Crockford
     * base-32 characters, unique across the instance rather than within a
     * workspace, so a key resolves without one and keeps resolving if the
     * document is moved. Assigned at creation and never changed; the UUID
     * remains the primary key.
     */
    shortId: text('short_id').notNull(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    collectionId: text('collection_id').references(() => collections.id, { onDelete: 'set null' }),
    /**
     * The document this one nests under. The foreign key is what stops a
     * PATCH writing a parent that does not exist: an unresolvable parent
     * makes every later scope-chain walk fail, including the PATCH that would
     * undo it (ADR-012). Deleting a parent lifts its children to the
     * collection root rather than deleting them with it.
     */
    parentId: text('parent_id'),
    slug: text('slug').notNull(),
    path: text('path').notNull(),
    title: text('title').notNull(),
    status: text('status').notNull(),
    templateId: text('template_id'),
    templateVersion: integer('template_version'),
    /** The revision this document was last published at (ADR-015). */
    headRevision: text('head_revision'),
    /**
     * Where it goes among its siblings (ADR-049): siblings are ordered by
     * `(sort_key, created_at, id)`, nulls last. The sync job projects a
     * sourced collection's order onto it (ADR-061); null for the rest.
     */
    sortKey: integer('sort_key'),
    /**
     * Who created it and who last published, restored, renamed or moved it
     * (ADR-053). Null for rows that predate the columns and never guessed
     * afterwards: "mine" is an id, not an email match.
     */
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
    updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('documents_workspace_id_path_key').on(table.workspaceId, table.path),
    unique('documents_short_id_key').on(table.shortId),
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: 'documents_parent_id_fk',
    }).onDelete('set null'),
    // A page of siblings, in their order, from where the last page ended
    // (migration 0015, which databases migrated from main already have).
    index('documents_children_idx').on(
      table.workspaceId,
      table.collectionId,
      table.parentId,
      table.createdAt,
      table.id,
    ),
    // How many a parent has, for every row of a page at once.
    index('documents_parent_id_idx').on(table.parentId),
  ],
)

/** One row per document. `draft_version` increments on every accepted write (ADR-021). */
export const drafts = pgTable('drafts', {
  documentId: text('document_id')
    .primaryKey()
    .references(() => documents.id, { onDelete: 'cascade' }),
  draftVersion: integer('draft_version').notNull().default(0),
  baseRevision: text('base_revision'),
  ast: jsonb('ast').notNull().default({}),
  /**
   * Who wrote what is waiting in the draft (`packages/markdown`'s `Authorship`), kept beside
   * the tree (migration 0014) and cleared whenever the draft is moved onto a new base,
   * because from then it says what is published. Versioned, and null for a draft that has
   * none.
   */
  authorship: jsonb('authorship'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

/**
 * One row per document. Acquire/heartbeat/release/takeover all operate on
 * this table exactly as validated by research R5 (see infrastructure/repositories/lock-repository.ts).
 */
export const documentLocks = pgTable('document_locks', {
  documentId: text('document_id')
    .primaryKey()
    .references(() => documents.id, { onDelete: 'cascade' }),
  holderUserId: text('holder_user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  /**
   * The session holding the lock. Revoking a session releases its locks with
   * it: a signed-out or rotated session cannot heartbeat, so without the
   * cascade its lock would sit there for a full TTL blocking everybody else
   * (ADR-021).
   */
  holderSessionId: text('holder_session_id')
    .notNull()
    .references(() => sessions.id, { onDelete: 'cascade' }),
  acquiredAt: timestamp('acquired_at', { withTimezone: true }).notNull(),
  lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }).notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

export const revisionsIndex = pgTable(
  'revisions_index',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    revision: text('revision').notNull(),
    authorName: text('author_name').notNull(),
    authorEmail: text('author_email').notNull(),
    /** The publisher's id (ADR-053); null for a revision recorded before the column existed. */
    authorUserId: text('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    timestamp: timestamp('timestamp', { withTimezone: true }).notNull(),
    summary: text('summary').notNull(),
    changeNote: text('change_note'),
    /** The external source revision this revision replays (ADR-061); null for a native one. */
    sourceRevision: text('source_revision'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    // History is read newest first, one document at a time (ADR-014).
    index('revisions_index_document_idx').on(table.documentId, table.timestamp),
    // A publish writes to the content store first and records here second, so
    // a retried publish must find its own row rather than add another
    // (ADR-015).
    unique('revisions_index_document_id_revision_key').on(table.documentId, table.revision),
    // A replay that was interrupted asks which source revisions it already
    // recorded (ADR-061); only replayed revisions carry one.
    index('revisions_index_source_revision_idx')
      .on(table.workspaceId, table.sourceRevision)
      .where(sql`${table.sourceRevision} IS NOT NULL`),
  ],
)

/**
 * Where a sourced workspace reads from (ADR-061, "A source is configured on a
 * workspace"). A row is what makes a workspace sourced: the workspace's
 * origin is read from it, and its sync job is then the workspace's only
 * writer.
 *
 * The credential is a user name and the *name* of a product secret (ADR-034),
 * never the secret. `collections` is a versioned document,
 * `{ version, collections: [{ collectionId, path }] }`, so a later release can
 * read it (ADR-033).
 */
export const workspaceSources = pgTable(
  'workspace_sources',
  {
    workspaceId: text('workspace_id')
      .primaryKey()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    remote: text('remote').notNull(),
    branch: text('branch').notNull(),
    collections: jsonb('collections').notNull(),
    history: text('history').notNull(),
    commitMessages: text('commit_messages').notNull(),
    /** Which workspace of a manifest that describes several it reads; null for the workspace's own slug. */
    manifestEntry: text('manifest_entry'),
    /** Where the manifest is read from; null for `.quill/workspace.yaml`. */
    manifestPath: text('manifest_path'),
    credentialUsername: text('credential_username'),
    credentialSecret: text('credential_secret'),
    /** `forge` or `text`: where a link to a repository file the source does not hold goes. */
    outsideLinks: text('outside_links').notNull().default('forge'),
    /** The forge's address for a file at a commit (`{commit}`, `{path}`); null for the remote's host's own. */
    viewTemplate: text('view_template'),
    /** The name of the secret its push webhook is signed with; null for no webhook. */
    webhookSecret: text('webhook_secret'),
    configuredBy: text('configured_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    /**
     * When the workspace stopped reading from this source; null while it reads.
     * The row is kept, so its stored links still resolve (ADR-061, amendment of 11 November 2026).
     */
    disconnectedAt: timestamp('disconnected_at', { withTimezone: true }),
  },
  (table) => [
    check('workspace_sources_history_check', sql`${table.history} IN ('full', 'head')`),
    check(
      'workspace_sources_commit_messages_check',
      sql`${table.commitMessages} IN ('subject', 'none')`,
    ),
    check('workspace_sources_outside_links_check', sql`${table.outsideLinks} IN ('forge', 'text')`),
    // A user name with no secret, or a secret with no user name, is no credential.
    check(
      'workspace_sources_credential_check',
      sql`(${table.credentialUsername} IS NULL) = (${table.credentialSecret} IS NULL)`,
    ),
  ],
)

/**
 * The path map of a sourced workspace (ADR-061, "Identity without front
 * matter"): each path its source has had under the manifest's paths, and the
 * document id minted the first time the sync job saw it. Written only by the
 * sync job, in the transaction that records the revision that changed it.
 */
export const sourcePathMap = pgTable(
  'source_path_map',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    /** When the file left the source; null while it is there. */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** The `order` its front matter gave when last read, which its sort key is projected from. */
    frontMatterOrder: integer('front_matter_order'),
    /** The lines its stamped id adds in front of the file's text; null until a sync records it. */
    lineOffset: integer('line_offset'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.path] }),
    // A document is at one path at a time.
    unique('source_path_map_document_id_key').on(table.documentId),
  ],
)

/**
 * How far each sourced workspace has synced from its source, and what stopped
 * its last attempt (ADR-061, "A failed sync never empties a workspace"). The
 * source's admin page reads it.
 */
export const sourceSyncState = pgTable('source_sync_state', {
  workspaceId: text('workspace_id')
    .primaryKey()
    .references(() => workspaces.id, { onDelete: 'cascade' }),
  lastSyncedRevision: text('last_synced_revision'),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }).notNull(),
  /** `{ version, reason, message, revision }`, or null when the last attempt finished. */
  failure: jsonb('failure'),
  /** `{ version, files: [{ path, revision, reason }] }`: the files not stored. */
  refused: jsonb('refused').notNull(),
  /**
   * `{ version, origin, fingerprint, collectionIds, unknownKeys }`: the layout
   * the tree was last placed by. Null before it was recorded, which re-plans
   * the tree once.
   */
  layout: jsonb('layout'),
  /**
   * `{ version, links: [{ path, url, revision }] }`: the relative links that
   * lead nowhere in the repository. Null when no sync has checked them since
   * the documents last changed, which checks every document.
   */
  brokenLinks: jsonb('broken_links'),
  /** The key of the failure the workspace's administrators were last told about. */
  failureNotified: text('failure_notified'),
})

/**
 * The push webhook deliveries each sourced workspace has accepted (ADR-061,
 * "Freshness"), by the forge's delivery id, so a retried delivery asks for
 * one sync. Kept a week, then swept.
 */
export const sourceWebhookDeliveries = pgTable(
  'source_webhook_deliveries',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    deliveryId: text('delivery_id').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.deliveryId] }),
    // The week's sweep walks by age.
    index('source_webhook_deliveries_received_idx').on(table.receivedAt),
  ],
)

/**
 * One rendered body, addressed by what it was rendered from (ADR-031).
 *
 * The key is the hash of the render input — the Markdown and the titles of the
 * documents it links to — and the render version, so a publish and a rename
 * each produce a new row and the old one simply stops being read.
 * `document_id` records which document first produced the entry and is never
 * read to decide what an entry means: two documents with the same input share
 * the row. `stale` is no longer written or read, because nothing invalidates
 * any more; the column goes in the contract step after this release (ADR-033).
 */
export const renderCache = pgTable(
  'render_cache',
  {
    key: text('key').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    contentHash: text('content_hash').notNull(),
    renderVersion: integer('render_version').notNull(),
    content: jsonb('content').notNull(),
    stale: boolean('stale').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull(),
  },
  // Rename invalidation marks every entry of a set of documents at once.
  (table) => [index('render_cache_document_idx').on(table.documentId)],
)

/** What each document points at, so backlinks and the broken-link signal are a lookup (ADR-031). */
export const documentLinks = pgTable(
  'document_links',
  {
    id: text('id').primaryKey(),
    sourceDocumentId: text('source_document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    /** Null when the link names no document, or names one that does not exist. */
    targetDocumentId: text('target_document_id').references(() => documents.id, {
      onDelete: 'set null',
    }),
    url: text('url').notNull(),
    text: text('text').notNull(),
    kind: text('kind').notNull(),
  },
  (table) => [
    index('document_links_source_idx').on(table.sourceDocumentId),
    // Backlinks, and the documents a rename must mark for re-render.
    index('document_links_target_idx').on(table.targetDocumentId),
    // "Which documents show this attachment?", which every delete asks and
    // which would otherwise scan every link in the instance.
    index('document_links_url_idx').on(table.url),
  ],
)

/**
 * A token mapped to a grant (plan section 14; ADR-011).
 *
 * Only `token_hash` is ever stored, so a database read yields nothing a
 * browser can replay, and it is unique because the hash is how a presented
 * token is looked up. `scope` is `document` or `subtree` — what the link
 * reaches below `document_id` — which is why the link is not simply a row in
 * `grants`: a grant at a document is inherited by everything under it, and a
 * document-scoped link must not be.
 *
 * `scope_kind`, `scope_id` and `password_hash` are the placeholder columns
 * the first migration shipped before share links were built. They are no
 * longer written or read; they go in the contract step after this release,
 * exactly as `render_cache.stale` does (ADR-033). A link's optional password
 * arrives with the comment and edit roles in M7 and will use a fresh column
 * hashed by the current password scheme.
 */
export const shareLinks = pgTable(
  'share_links',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    role: text('role').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    /** Stamped on every use, so "when was this last followed" costs no audit scan. */
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    scopeKind: text('scope_kind'),
    scopeId: text('scope_id'),
    passwordHash: text('password_hash'),
  },
  // Listing the links on a document is what the share dialog opens with.
  (table) => [index('share_links_document_idx').on(table.documentId)],
)

export const commentThreads = pgTable('comment_threads', {
  id: text('id').primaryKey(),
  documentId: text('document_id')
    .notNull()
    .references(() => documents.id, { onDelete: 'cascade' }),
  selector: jsonb('selector').notNull(),
  revisionHash: text('revision_hash'),
  status: text('status').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

export const comments = pgTable('comments', {
  id: text('id').primaryKey(),
  threadId: text('thread_id')
    .notNull()
    .references(() => commentThreads.id, { onDelete: 'cascade' }),
  authorId: text('author_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  editedAt: timestamp('edited_at', { withTimezone: true }),
})

/**
 * Secrets entered in the product, under envelope encryption (ADR-034).
 *
 * `ciphertext` is the value sealed with a data key of its own, and
 * `wrapped_key` is that data key sealed with the instance's master key, which
 * is never in this database. Rotating the master key rewrites `wrapped_key`
 * and `key_id` and never touches `ciphertext`, so a rotation costs the same
 * whatever the secrets are. The name is the primary key because a settings
 * file refers to a secret by name and by nothing else.
 */
export const secrets = pgTable(
  'secrets',
  {
    name: text('name').primaryKey(),
    ciphertext: text('ciphertext').notNull(),
    wrappedKey: text('wrapped_key').notNull(),
    /** Which master key wrapped it, so an older one can still be unwrapped. */
    keyId: text('key_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    /** Set when an administrator replaced the value. */
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    /** Set when a master-key rotation re-wrapped the data key. */
    rewrappedAt: timestamp('rewrapped_at', { withTimezone: true }),
  },
  (table) => [
    // A rotation asks for the secrets not yet on the current key, and walks
    // them in `(created_at, name)` order; both are index scans rather than a
    // sort of the whole table.
    index('secrets_key_id_idx').on(table.keyId),
    index('secrets_created_at_name_idx').on(table.createdAt, table.name),
  ],
)

export const auditEvents = pgTable('audit_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  targetType: text('target_type').notNull(),
  targetId: text('target_id').notNull(),
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
})

/** Written in the same transaction as the change it reports (plan §22). */
export const outboxEvents = pgTable('outbox_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  availableAt: timestamp('available_at', { withTimezone: true }).notNull(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  /**
   * Set when an event has failed too many times to be worth retrying
   * (`MAX_OUTBOX_ATTEMPTS`). A dead-lettered event is never claimed again and
   * keeps its last error, so a backlog of failures is a query rather than a
   * log nobody reads.
   */
  deadLetteredAt: timestamp('dead_lettered_at', { withTimezone: true }),
})

/**
 * A `tsvector`, which Postgres has and Drizzle does not name.
 *
 * Declared here rather than reached for with raw SQL at every use so the
 * generated column below, the GIN index on it, and the query that reads it
 * all agree on one type.
 */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'tsvector'
  },
})

/**
 * The search index (ADR-010, plan §15): one row per published document,
 * derived from its published Markdown and rebuildable from the content store
 * by `quill reindex`, which is what makes it an index and not a system of
 * record (ADR-034).
 *
 * `document_id` is both the primary key and a cascading foreign key, which is
 * how a deleted document leaves the index: there is no `DocumentDeleted`
 * event to consume, and adding one to do what the database already does on
 * the same transaction would be a second, slower way to be wrong.
 *
 * The weighted columns are ADR-010's: the title is weight A, with the
 * document's other names (`aliases`, one a line) beside it, the
 * headings B, the body C, combined into one stored `tsvector` so the GIN
 * index covers all three and a query ranks across them in one pass. Weighting
 * happens in the generated expression rather than in the query, because a
 * generated column is recomputed by Postgres on every write and can never
 * fall out of step with the text it was built from. `headings` holds each
 * heading repeated by its depth weight (`headingWeight`), which is how the
 * per-heading weighting `IndexableHeading` carries reaches a `tsvector` that
 * only has one weight letter for the whole column.
 *
 * `revision` and `index_version` record what the row was derived from
 * (ADR-034), so a partial rebuild is always safe and a later projection
 * version can be told from this one.
 */
export const documentSearch = pgTable(
  'document_search',
  {
    documentId: text('document_id')
      .primaryKey()
      .references(() => documents.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    collectionId: text('collection_id').references(() => collections.id, { onDelete: 'set null' }),
    path: text('path').notNull(),
    title: text('title').notNull(),
    /**
     * The other names the document is known by, one a line, as written: weight
     * A with the title, so a search for a synonym finds the page. Empty for a
     * row projected before index version 4.
     */
    aliases: text('aliases').notNull().default(''),
    /** Each heading repeated by its depth weight, so an `h1` outranks an `h6` within weight B. */
    headings: text('headings').notNull(),
    body: text('body').notNull(),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    owners: text('owners')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * Every tag and every ancestor of every tag (`area/billing` yields `area`
     * and `area/billing`), normalised, from `expandTagPaths`: what `tag:` is
     * matched against, so a parent finds its subtree and GIN serves it. `tags`
     * keeps the tags as written, folded, for display.
     */
    tagPaths: text('tag_paths')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * The front-matter keys that are not core fields, as lower-case key to
     * lower-case values (`{"severity": ["high"]}`): what `prop:key=value`
     * asks about, by containment, served by a `jsonb_path_ops` GIN index.
     */
    properties: jsonb('properties')
      .$type<Record<string, readonly string[]>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: text('status').notNull(),
    /**
     * What the document says it is about, in a sentence or two: its
     * `description`, or else its first paragraph (ADR-058). Shown under its
     * title in a child pages list; null for a row projected before it existed.
     */
    summary: text('summary'),
    /** The document's own icon from its front matter, an emoji (ADR-058). */
    icon: text('icon'),
    /**
     * The author's lifecycle from front matter `status` (`in-review`,
     * `verified`, `deprecated`); null when unset, or for a row projected
     * before it existed. Only `deprecated` affects ranking today
     * (`RankingProfile.deprecatedPenalty`).
     */
    lifecycle: text('lifecycle'),
    /**
     * For a deprecated document, the reference to what replaced it and the day
     * it was superseded (`YYYY-MM-DD`), from front matter: what a search hit
     * says beside "No longer applies". Null when unset, or for a row projected
     * before they existed.
     */
    supersededBy: text('superseded_by'),
    supersededOn: text('superseded_on'),
    /**
     * The addresses of everyone who has published a revision, lower case: what
     * `by:me`, `by:<address>` and `team:` match exactly, served by GIN.
     */
    contributorEmails: text('contributor_emails')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /**
     * One lower-case line per contributor, name then address, for `by:<part of
     * a name>`. A line each, so a needle (which has no line break in it) cannot
     * run from one person into the next.
     */
    contributorsText: text('contributors_text').notNull().default(''),
    /** The document's own last update, which the recency boost decays from. */
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    /** The revision this row was projected from (ADR-034). Null for a row rebuilt from a workspace with no revision recorded. */
    revision: text('revision'),
    /** `INDEXABLE_DOCUMENT_VERSION` at the time of writing (ADR-033). */
    indexVersion: integer('index_version').notNull().default(1),
    indexedAt: timestamp('indexed_at', { withTimezone: true }).notNull(),
    searchVector: tsvector('search_vector').generatedAlwaysAs(
      sql`setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce("aliases", '')), 'A') || setweight(to_tsvector('english', coalesce("headings", '')), 'B') || setweight(to_tsvector('english', coalesce("body", '')), 'C')`,
    ),
  },
  (table) => [
    index('document_search_vector_idx').using('gin', table.searchVector),
    // Every query is scoped to the workspaces a caller may read (ADR-012).
    index('document_search_workspace_idx').on(table.workspaceId),
    // `collection:` filters, and the rebuild of one collection.
    index('document_search_collection_idx').on(table.collectionId),
    // `tag:` and `owner:` filters are array containment, which GIN answers.
    index('document_search_tags_idx').using('gin', table.tags),
    index('document_search_owners_idx').using('gin', table.owners),
    // `tag:` is containment over the tag and its ancestors.
    index('document_search_tag_paths_idx').using('gin', table.tagPaths),
    // `prop:key=value` is containment over the properties.
    index('document_search_properties_idx').using('gin', table.properties.op('jsonb_path_ops')),
    // `by:me`, `by:<address>` and `team:` are array overlap, which GIN answers.
    index('document_search_contributor_emails_idx').using('gin', table.contributorEmails),
  ],
)

/**
 * One uploaded file, owned by the document it was uploaded to (plan §11,
 * ADR-011 uploads, ADR-034 the blob store as a system of record).
 *
 * The bytes are not here: `sha256` is their address in the blob store, and two
 * attachments that are the same picture share one object. That is why removal
 * is `deleted_at` and never a delete — the row can go without the bytes going
 * with it, which is the only safe order when the bytes may be somebody else's
 * and when a restore is expected to yield every attachment a revision ever
 * referenced.
 *
 * `content_type` is what the server sniffed from the bytes, never what the
 * uploader declared, and is what `GET /api/attachments/:id` serves under.
 *
 * A repository asset (ADR-061) is owned by its workspace's source instead of
 * a document: `document_id` is null and `source_workspace_id` names the
 * source, exactly one of the two is set, and removing the source removes its
 * assets' rows.
 */
export const attachments = pgTable(
  'attachments',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id').references(() => documents.id, { onDelete: 'cascade' }),
    sourceWorkspaceId: text('source_workspace_id').references(() => workspaceSources.workspaceId, {
      onDelete: 'cascade',
    }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    /** Null once the uploader's account is gone: the attachment is the document's, not theirs. */
    uploadedBy: text('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    filename: text('filename').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    /** Rises with each revision (ADR-043); the compare-and-set a save names. */
    version: integer('version').notNull().default(1),
    /** A drawing's words, for search (ADR-043); null for a file with none. */
    searchText: text('search_text'),
    /** Who saved the current revision, and when; null while it is the upload. */
    revisedBy: text('revised_by').references(() => users.id, { onDelete: 'set null' }),
    revisedAt: timestamp('revised_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('attachments_document_idx').on(table.documentId),
    // Which rows still need an object, for the sweep that will one day collect
    // the objects nothing points at any more.
    index('attachments_sha256_idx').on(table.sha256),
    // A source's asset by its bytes: how one is imported once (ADR-061).
    index('attachments_source_sha256_idx').on(table.sourceWorkspaceId, table.sha256),
    check(
      'attachments_owner_check',
      sql`(${table.documentId} IS NULL) <> (${table.sourceWorkspaceId} IS NULL)`,
    ),
  ],
)

/**
 * Which attachment each of a sourced workspace's repository assets holds at
 * the head (ADR-061, "Repository assets"), by its path in the repository.
 * `file_id` is the source's own id for the file's contents, so the sync job
 * reads a file again only when it changed. Written only by the sync job.
 */
export const sourceAssets = pgTable(
  'source_assets',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaceSources.workspaceId, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    attachmentId: text('attachment_id')
      .notNull()
      .references(() => attachments.id, { onDelete: 'cascade' }),
    fileId: text('file_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.path] })],
)

/**
 * Every attachment each asset path of a sourced workspace has held at a
 * synced revision (ADR-061). Kept for good, as the store's history is: with
 * `source_image_references` it says who may see an asset that only an older
 * revision shows.
 */
export const sourceAssetHolders = pgTable(
  'source_asset_holders',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaceSources.workspaceId, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    attachmentId: text('attachment_id')
      .notNull()
      .references(() => attachments.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.path, table.attachmentId] }),
    index('source_asset_holders_attachment_idx').on(table.attachmentId),
  ],
)

/** Every repository path a sourced document's relative images have pointed at, at any synced revision. */
export const sourceImageReferences = pgTable(
  'source_image_references',
  {
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaceSources.workspaceId, { onDelete: 'cascade' }),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
  },
  (table) => [primaryKey({ columns: [table.workspaceId, table.path, table.documentId] })],
)

/**
 * An attachment's history (ADR-043): each state a revision replaced, by the
 * version it was. The current state is the `attachments` row; the bytes of
 * every state stay in the blob store, which is a system of record (ADR-034),
 * so a revision is never lost, only superseded.
 */
export const attachmentRevisions = pgTable(
  'attachment_revisions',
  {
    attachmentId: text('attachment_id')
      .notNull()
      .references(() => attachments.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    /** Who saved this state; null once their account is gone. */
    savedBy: text('saved_by').references(() => users.id, { onDelete: 'set null' }),
    /** When this state was saved. */
    savedAt: timestamp('saved_at', { withTimezone: true }).notNull(),
    /** When a revision replaced it. */
    replacedAt: timestamp('replaced_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.attachmentId, table.version] }),
    // Objects a revision still points at, for the same sweep as above.
    index('attachment_revisions_sha256_idx').on(table.sha256),
  ],
)

/**
 * A person's own preferences (ADR-034: per-person data lives here): one
 * versioned document per person, read through the application's versioned
 * reader (ADR-033) rather than mapped to columns, so adding a preference is
 * adding an optional field and never a migration. Goes with the person.
 */
export const personPreferences = pgTable('person_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  document: jsonb('document').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

/**
 * Stored link previews (ADR-042): snapshots of other people's pages, shared
 * across the instance in the `public` scope and kept private to an audience
 * in any other, keyed by the normalised URL.
 *
 * The preview itself is a versioned document read through the application's
 * versioned reader (ADR-033), so a row written by another release is
 * refetched rather than misread. It is derived data: every row can be thrown
 * away and will be fetched again when next asked for, which is why nothing
 * here references another table and no row is ever migrated.
 *
 * `requested_at` marks a fetch as wanted or running, and is the lock that
 * makes two readers queue one fetch. `retry_after` is how a dead link is not
 * asked for on every read. A row that holds a preview keeps it through a
 * failed refresh.
 */
/** Where a stored preview keeps the hash of its picture; also what the indexes below are on. */
export const THUMBNAIL_HASH = sql`(${sql.raw('document')}->'thumbnail'->>'hash')`
export const FAVICON_HASH = sql`(${sql.raw('document')}->'favicon'->>'hash')`

export const linkPreviews = pgTable(
  'link_previews',
  {
    scope: text('scope').notNull(),
    key: text('key').notNull(),
    state: text('state').notNull(),
    document: jsonb('document'),
    failure: text('failure'),
    fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }),
    retryAfter: timestamp('retry_after', { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.scope, table.key] }),
    // Which stored previews show a given picture: the question the image route asks
    // before it serves a hash, so it must not be a scan.
    index('link_previews_thumbnail_idx').on(THUMBNAIL_HASH),
    index('link_previews_favicon_idx').on(FAVICON_HASH),
  ],
)

/**
 * A request for other people's eyes on a draft (ADR-052). `draft_version` is
 * the draft the request was made about: the draft is stale when its version
 * has moved on, which needs no write. A request is *active* until `closed_at`
 * is set (withdrawn, superseded or published), and at most one is active per
 * document. Statuses are plain text so they can grow without a migration.
 */
export const reviewRequests = pgTable(
  'review_requests',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    requestedBy: text('requested_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    draftVersion: integer('draft_version').notNull(),
    message: text('message'),
    status: text('status').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (table) => [
    // One active request per document, enforced where it cannot be raced.
    uniqueIndex('review_requests_one_active_idx')
      .on(table.documentId)
      .where(sql`${table.closedAt} IS NULL`),
    index('review_requests_document_idx').on(table.documentId, table.createdAt),
    // "My requests that have been answered" is what home reads.
    index('review_requests_requested_by_idx').on(table.requestedBy),
  ],
)

/**
 * One person or group asked to review a request. A group is answered by any
 * one member, so `decided_by` names the member who did. `principal_id` is a
 * user or group id by `principal_kind`, with no foreign key because it points
 * at two tables; a removed user or group simply stops matching anyone.
 */
export const reviewAssignments = pgTable(
  'review_assignments',
  {
    id: text('id').primaryKey(),
    requestId: text('request_id')
      .notNull()
      .references(() => reviewRequests.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    principalKind: text('principal_kind').notNull(),
    principalId: text('principal_id').notNull(),
    state: text('state').notNull(),
    decidedBy: text('decided_by').references(() => users.id, { onDelete: 'set null' }),
    comment: text('comment'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    unique('review_assignments_request_principal_key').on(
      table.requestId,
      table.principalKind,
      table.principalId,
    ),
    // Finding what is waiting on a person starts from the principal.
    index('review_assignments_principal_idx').on(table.principalKind, table.principalId),
  ],
)

/**
 * What a person has opened (ADR-053): their own record, one row per person and
 * document, read only by that person and kept 90 days. `workspace_id` is where
 * the document was when it was opened, so a workspace's engagement is one
 * grouped read of the person's rows. Goes with the person and with the document.
 */
export const documentViews = pgTable(
  'document_views',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }).notNull(),
    views: integer('views').notNull().default(1),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.documentId] }),
    // Everything the home asks is "this person's, newest first".
    index('document_views_user_recent_idx').on(table.userId, table.lastViewedAt.desc()),
    // The 90-day cleanup walks by age across everybody.
    index('document_views_last_viewed_idx').on(table.lastViewedAt),
  ],
)

/**
 * In-app notifications (ADR-053): one person's own row about a review request
 * they were asked to look at, or asked someone to look at, or about a
 * workspace whose source stopped syncing (ADR-061). Read only by the
 * recipient and kept 90 days. `kind` is plain text so it can grow without a
 * migration. The unique key is what makes an outbox event idempotent: a
 * redelivered event finds its rows and writes none. A review's row is keyed
 * by its request, a workspace's by its `occurrence`. `actor_user_id` is null
 * once that person has gone; the row goes with its recipient, its document,
 * its request and its workspace.
 */
export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey(),
    recipientUserId: text('recipient_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    documentId: text('document_id').references(() => documents.id, { onDelete: 'cascade' }),
    requestId: text('request_id').references(() => reviewRequests.id, { onDelete: 'cascade' }),
    actorUserId: text('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    workspaceId: text('workspace_id').references(() => workspaces.id, { onDelete: 'cascade' }),
    /** A workspace's row: which failure it is about, so it is written once. */
    occurrence: text('occurrence'),
    /** A workspace's row: `{ version, reason, revision }`, the failure as it was told. */
    detail: jsonb('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (table) => [
    unique('notifications_event_key')
      .on(table.requestId, table.recipientUserId, table.kind, table.actorUserId, table.occurrence)
      .nullsNotDistinct(),
    // A row is about a review request and its document, or about a workspace.
    check(
      'notifications_subject_check',
      sql`(${table.requestId} IS NOT NULL AND ${table.documentId} IS NOT NULL) OR (${table.workspaceId} IS NOT NULL AND ${table.occurrence} IS NOT NULL)`,
    ),
    // The list is "this person's, newest first".
    index('notifications_recipient_recent_idx').on(table.recipientUserId, table.createdAt.desc()),
    // The 90-day cleanup walks by age across everybody.
    index('notifications_created_idx').on(table.createdAt),
  ],
)
