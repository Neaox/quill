export type {
  CollectionId,
  DocumentId,
  GroupId,
  InstanceId,
  RevisionId,
  ShareLinkId,
  ShortId,
  UnitId,
  UserId,
  WorkspaceId,
} from './ids.ts'
export {
  collectionId,
  documentId,
  groupId,
  instanceId,
  isShortId,
  isUuid,
  revisionId,
  shareLinkId,
  shortId,
  unitId,
  userId,
  workspaceId,
} from './ids.ts'

export {
  canonicalShortId,
  SHORT_ID_ALPHABET,
  SHORT_ID_BYTES,
  SHORT_ID_LENGTH,
  shortIdFrom,
} from './short-id.ts'

export { MAX_SLUG_LENGTH, slugify } from './slug.ts'

export type { SearchSuggestion } from './suggestion-ranking.ts'
export { compareCodePoints, rankSuggestions, suggestion } from './suggestion-ranking.ts'

export type { Result } from './result.ts'
export { err, ok } from './result.ts'

export type { DocumentStatus } from './document-status.ts'
export { DOCUMENT_STATUSES, isDocumentStatus } from './document-status.ts'

export type { Role } from './roles.ts'
export {
  ROLES,
  canArrange,
  canComment,
  canEdit,
  canManage,
  canOwn,
  canPublish,
  canView,
  roleAtLeast,
} from './roles.ts'

export type { AssignmentState, ReviewDecision, ReviewerKind, ReviewStatus } from './review.ts'
export {
  ASSIGNMENT_STATES,
  REVIEW_STATUSES,
  assignmentStateFor,
  deriveReviewStatus,
  isActiveReviewStatus,
} from './review.ts'

export type { Instance } from './tenancy/instance.ts'
export type { OrganisationalUnit } from './tenancy/organisational-unit.ts'
export type { Workspace } from './tenancy/workspace.ts'
export type { WorkspaceOrigin } from './tenancy/workspace-origin.ts'
export {
  DISCONNECTED_ORIGIN,
  hasSourceRecord,
  NATIVE_ORIGIN,
  SOURCED_ORIGIN,
} from './tenancy/workspace-origin.ts'
export type {
  SourceCollectionOrder,
  SourceCommitMessageSetting,
  SourceHistorySetting,
  SourceRemoteOptions,
} from './tenancy/workspace-source.ts'
export {
  MAX_SOURCE_BRANCH_LENGTH,
  MAX_SOURCE_MANIFEST_ENTRY_LENGTH,
  MAX_SOURCE_PATH_LENGTH,
  MAX_SOURCE_REMOTE_LENGTH,
  MAX_SOURCE_USERNAME_LENGTH,
  SOURCE_COLLECTION_ORDERS,
  SOURCE_COMMIT_MESSAGE_SETTINGS,
  SOURCE_HISTORY_SETTINGS,
  checkSourceBranch,
  checkSourceManifestEntry,
  checkSourceManifestPath,
  checkSourcePath,
  checkSourcePattern,
  checkSourceRemote,
  checkSourceUsername,
  isSourceGlob,
  sourcePatternMatcher,
  sourcePatternPrefix,
} from './tenancy/workspace-source.ts'
export type { SourceOutsideLinkSetting } from './tenancy/forge-links.ts'
export {
  MAX_FORGE_VIEW_TEMPLATE_LENGTH,
  SOURCE_OUTSIDE_LINK_SETTINGS,
  checkForgeViewTemplate,
  defaultForgeViewTemplate,
  forgeViewUrl,
} from './tenancy/forge-links.ts'
export type { Collection } from './tenancy/collection.ts'
export type { Document } from './tenancy/document.ts'
export type { Group } from './tenancy/group.ts'
export type { User } from './tenancy/user.ts'

export type {
  GroupPrincipal,
  Principal,
  PublicPrincipal,
  ShareLinkPrincipal,
  UserPrincipal,
} from './permissions/principal.ts'
export {
  PUBLIC_PRINCIPAL,
  groupPrincipal,
  principalKey,
  shareLinkPrincipal,
  userPrincipal,
} from './permissions/principal.ts'

export type {
  CollectionScope,
  DocumentScope,
  InstanceScope,
  Scope,
  ScopeKind,
  UnitScope,
  WorkspaceScope,
} from './permissions/scope.ts'
export {
  INSTANCE_SCOPE,
  SCOPE_KINDS,
  collectionScope,
  documentScope,
  scopeKey,
  scopeSpecificity,
  unitScope,
  workspaceScope,
} from './permissions/scope.ts'

export type { Capabilities } from './permissions/capabilities.ts'
export {
  NO_CAPABILITIES,
  capabilitiesForRole,
  isTakenByOrigin,
  narrowByOrigin,
} from './permissions/capabilities.ts'

export type { Grant, GrantEffect, GrantViolation } from './permissions/grant.ts'
export { GRANT_EFFECTS, validateGrant } from './permissions/grant.ts'

export type { CombinedPermission, Contribution } from './permissions/combine.ts'
export { combineContributions } from './permissions/combine.ts'

export type { ScopeChain, ScopeChainFailure, ScopeChainInput } from './permissions/scope-chain.ts'
export {
  buildDocumentAncestorChain,
  buildScopeChain,
  buildUnitChain,
} from './permissions/scope-chain.ts'

export type {
  ShareLink,
  ShareLinkRole,
  ShareLinkScope,
  ShareLinkState,
} from './permissions/share-link.ts'
export {
  SHARE_LINK_ROLES,
  SHARE_LINK_SCOPES,
  isShareLinkRole,
  isShareLinkScope,
  shareLinkCovers,
  shareLinkGrants,
  shareLinkState,
} from './permissions/share-link.ts'

export type { RequestIdentity } from './permissions/identities.ts'
export { principalIdentities } from './permissions/identities.ts'

export type { EffectivePermission, ResolvePermissionInput } from './permissions/resolve.ts'
export { NO_PERMISSION, resolvePermission } from './permissions/resolve.ts'

export type {
  CollectionNode,
  EffectivePermissionRow,
  MaterialiseInput,
  WorkspaceTree,
} from './permissions/materialise.ts'
export { materialiseEffectivePermissions } from './permissions/materialise.ts'

export type { DocumentFacts, PublicDocumentFacts, PublicLifecycle } from './document-facts.ts'
export {
  calendarDate,
  describeInterval,
  documentFacts,
  isReviewInterval,
  nextReviewDue,
  publicDocumentFacts,
  reviewDueAt,
  statusLabel,
  tagQuery,
  verificationLapsed,
} from './document-facts.ts'
export type { DocumentLifecycle, LifecycleState, ReviewFreshness } from './document-lifecycle.ts'
export {
  DEPRECATED_CANNOT_BE_VERIFIED,
  LEGACY_STATUSES,
  LIFECYCLE_STATES,
  REVIEW_DUE_SOON_DAYS,
  canMoveLifecycle,
  isLifecycleState,
  lifecycleLabel,
  reviewFreshness,
  weekdayDate,
} from './document-lifecycle.ts'
export { MAX_URL_LENGTH, normaliseUrl } from './link-preview/normalise-url.ts'
export {
  FILE_KINDS,
  FILE_MEDIA_TYPE_PATTERNS,
  fileKindOf,
  fileMeta,
  fileTypeLabel,
  formatFileSize,
} from './link-preview/file-kind.ts'
export type { FileKind } from './link-preview/file-kind.ts'
export {
  internalDocumentAddress,
  internalReference,
  isInternalAddress,
} from './link-preview/internal-address.ts'
export {
  CODE_SNIPPET_MAX_LINES,
  CODE_SNIPPET_MAX_LINE_LENGTH,
  LINK_PREVIEW_FAILURES,
  LINK_PREVIEW_KINDS,
  LINK_PREVIEW_LAYERS,
  PREVIEW_TONES,
} from './link-preview/link-preview.ts'
export type {
  LinkPreview,
  LinkPreviewFailure,
  LinkPreviewKind,
  LinkPreviewLayer,
  PreviewCode,
  PreviewEmbed,
  PreviewFile,
  PreviewImage,
  PreviewStatus,
  PreviewTone,
} from './link-preview/link-preview.ts'
export {
  DEFAULT_LINK_PREVIEW_POLICY,
  LINK_PREVIEW_MODES,
  MAX_POLICY_PATTERNS,
  compileLinkPolicy,
  describePatternError,
  parseUrlPattern,
} from './link-preview/link-policy.ts'
export type {
  CompiledLinkPolicy,
  LinkPreviewMode,
  LinkPreviewPolicy,
  PatternError,
  PolicyError,
  UrlPattern,
} from './link-preview/link-policy.ts'
export {
  FAILURE_REMEMBERED_FOR_MS,
  PREVIEW_FRESH_FOR_MS,
  REQUEST_IN_FLIGHT_FOR_MS,
  isStale,
  retryAfter,
} from './link-preview/snapshot.ts'
export type { LinkPreviewRecord, LinkPreviewView } from './link-preview/snapshot.ts'
export {
  CARD_LAYOUTS,
  DEFAULT_CARD_LAYOUT,
  LINK_DISPLAYS,
  ORGANISATION_DEFAULT_DISPLAYS,
  DEFAULT_LINK_DISPLAY,
  UNCHOSEN,
  isBlockDisplay,
  isCardLayout,
  isLinkDisplay,
} from './link-preview/display.ts'
export type {
  CardLayout,
  LinkChoice,
  LinkDisplay,
  OrganisationDefaultDisplay,
} from './link-preview/display.ts'
export {
  EMBED_PROVIDERS,
  EMBED_RATIOS,
  createEmbedRegistry,
  nearestEmbedRatio,
  unknownEmbedProviders,
} from './link-preview/embed-providers.ts'
export type {
  EmbedFrame,
  EmbedMatch,
  EmbedProvider,
  EmbedRatioName,
  EmbedRegistry,
} from './link-preview/embed-providers.ts'
