import { filter } from '../query/query.ts'
import type { QueryClause, SearchQuery } from '../query/query.ts'

/**
 * What a query does about archived pages (`docs/design/search.md`, "Archived
 * pages"): they are left out unless the query says otherwise, and the person
 * is told how many were left out so they can ask for them.
 *
 * An archived page no longer describes how the product works, so a search
 * that did not name one should not find one. The exclusion is made here, as
 * one more `-status:archived` clause, so every engine applies it inside its
 * own query and none has a second reading of "archived".
 *
 * - `archived:include` asks for them. It is the one way a person writes
 *   "and archived pages too"; the service reads it and does not pass it on.
 * - A `status:archived` that is not negated asks for them as well, and so
 *   does any other positive `status:` for the opposite reason: a page cannot
 *   hold two statuses, so nothing archived is left out of it to count.
 */
export interface ArchivedPolicy {
  /** The query the engine is asked, with the `archived:` clauses read and removed. */
  readonly query: SearchQuery
  /**
   * Whether archived pages that match are left out and worth counting: false
   * when they are included or asked for, and when another status makes the
   * count zero by definition.
   */
  readonly hidden: boolean
}

export function archivedPolicy(query: SearchQuery): ArchivedPolicy {
  const clauses = query.clauses.filter(
    (clause) => !(clause.kind === 'filter' && clause.key === 'archived'),
  )
  const included = query.clauses.some(
    (clause) =>
      clause.kind === 'filter' &&
      clause.key === 'archived' &&
      !clause.negated &&
      clause.value.toLowerCase() === 'include',
  )
  if (included || clauses.some(asksForArchived)) return { query: { clauses }, hidden: false }
  const positiveStatus = clauses.some(
    (clause) => clause.kind === 'filter' && clause.key === 'status' && !clause.negated,
  )
  const alreadyLeftOut = clauses.some(
    (clause) =>
      clause.kind === 'filter' &&
      clause.key === 'status' &&
      clause.negated &&
      clause.value.toLowerCase() === 'archived',
  )
  if (positiveStatus || alreadyLeftOut) return { query: { clauses }, hidden: false }
  return { query: { clauses: [...clauses, filter('status', 'archived', true)] }, hidden: true }
}

function asksForArchived(clause: QueryClause): boolean {
  return (
    clause.kind === 'filter' &&
    clause.key === 'status' &&
    !clause.negated &&
    clause.value.toLowerCase() === 'archived'
  )
}
