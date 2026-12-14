import { Type } from '@sinclair/typebox'
import type { Static } from '@sinclair/typebox'

/**
 * Declared properties (ADR-010, amendment of 2026-12-14): front-matter keys the
 * organisation or a workspace makes searchable by their own name
 * (`state:proposed`) and, if they choose, countable beside the results.
 *
 * A declaration never changes what a filter matches: `state:proposed` is
 * `prop:state=proposed` whoever declared it. It decides only which names the
 * search box reads as filters, which are counted, and what they are called.
 */

/** Per scope: the organisation's list and each workspace's. */
export const MAX_SEARCH_PROPERTIES = 20
/** Counted per search, organisation's first: each is one more grouping of the matched rows. */
export const MAX_PROPERTY_FACETS = 4
export const MAX_SEARCH_PROPERTY_LABEL_LENGTH = 40

/**
 * The filters the query language already has (`FIELD_FILTER_KEYS` in
 * `@quill/search`, which tests that the two lists agree). A declaration of one
 * of these would never be read, so it is refused rather than ignored.
 */
export const BUILT_IN_FILTER_NAMES = [
  'title',
  'tag',
  'owner',
  'status',
  'collection',
  'in',
  'by',
  'team',
  'prop',
] as const

/**
 * A front-matter key as the index folds it, that the query language can read
 * as a filter's name: a lower-case letter, then up to 63 lower-case letters,
 * digits, `-` or `_`; never a built-in filter.
 */
export const SEARCH_PROPERTY_NAME_PATTERN = `^(?!(?:${BUILT_IN_FILTER_NAMES.join('|')})$)[a-z][a-z0-9_-]{0,63}$`

export const SearchPropertySchema = Type.Object(
  {
    /** The front-matter key, and the filter's name. */
    name: Type.String({ pattern: SEARCH_PROPERTY_NAME_PATTERN }),
    /** What people see: the chip, the filter list, the facet's heading. */
    label: Type.String({ minLength: 1, maxLength: MAX_SEARCH_PROPERTY_LABEL_LENGTH }),
    /** Whether results are counted by it. */
    facet: Type.Boolean(),
  },
  { additionalProperties: false },
)

export type SearchProperty = Static<typeof SearchPropertySchema>

export const SearchPropertiesSchema = Type.Array(SearchPropertySchema, {
  maxItems: MAX_SEARCH_PROPERTIES,
})

/** A problem the schema cannot express: two declarations of one name in one list. */
export function duplicateSearchPropertyNames(
  properties: readonly SearchProperty[] | undefined,
): readonly { readonly index: number; readonly name: string }[] {
  return (properties ?? []).flatMap(({ name }, index, all) =>
    all.findIndex((other) => other.name === name) === index ? [] : [{ index, name }],
  )
}

/**
 * The declarations a search reads: the organisation's, then those of the
 * workspace it is made from whose names the organisation has not declared.
 * The organisation's label and facet win over a workspace's. Only the first
 * {@link MAX_PROPERTY_FACETS} faceted ones stay faceted, so what is counted
 * is bounded however the two lists were written.
 */
export function searchPropertiesInEffect(
  organisation: readonly SearchProperty[] | undefined,
  workspace: readonly SearchProperty[] | undefined,
): readonly SearchProperty[] {
  const declared = new Map<string, SearchProperty>()
  for (const property of [...(organisation ?? []), ...(workspace ?? [])]) {
    if (!declared.has(property.name)) declared.set(property.name, property)
  }
  let faceted = 0
  return [...declared.values()].map((property) => {
    if (!property.facet) return property
    faceted += 1
    return faceted <= MAX_PROPERTY_FACETS ? property : { ...property, facet: false }
  })
}
