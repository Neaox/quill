import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv'
import { type Static, Type } from '@sinclair/typebox'

import { BRAND } from '@quill/brand'
import { workspaceId } from '@quill/domain'
import {
  DEFAULT_THEME,
  recommendedLayout,
  ThemeDocumentSchema,
  validateThemeDocument,
} from '@quill/theme'
import type { ThemeDocument } from '@quill/theme'

import { createVersionedReader } from '../use-cases/versioned-reader.ts'
import {
  CustomEmojiSchema,
  duplicateEmojiNames,
  MAX_CUSTOM_EMOJI,
  monochromeNotSvg,
} from './emoji.ts'
import { LayoutSchema } from './layout.ts'
import { LinkPreviewSettingsSchema, linkPatternIssues } from './link-previews.ts'
import { PublicMenuSchema, publicMenuFromNavigation } from './public-menu.ts'
import { duplicateSearchPropertyNames, SearchPropertiesSchema } from './search-properties.ts'
import type { SearchProperty } from './search-properties.ts'

/**
 * The settings documents an administrator edits in the product and the
 * application keeps as versioned YAML files in the content store (ADR-034).
 *
 * Two things make this a file rather than a row. It has history, an author,
 * and a change note for free, because it is written through the same publish
 * path documents are; and it moves to another instance by being copied, which
 * is only safe because a settings file **never carries a secret value**. Where
 * a secret belongs — an OIDC client secret, an SMTP password — the file
 * carries a {@link SecretReference}, and the secret itself lives
 * envelope-encrypted in Postgres under that name.
 *
 * Every document carries a `version` and every reader dispatches on it
 * (ADR-033, rule 17): `parseOrganisationSettings` accepts every version this
 * product has ever written — version 1 through a reader of its own that lifts
 * it to version 2 — and a document from a *newer* release reads as
 * null rather than being guessed at.
 */

/**
 * The version the organisation's settings are written at.
 *
 * Version 2 replaced version 1's flat `publicNavigation` — a label and an
 * address per link — with `publicMenu`, which links documents and collections
 * by id and holds dropdowns (`public-menu.ts`). A version 1 file is still
 * read, through its own reader, and comes back as version 2 with every link
 * kept; it is rewritten as version 2 the next time somebody saves.
 */
export const ORGANISATION_SETTINGS_VERSION = 2

/** The version a workspace's settings are written at. */
export const WORKSPACE_SETTINGS_VERSION = 1

/**
 * The newest version any settings document is written at. A document carrying
 * a higher one was written by a newer release.
 */
export const SETTINGS_VERSION = Math.max(ORGANISATION_SETTINGS_VERSION, WORKSPACE_SETTINGS_VERSION)

/**
 * The content-store workspace settings files live in (ADR-034).
 *
 * It is a workspace to the content store — a bare repository with a history —
 * and to nothing else: it has no row in `workspaces`, so no picker lists it,
 * no grant can name it, and no document route can reach it. A fixed id rather
 * than a generated one because a restore from files alone has to find it.
 */
export const SYSTEM_WORKSPACE_ID = workspaceId('00000000-0000-4000-8000-000000000000')

/** Where in the system workspace each document lives (ADR-034). */
export const ORGANISATION_SETTINGS_PATH = `.${BRAND.slug}/organisation.yaml`

export function workspaceSettingsPath(id: string): string {
  return `.${BRAND.slug}/workspaces/${id}.yaml`
}

/**
 * A secret's name, which is all a settings file ever holds of it: a path-like
 * label such as `oidc/entra/client-secret`. Lower-case so that two
 * administrators cannot create two secrets whose names differ only in case.
 */
export const SECRET_NAME_PATTERN = '^[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*)*$'

export const SecretReferenceSchema = Type.Object(
  { secret: Type.String({ pattern: SECRET_NAME_PATTERN, maxLength: 200 }) },
  { additionalProperties: false },
)

export type SecretReference = Static<typeof SecretReferenceSchema>

/**
 * The organisation's logo, kept in the blob store and referenced by hash.
 *
 * The bytes can now be stored: `BlobStore` is implemented and on
 * `AppDependencies` (filesystem and S3 adapters), and a hash saved here is a
 * `BlobRef.hash` that store can open.
 *
 * TODO(M3): nothing can *upload* or *serve* one yet, and the two remaining
 * pieces are decisions rather than plumbing. A logo belongs to no document,
 * so it cannot go through `POST /api/documents/:id/attachments` or be read
 * back through `GET /api/attachments/:id`, both of which authorise against a
 * document (ADR-012); and the public site renders the mark for anonymous
 * readers, so its route is unauthenticated where every attachment route is
 * not. `image/svg+xml` is also in this schema and is refused by the
 * attachment allowlist (ADR-011), so a logo upload needs either a sanitiser
 * or a narrower media type. The field is in the document now because
 * onboarding's first step is "upload a logo" (ADR-028) and a settings file
 * that gained it later would be a version bump (see ADR-034's consequences
 * on that trade).
 */
const LogoSchema = Type.Object(
  {
    /** Lower-case hex SHA-256, the `BlobRef.hash` the upload returned. */
    hash: Type.String({ pattern: '^[0-9a-f]{64}$' }),
    mediaType: Type.Union([Type.Literal('image/svg+xml'), Type.Literal('image/png')]),
    /** Read out in place of the mark; empty when the mark is decorative. */
    alt: Type.String({ maxLength: 200 }),
  },
  { additionalProperties: false },
)

/**
 * Where a version 1 public navigation link may point: somewhere on this site,
 * or at an absolute http(s) address. Version 1 only, and frozen: it is what a
 * version 1 file was validated with when it was written, so it is what one is
 * read with now. Version 2's menu has its own, stricter pattern
 * (`PUBLIC_MENU_URL_PATTERN`).
 *
 * These links are rendered into the public site's header for every anonymous
 * reader, so the set of schemes is a whitelist rather than a blacklist. It
 * refuses `javascript:` and `data:` — script in a tenant's navigation bar is
 * stored XSS on a page nobody has to sign in to reach — and refuses
 * protocol-relative `//host`, which reads as a path and is not one.
 */
export const NAVIGATION_HREF_PATTERN = '^(?:/(?!/)[^\\s]*|https?://[^\\s]+)$'

/** One link beside the site name on the public site, in version 1 (ADR-028). */
const NavigationLinkSchema = Type.Object(
  {
    label: Type.String({ minLength: 1, maxLength: 60 }),
    href: Type.String({
      minLength: 1,
      maxLength: 2000,
      pattern: NAVIGATION_HREF_PATTERN,
    }),
  },
  { additionalProperties: false },
)

export const MAX_PUBLIC_NAVIGATION_LINKS = 8

/**
 * What every version of the organisation's settings has in common. Spread
 * into each version's schema, so a field shared between versions is described
 * once; a field that changes shape between versions — the public navigation —
 * is in each version's own schema instead.
 */
const organisationProperties = {
  name: Type.String({ minLength: 1, maxLength: 120 }),
  logo: Type.Optional(LogoSchema),
  /**
   * Identity, owned by the organisation and inherited by every workspace.
   *
   * The theme package's schema is used as it stands — so the file, the API
   * and the OpenAPI description all validate against exactly one definition
   * of a theme — with its static type stated rather than re-derived. The
   * theme document builds its many small unions by mapping arrays of
   * strings, which is enough to make `StaticDecode` of the whole document
   * collapse; `ThemeDocument` is the type that schema already publishes.
   */
  theme: Type.Unsafe<ThemeDocument>(ThemeDocumentSchema),
  layout: Type.Object(
    {
      default: LayoutSchema,
      /**
       * ADR-028 gives layout to the workspace "may be locked by the
       * organisation". Locked, `updateWorkspaceSettings` refuses.
       */
      locked: Type.Boolean(),
    },
    { additionalProperties: false },
  ),
  policies: Type.Object(
    {
      shareLinksAllowed: Type.Boolean(),
      publicPublishingAllowed: Type.Boolean(),
      /**
       * ADR-028: AA text contrast is the one doctor rule enforced by
       * default, and "an instance administrator can switch that enforcement
       * to advisory". This is that switch, and it is a policy rather than
       * part of the theme: it says how strictly *any* theme this
       * organisation saves is judged, and it outlives the theme it was set
       * beside. It changes what the doctor **reports** — `enforced` on the
       * rule, and `enforcedRulesHold` on the report — and never whether a
       * save is accepted, because the doctor advises and the theme editor
       * is where the advice is put to somebody who can act on it.
       */
      contrastEnforcement: Type.Union([Type.Literal('enforced'), Type.Literal('advisory')]),
    },
    { additionalProperties: false },
  ),
}

/** Version 1, frozen: read, never written. */
const OrganisationSettingsV1Schema = Type.Object(
  {
    version: Type.Literal(1),
    ...organisationProperties,
    publicNavigation: Type.Array(NavigationLinkSchema, {
      maxItems: MAX_PUBLIC_NAVIGATION_LINKS,
    }),
  },
  { additionalProperties: false },
)

export const OrganisationSettingsSchema = Type.Object(
  {
    version: Type.Literal(ORGANISATION_SETTINGS_VERSION),
    ...organisationProperties,
    /**
     * The public site's header menu: links to documents and collections by
     * id, to addresses, and dropdown groups of them (`public-menu.ts`).
     */
    publicMenu: PublicMenuSchema,
    /**
     * The organisation's own emoji (ADR-038), `:acme:` drawn as its image.
     * Optional, so every file written before emoji is read as it was
     * (AGENTS.md rule 17); vocabulary rather than identity, so beside the
     * theme rather than in it (`emoji.ts`).
     */
    emoji: Type.Optional(Type.Array(CustomEmojiSchema, { maxItems: MAX_CUSTOM_EMOJI })),
    /**
     * What Quill does about links (ADR-042): previews on or off, how rich,
     * for the public site, the default display, and the sites it may or may
     * not contact. Optional, so every file written before it reads as it did;
     * absent means the shipped defaults (`link-previews.ts`).
     */
    linkPreviews: Type.Optional(LinkPreviewSettingsSchema),
    /**
     * Front-matter keys searchable by their own name across the organisation
     * (ADR-010, amendment of 2026-12-14). Optional, so every file written
     * before reads as it did (`search-properties.ts`).
     */
    searchProperties: Type.Optional(SearchPropertiesSchema),
  },
  { additionalProperties: false },
)

export type OrganisationSettings = Static<typeof OrganisationSettingsSchema>
/** A version 1 navigation link; version 2 reads them as address links in `publicMenu`. */
export type NavigationLink = Static<typeof NavigationLinkSchema>
type OrganisationSettingsV1 = Static<typeof OrganisationSettingsV1Schema>
export type OrganisationLogo = Static<typeof LogoSchema>

export const WorkspaceSettingsSchema = Type.Object(
  {
    version: Type.Literal(WORKSPACE_SETTINGS_VERSION),
    /**
     * The workspace this file belongs to, written into the file as well as
     * into its name: a copied settings tree is then self-describing, and a
     * file under the wrong name is caught rather than silently applied.
     */
    workspaceId: Type.String({ minLength: 1 }),
    /** Absent means "inherit the organisation's default". */
    layout: Type.Optional(LayoutSchema),
    /**
     * Front-matter keys searchable by their own name when searching from this
     * workspace, beside the organisation's (ADR-010, amendment of 2026-12-14).
     */
    searchProperties: Type.Optional(SearchPropertiesSchema),
  },
  { additionalProperties: false },
)

export type WorkspaceSettings = Static<typeof WorkspaceSettingsSchema>

export interface SettingsIssue {
  /** A JSON pointer into the document, `''` for the document itself. */
  readonly path: string
  readonly message: string
  readonly rule: string
}

export type SettingsValidation<T> =
  | { readonly valid: true; readonly document: T }
  | { readonly valid: false; readonly issues: readonly SettingsIssue[] }

const ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true })

const toIssue = (error: ErrorObject): SettingsIssue => ({
  path: error.instancePath,
  message: `${error.instancePath === '' ? 'the settings document' : error.instancePath} ${error.message}`,
  rule: error.keyword,
})

function validateWith<T>(validator: ValidateFunction, value: unknown): SettingsValidation<T> {
  if (validator(value)) return { valid: true, document: value as T }
  /* v8 ignore next -- ajv always sets `errors` on a failure; the fallback only keeps this total. */
  const errors = validator.errors ?? []
  return { valid: false, issues: errors.map(toIssue) }
}

const organisationValidator = ajv.compile(OrganisationSettingsSchema)
const organisationV1Validator = ajv.compile(OrganisationSettingsV1Schema)
const workspaceValidator = ajv.compile(WorkspaceSettingsSchema)

/**
 * Validate an unknown value as organisation settings, reporting every problem
 * at once.
 *
 * The theme inside it is re-checked with the theme package's own validator,
 * because the JSON schema cannot express the two rules that matter there: a
 * curated face must be offered for the role it is used in, and an uploaded
 * face must fall back to a generic that suits it (ADR-028).
 */
export function validateOrganisationSettings(
  value: unknown,
): SettingsValidation<OrganisationSettings> {
  return withUniqueSearchProperties(
    withValidLinkPatterns(
      withUniqueEmoji(
        withValidTheme(validateWith<OrganisationSettings>(organisationValidator, value)),
      ),
    ),
  )
}

/**
 * A pattern the schema accepts as a string may still not be a host. The whole
 * document is refused, each bad pattern named with the reason, because a block
 * list that silently skips the entry that was mistyped is worse than one that
 * says so (ADR-042).
 */
function withValidLinkPatterns(
  validation: SettingsValidation<OrganisationSettings>,
): SettingsValidation<OrganisationSettings> {
  if (!validation.valid || validation.document.linkPreviews === undefined) return validation
  const issues = linkPatternIssues(validation.document.linkPreviews)
  return issues.length === 0 ? validation : { valid: false, issues }
}

/** A shortcode names one emoji, so two of one name are refused rather than one silently winning. */
function withUniqueEmoji(
  validation: SettingsValidation<OrganisationSettings>,
): SettingsValidation<OrganisationSettings> {
  if (!validation.valid) return validation
  const issues = [
    ...duplicateEmojiNames(validation.document.emoji).map(({ index, name }) => ({
      path: `/emoji/${index}/name`,
      message: `there is already an emoji called "${name}"`,
      rule: 'emoji-unique',
    })),
    // Only an SVG upload is ever rewritten as a glyph (ADR-038, amended).
    ...monochromeNotSvg(validation.document.emoji).map(({ index, name }) => ({
      path: `/emoji/${index}/monochrome`,
      message: `"${name}" is not an SVG, so it cannot be drawn in the text's colour`,
      rule: 'emoji-monochrome-svg',
    })),
  ]
  return issues.length === 0 ? validation : { valid: false, issues }
}

function withValidTheme<T extends { readonly theme: ThemeDocument }>(
  structural: SettingsValidation<T>,
): SettingsValidation<T> {
  if (!structural.valid) return structural
  const theme = validateThemeDocument(structural.document.theme)
  return theme.valid
    ? structural
    : {
        valid: false,
        issues: theme.issues.map((issue) => ({ ...issue, path: `/theme${issue.path}` })),
      }
}

export function validateWorkspaceSettings(value: unknown): SettingsValidation<WorkspaceSettings> {
  return withUniqueSearchProperties(validateWith<WorkspaceSettings>(workspaceValidator, value))
}

/** A filter's name means one property, so two declarations of one name are refused rather than one silently winning. */
function withUniqueSearchProperties<
  T extends { readonly searchProperties?: readonly SearchProperty[] | undefined },
>(validation: SettingsValidation<T>): SettingsValidation<T> {
  if (!validation.valid) return validation
  const issues = duplicateSearchPropertyNames(validation.document.searchProperties).map(
    ({ index, name }) => ({
      path: `/searchProperties/${index}/name`,
      message: `"${name}" is already declared`,
      rule: 'search-property-unique',
    }),
  )
  return issues.length === 0 ? validation : { valid: false, issues }
}

const organisationReader = createVersionedReader<OrganisationSettings>({
  1: (value) => {
    const result = withValidTheme(
      validateWith<OrganisationSettingsV1>(organisationV1Validator, value),
    )
    if (!result.valid) return null
    const { publicNavigation, ...rest } = result.document
    return {
      ...rest,
      version: ORGANISATION_SETTINGS_VERSION,
      publicMenu: publicMenuFromNavigation(publicNavigation),
    }
  },
  [ORGANISATION_SETTINGS_VERSION]: (value) => {
    const result = validateOrganisationSettings(value)
    return result.valid ? result.document : null
  },
})

const workspaceReader = createVersionedReader<WorkspaceSettings>({
  [WORKSPACE_SETTINGS_VERSION]: (value) => {
    const result = validateWorkspaceSettings(value)
    return result.valid ? result.document : null
  },
})

/** Organisation settings of any version this release can read, or null. */
export function parseOrganisationSettings(value: unknown): OrganisationSettings | null {
  return organisationReader.read(value)
}

export function parseWorkspaceSettings(value: unknown): WorkspaceSettings | null {
  return workspaceReader.read(value)
}

/**
 * What an instance starts with, before anybody has been through onboarding.
 *
 * The theme is the built-in default (ADR-028: Instrument, "because it fits the
 * first users best"), and the layout default is that theme's own recommended
 * variants, so an instance that never touches settings still looks like the
 * product it ships as.
 */
export function defaultOrganisationSettings(
  theme: ThemeDocument = DEFAULT_THEME,
): OrganisationSettings {
  return {
    version: ORGANISATION_SETTINGS_VERSION,
    name: BRAND.name,
    theme,
    layout: { default: recommendedLayout(theme), locked: false },
    publicMenu: [],
    policies: {
      shareLinksAllowed: true,
      publicPublishingAllowed: false,
      contrastEnforcement: 'enforced',
    },
  }
}

/**
 * The layout a theme recommends, re-exported from `@quill/theme` so this
 * module's callers keep their import while there is only one definition.
 * ADR-028's `variants` → `layout` rename lands on that one line.
 */
export { recommendedLayout }

export function defaultWorkspaceSettings(id: string): WorkspaceSettings {
  return { version: WORKSPACE_SETTINGS_VERSION, workspaceId: id }
}
