import { describe, expect, it } from 'vitest'

import {
  BUILT_IN_SEARCH_PROPERTIES,
  duplicateSearchPropertyNames,
  MAX_PROPERTY_FACETS,
  SEARCH_PROPERTY_NAME_PATTERN,
  searchPropertiesInEffect,
} from './search-properties.ts'
import type { SearchProperty } from './search-properties.ts'

const declare = (name: string, facet = false, label = name): SearchProperty => ({
  name,
  label,
  facet,
})

describe('declared search properties', () => {
  it('names front-matter keys the query language can read, never a built-in filter', () => {
    const name = new RegExp(SEARCH_PROPERTY_NAME_PATTERN, 'u')
    for (const good of ['state', 'kind', 'review-cycle', 'owner_team', 'v2', 'tags', 'titles']) {
      expect({ good, accepted: name.test(good) }).toEqual({ good, accepted: true })
    }
    for (const bad of [
      'tag',
      'status',
      'prop',
      'in',
      'State',
      '2fa',
      '-x',
      'a b',
      '',
      'x'.repeat(65),
    ]) {
      expect({ bad, accepted: name.test(bad) }).toEqual({ bad, accepted: false })
    }
  })

  it('finds a name declared twice in one list', () => {
    expect(
      duplicateSearchPropertyNames([declare('state'), declare('kind'), declare('state')]),
    ).toEqual([{ index: 2, name: 'state' }])
    expect(duplicateSearchPropertyNames(undefined)).toEqual([])
  })

  it("reads the organisation's, then the workspace's, the organisation's winning", () => {
    expect(
      searchPropertiesInEffect(
        [declare('state', true, 'State')],
        [declare('state', false, 'Lifecycle'), declare('area', true, 'Area')],
      ),
    ).toEqual([
      declare('state', true, 'State'),
      declare('area', true, 'Area'),
      ...BUILT_IN_SEARCH_PROPERTIES,
    ])
    expect(searchPropertiesInEffect(undefined, [declare('kind')])).toEqual([
      declare('kind'),
      ...BUILT_IN_SEARCH_PROPERTIES,
    ])
  })

  describe('the properties every search reads without anybody declaring them', () => {
    it('are audience and kind (the front matter `type`), both counted', () => {
      expect(searchPropertiesInEffect(undefined, undefined)).toEqual([
        { name: 'audience', label: 'Audience', facet: true },
        { name: 'type', label: 'Kind', facet: true },
      ])
    })

    it('give way to a declaration of the same name, whoever makes it', () => {
      expect(
        searchPropertiesInEffect(
          [declare('type', false, 'Page type')],
          [declare('audience', true, 'Readers')],
        ),
      ).toEqual([declare('type', false, 'Page type'), declare('audience', true, 'Readers')])
    })

    it('are the first to stop being counted when four others are', () => {
      const four = ['a', 'b', 'c', 'd'].map((name) => declare(name, true))
      const effect = searchPropertiesInEffect(four, undefined)
      expect(effect.filter((property) => property.facet).map(({ name }) => name)).toEqual([
        'a',
        'b',
        'c',
        'd',
      ])
      expect(effect.map(({ name }) => name)).toContain('audience')
    })
  })

  it('keeps only the first faceted ones faceted', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => declare(name, true))
    const effect = searchPropertiesInEffect(many.slice(0, 3), [declare('plain'), ...many.slice(3)])
    expect(effect.filter((property) => property.facet)).toHaveLength(MAX_PROPERTY_FACETS)
    expect(effect.map(({ name, facet }) => `${name}${facet ? '+' : ''}`)).toEqual([
      'a+',
      'b+',
      'c+',
      'plain',
      'd+',
      'e',
      'f',
      'audience',
      'type',
    ])
  })
})
