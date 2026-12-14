import { describe, expect, it } from 'vitest'

import {
  cleanedSearchProperties,
  hasSearchPropertyProblems,
  MAX_SEARCH_PROPERTY_LABEL_LENGTH,
  sameSearchProperties,
  searchPropertyProblems,
  uncountedFacets,
  withSearchProperties,
  type SearchPropertyDeclaration,
} from './search-properties-model.ts'

interface Settings {
  readonly version: number
  readonly searchProperties?: SearchPropertyDeclaration[]
}

const property = (
  name: string,
  overrides: Partial<SearchPropertyDeclaration> = {},
): SearchPropertyDeclaration => ({ name, label: name.toUpperCase(), facet: false, ...overrides })

describe('the problems a declared property can have', () => {
  it('finds none in a list the server would save', () => {
    const problems = searchPropertyProblems([property('state'), property('kind_2-a')])
    expect(problems).toEqual([{}, {}])
    expect(hasSearchPropertyProblems(problems)).toBe(false)
  })

  it('asks for a name', () => {
    expect(searchPropertyProblems([property('')])[0]?.name).toBe('A property needs a name.')
  })

  it('refuses the name of a filter the search box already has', () => {
    expect(searchPropertyProblems([property('tag')])[0]?.name).toMatch(
      /“tag” is a built-in filter/u,
    )
  })

  it('refuses a name the search box cannot read as a filter', () => {
    for (const name of ['1st', 'has space', 'Upper', '_x', `a${'b'.repeat(64)}`]) {
      expect(searchPropertyProblems([property(name)])[0]?.name).toMatch(/Start with a letter/u)
    }
  })

  it('names a repeat at its second appearance, as the server does', () => {
    const problems = searchPropertyProblems([
      property('state'),
      property('kind'),
      property('state'),
    ])
    expect(problems[0]).toEqual({})
    expect(problems[2]?.name).toBe('“state” is declared above already.')
    expect(hasSearchPropertyProblems(problems)).toBe(true)
  })

  it('asks for a label, and one short enough for a chip', () => {
    expect(searchPropertyProblems([property('state', { label: '  ' })])[0]?.label).toBe(
      'A property needs a label.',
    )
    expect(
      searchPropertyProblems([
        property('state', { label: 'x'.repeat(MAX_SEARCH_PROPERTY_LABEL_LENGTH + 1) }),
      ])[0]?.label,
    ).toBe(`At most ${MAX_SEARCH_PROPERTY_LABEL_LENGTH} characters.`)
  })
})

describe('the properties a search does not count', () => {
  const faceted = (name: string) => property(name, { facet: true })

  it('is none up to four', () => {
    expect(uncountedFacets([faceted('a'), faceted('b'), property('c'), faceted('d')])).toEqual([])
  })

  it('is those after the fourth, the organisation’s first', () => {
    expect(
      uncountedFacets(
        [faceted('a'), faceted('b'), faceted('c')],
        [faceted('d'), faceted('e'), property('f'), faceted('g')],
      ),
    ).toEqual(['e', 'g'])
  })

  it('ignores a workspace’s declaration of a name the organisation declares', () => {
    expect(
      uncountedFacets(
        [property('a'), faceted('b'), faceted('c'), faceted('d')],
        [faceted('a'), faceted('e')],
      ),
    ).toEqual([])
  })
})

describe('the saved shape', () => {
  it('trims labels', () => {
    expect(cleanedSearchProperties([property('state', { label: ' State ' })])).toEqual([
      property('state', { label: 'State' }),
    ])
  })

  it('drops the list from the document when it is empty, so absence still means none', () => {
    const declared: Settings = { version: 1, searchProperties: [property('state')] }
    const undeclared: Settings = { version: 1 }
    expect(withSearchProperties(declared, [])).toEqual({ version: 1 })
    expect(withSearchProperties(undeclared, [property('kind')])).toEqual({
      version: 1,
      searchProperties: [property('kind')],
    })
  })

  it('compares lists by their declarations, absence being an empty list', () => {
    expect(sameSearchProperties(undefined, [])).toBe(true)
    expect(sameSearchProperties([property('a')], [property('a')])).toBe(true)
    expect(sameSearchProperties([property('a')], [property('a', { facet: true })])).toBe(false)
    expect(sameSearchProperties([property('a')], [property('a'), property('b')])).toBe(false)
  })
})
