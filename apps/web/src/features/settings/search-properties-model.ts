import { isFieldFilterKey } from '@quill/search/query'

import type { OrganisationSettings } from '../../lib/api/index.ts'

/**
 * Declared search properties as the settings screens handle them (ADR-010,
 * amendment of 2026-12-14): the checks a list gets as it is typed, the shape
 * it is saved in, and which faceted ones a search will not count.
 *
 * The limits are written out here as well as in `@quill/application`
 * (`settings/search-properties.ts`) because the web app reaches the server
 * only through the generated client; the server's schema is what enforces
 * them, and these only say so before a save is refused. The built-in filter
 * names are not copied: they come from the query language itself.
 */

export type SearchPropertyDeclaration = NonNullable<
  OrganisationSettings['searchProperties']
>[number]

export const MAX_SEARCH_PROPERTIES = 20
export const MAX_PROPERTY_FACETS = 4
export const MAX_SEARCH_PROPERTY_LABEL_LENGTH = 40

/** A front-matter key as the index folds it: a lower-case letter, then up to 63 of `a-z0-9_-`. */
const NAME_SHAPE = /^[a-z][a-z0-9_-]{0,63}$/u

/** What is wrong with one row, field by field; an empty object is a row the server saves. */
export interface SearchPropertyProblems {
  readonly name?: string
  readonly label?: string
}

function nameProblem(name: string, earlier: readonly string[]): string | undefined {
  if (name === '') return 'A property needs a name.'
  if (isFieldFilterKey(name)) return `“${name}” is a built-in filter, so a property cannot use it.`
  if (!NAME_SHAPE.test(name)) {
    return 'Start with a letter, then use only lower-case letters, digits, - or _, at most 64 in all.'
  }
  return earlier.includes(name) ? `“${name}” is declared above already.` : undefined
}

function labelProblem(label: string): string | undefined {
  if (label.trim() === '') return 'A property needs a label.'
  return label.trim().length > MAX_SEARCH_PROPERTY_LABEL_LENGTH
    ? `At most ${MAX_SEARCH_PROPERTY_LABEL_LENGTH} characters.`
    : undefined
}

/**
 * Every row's problems, in order. A repeated name is the later row's problem,
 * as the server reports it (`/searchProperties/<i>/name`), so the first
 * declaration of a name always reads as fine.
 */
export function searchPropertyProblems(
  properties: readonly SearchPropertyDeclaration[],
): readonly SearchPropertyProblems[] {
  return properties.map(({ name, label }, index) => {
    const earlier = properties.slice(0, index).map((other) => other.name)
    const nameIssue = nameProblem(name, earlier)
    const labelIssue = labelProblem(label)
    return {
      ...(nameIssue === undefined ? {} : { name: nameIssue }),
      ...(labelIssue === undefined ? {} : { label: labelIssue }),
    }
  })
}

export function hasSearchPropertyProblems(problems: readonly SearchPropertyProblems[]): boolean {
  return problems.some((row) => row.name !== undefined || row.label !== undefined)
}

/**
 * The faceted properties a search will not count, by name: the
 * organisation's declarations, then the workspace's whose names the
 * organisation has not declared, and every faceted one after the
 * {@link MAX_PROPERTY_FACETS}th. The same order the server's
 * `searchPropertiesInEffect` reads them in.
 */
export function uncountedFacets(
  organisation: readonly SearchPropertyDeclaration[],
  workspace: readonly SearchPropertyDeclaration[] = [],
): readonly string[] {
  const declared = new Map<string, SearchPropertyDeclaration>()
  for (const property of [...organisation, ...workspace]) {
    if (!declared.has(property.name)) declared.set(property.name, property)
  }
  return [...declared.values()]
    .filter((property) => property.facet)
    .slice(MAX_PROPERTY_FACETS)
    .map((property) => property.name)
}

/** The list as it is saved: labels trimmed. Names are folded as they are typed. */
export function cleanedSearchProperties(
  properties: readonly SearchPropertyDeclaration[],
): SearchPropertyDeclaration[] {
  return properties.map((property) => ({ ...property, label: property.label.trim() }))
}

/**
 * A settings document with this list. An empty list is the key's absence, so
 * a document that never declared anything reads exactly as it did.
 */
export function withSearchProperties<
  T extends { readonly searchProperties?: SearchPropertyDeclaration[] },
>(
  settings: T,
  properties: readonly SearchPropertyDeclaration[],
): Omit<T, 'searchProperties'> & { searchProperties?: SearchPropertyDeclaration[] } {
  const { searchProperties: _previous, ...rest } = settings
  return properties.length === 0 ? rest : { ...rest, searchProperties: [...properties] }
}

export function sameSearchProperties(
  left: readonly SearchPropertyDeclaration[] | undefined,
  right: readonly SearchPropertyDeclaration[] | undefined,
): boolean {
  const a = left ?? []
  const b = right ?? []
  return (
    a.length === b.length &&
    a.every((property, index) => {
      const other = b[index]
      return (
        other !== undefined &&
        property.name === other.name &&
        property.label === other.label &&
        property.facet === other.facet
      )
    })
  )
}
