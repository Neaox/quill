import { describe, expect, it } from 'vitest'

import { filter, term } from '../query/query.ts'
import { archivedPolicy } from './archived.ts'

describe('archivedPolicy', () => {
  it('leaves archived pages out of a plain query, by one more exclusion', () => {
    const { query, hidden } = archivedPolicy({ clauses: [term('brought')] })
    expect(query.clauses).toEqual([term('brought'), filter('status', 'archived', true)])
    expect(hidden).toBe(true)
  })

  it('takes archived:include to mean show them, and the clause itself is not passed on', () => {
    const { query, hidden } = archivedPolicy({
      clauses: [term('brought'), filter('archived', 'include')],
    })
    expect(query.clauses).toEqual([term('brought')])
    expect(hidden).toBe(false)
  })

  it('reads the value without regard to case', () => {
    expect(archivedPolicy({ clauses: [term('x'), filter('archived', 'Include')] }).hidden).toBe(
      false,
    )
  })

  it('does not read a negated or other-valued archived filter as a wish to see them', () => {
    const negated = archivedPolicy({ clauses: [term('x'), filter('archived', 'include', true)] })
    expect(negated.hidden).toBe(true)
    expect(negated.query.clauses).toEqual([term('x'), filter('status', 'archived', true)])
    expect(archivedPolicy({ clauses: [term('x'), filter('archived', 'only')] }).hidden).toBe(true)
  })

  it('does not hide what the query asks for by status', () => {
    const asked = archivedPolicy({ clauses: [term('x'), filter('status', 'archived')] })
    expect(asked.query.clauses).toEqual([term('x'), filter('status', 'archived')])
    expect(asked.hidden).toBe(false)
  })

  it('does not add an exclusion the query already makes', () => {
    const clauses = [term('x'), filter('status', 'archived', true)]
    expect(archivedPolicy({ clauses }).query.clauses).toEqual(clauses)
  })

  it('has nothing to count under another status, which archived pages cannot match', () => {
    const { query, hidden } = archivedPolicy({ clauses: [term('x'), filter('status', 'draft')] })
    expect(hidden).toBe(false)
    expect(query.clauses).toEqual([term('x'), filter('status', 'draft')])
  })
})
