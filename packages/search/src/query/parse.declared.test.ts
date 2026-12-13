import { describe, expect, it } from 'vitest'

import { parseQuery } from './parse.ts'
import { filter, term } from './query.ts'
import { serializeQuery } from './serialize.ts'

const declared = { properties: [{ name: 'state' }, { name: 'review-cycle' }] }

describe('declared properties in the query language (ADR-010, 2026-12-14)', () => {
  it('reads a declared name as the prop filter it stands for', () => {
    expect(parseQuery('state:proposed', declared)).toEqual({
      ok: true,
      value: { clauses: [{ ...filter('prop', 'state=proposed'), shorthand: true }] },
    })
  })

  it('reads names with digits, hyphens and underscores, in any case', () => {
    expect(parseQuery('-Review-Cycle:"two weeks"', declared)).toEqual({
      ok: true,
      value: {
        clauses: [{ ...filter('prop', 'review-cycle=two weeks', true), shorthand: true }],
      },
    })
  })

  it('leaves an undeclared name as the plain term it always was', () => {
    expect(parseQuery('state:proposed')).toEqual({
      ok: true,
      value: { clauses: [term('state:proposed')] },
    })
    expect(parseQuery('kind:adr', declared)).toEqual({
      ok: true,
      value: { clauses: [term('kind:adr')] },
    })
  })

  it('never lets a declaration take over a filter the language has', () => {
    expect(parseQuery('tag:area', { properties: [{ name: 'tag' }] })).toEqual({
      ok: true,
      value: { clauses: [filter('tag', 'area')] },
    })
  })

  it('reads keys with digits, hyphens and underscores as terms when nothing declares them', () => {
    expect(parseQuery('tag2:x in-place:y')).toEqual({
      ok: true,
      value: { clauses: [term('tag2:x'), term('in-place:y')] },
    })
  })

  it('refuses a declared name with no value, as any filter', () => {
    expect(parseQuery('state:', declared)).toMatchObject({
      ok: false,
      error: { kind: 'empty-filter-value', position: 5, message: '"state:" needs a value' },
    })
  })

  it('writes a shorthand filter back as it was written, and prop: as prop:', () => {
    const text = '-state:proposed prop:kind=adr review-cycle:"two weeks"'
    const parsed = parseQuery(text, declared)
    expect(parsed.ok && serializeQuery(parsed.value)).toBe(text)
  })
})

describe('shorthand clauses assembled by hand', () => {
  it('writes a shorthand clause with no name as the prop filter it is', () => {
    expect(serializeQuery({ clauses: [{ ...filter('prop', '=x'), shorthand: true }] })).toBe(
      'prop:=x',
    )
    expect(serializeQuery({ clauses: [{ ...filter('tag', 'a=b'), shorthand: true }] })).toBe(
      'tag:a=b',
    )
  })
})
