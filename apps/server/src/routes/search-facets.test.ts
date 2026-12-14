import { describe, expect, it } from 'vitest'

import { facetNamesFrom, FACETS_PATTERN, toFacetsResponse } from './search-facets.ts'

describe('facetNamesFrom', () => {
  const declared = [
    { name: 'state', label: 'State', facet: true },
    { name: 'kind', label: 'Kind', facet: false },
  ]

  it('reads a comma-separated list, each name once, in the order asked', () => {
    expect(facetNamesFrom('status,tag,status')).toEqual({
      kind: 'facets',
      facets: ['status', 'tag'],
      properties: [],
    })
    expect(facetNamesFrom('collection')).toEqual({
      kind: 'facets',
      facets: ['collection'],
      properties: [],
    })
  })

  it('reads a declared property counted as a facet', () => {
    expect(facetNamesFrom('state,tag,state', declared)).toEqual({
      kind: 'facets',
      facets: ['tag'],
      properties: [declared[0]],
    })
  })

  it('refuses the first name that is neither, including one declared without counting', () => {
    expect(facetNamesFrom('tag,kind,labels', declared)).toEqual({ kind: 'unknown', name: 'kind' })
    expect(facetNamesFrom('labels')).toEqual({ kind: 'unknown', name: 'labels' })
  })
})

const accepts = (text: string) => new RegExp(FACETS_PATTERN, 'u').test(text)

describe('FACETS_PATTERN', () => {
  it.each(['tag', 'tag,status,collection', 'status,status', 'state,review-cycle'])(
    'accepts %s',
    (text) => {
      expect(accepts(text)).toBe(true)
    },
  )

  it.each(['', 'tag,', ',tag', 'tag, status', 'Tag', '2fa', `a${'b'.repeat(64)}`])(
    'refuses %j',
    (text) => {
      expect(accepts(text)).toBe(false)
    },
  )
})

describe('toFacetsResponse', () => {
  const names = new Map([
    ['c1', 'Runbooks'],
    ['c2', 'runbooks'],
    ['c3', 'Guides'],
  ])

  it('labels tags and statuses with their own value', () => {
    expect(
      toFacetsResponse(
        {
          tag: [{ value: 'area/billing', count: 3 }],
          status: [{ value: 'draft', count: 1 }],
        },
        new Map(),
        8,
      ),
    ).toEqual({
      tag: [{ value: 'area/billing', label: 'area/billing', count: 3 }],
      status: [{ value: 'draft', label: 'draft', count: 1 }],
    })
  })

  it('names collections, and counts the ones that share a name together', () => {
    const response = toFacetsResponse(
      {
        collection: [
          { value: 'c2', count: 4 },
          { value: 'c3', count: 5 },
          { value: 'c1', count: 2 },
        ],
      },
      names,
      8,
    )
    // The collection `collection:` would match by name is one value, with every document in it.
    expect(response).toEqual({
      collection: [
        { value: 'runbooks', label: 'runbooks', count: 6 },
        { value: 'Guides', label: 'Guides', count: 5 },
      ],
    })
  })

  it('labels declared properties, in the order asked, with nothing for one that counted none', () => {
    expect(
      toFacetsResponse({ properties: { state: [{ value: 'proposed', count: 2 }] } }, new Map(), 8, [
        { name: 'state', label: 'State', facet: true },
        { name: 'area', label: 'Area', facet: true },
      ]),
    ).toEqual({
      properties: [
        {
          name: 'state',
          label: 'State',
          values: [{ value: 'proposed', label: 'proposed', count: 2 }],
        },
        { name: 'area', label: 'Area', values: [] },
      ],
    })
  })

  it('keeps the top values by count, then label', () => {
    const response = toFacetsResponse(
      {
        collection: [
          { value: 'c1', count: 1 },
          { value: 'c3', count: 1 },
        ],
      },
      names,
      1,
    )
    expect(response.collection).toEqual([{ value: 'Guides', label: 'Guides', count: 1 }])
  })

  it('leaves out a collection that has gone since the count', () => {
    expect(
      toFacetsResponse({ collection: [{ value: 'gone', count: 2 }] }, names, 8).collection,
    ).toEqual([])
  })

  it('has only the facets that were counted', () => {
    expect(toFacetsResponse({}, names, 8)).toEqual({})
  })
})
