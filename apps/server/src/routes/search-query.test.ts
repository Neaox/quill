import { BUILT_IN_FILTER_NAMES } from '@quill/application'
import { FIELD_FILTER_KEYS } from '@quill/search'
import { describe, expect, it } from 'vitest'

import { searchesPrivateFields } from './search-query.ts'

describe('searchesPrivateFields', () => {
  it.each([
    'by:ada',
    'team:platform',
    'failover by:"Ada Lovelace"',
    '-by:me',
    'x -team:sre',
    'prop:severity=high',
    '-prop:severity=high',
    'failover prop:"customer name=acme"',
  ])('is true for %s, whether it asks for a person or a property, or leaves one out', (text) => {
    expect(searchesPrivateFields(text)).toBe(true)
  })

  it.each([
    'failover',
    'tag:runbook owner:ada',
    'tag:area/billing',
    '"by:ada" quoted',
    '"prop:a=b" quoted',
    'by',
    'prop',
    'ada by:',
  ])('is false for %s', (text) => {
    expect(searchesPrivateFields(text)).toBe(false)
  })
})

describe('the filters a declared property may not take (ADR-010, 2026-12-14)', () => {
  it("are exactly the query language's own filters", () => {
    expect([...BUILT_IN_FILTER_NAMES].toSorted()).toEqual([...FIELD_FILTER_KEYS].toSorted())
  })
})
