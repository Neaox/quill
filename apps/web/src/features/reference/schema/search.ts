/** Ranked search over table names, column names and descriptions. */
import type { Database, SchemaFunction } from './model.ts'

export interface SearchResult {
  readonly kind: 'table' | 'column' | 'function'
  /** Table id, or a function's signature. */
  readonly table: string
  readonly column?: string
  readonly label: string
  readonly detail?: string
  readonly score: number
}

interface Candidate {
  readonly kind: SearchResult['kind']
  readonly table: string
  readonly column?: string
  readonly label: string
  readonly name: string
  readonly qualified: string
  readonly detail?: string
}

const TABLE_BONUS = 5

const described = (detail: string | undefined) => (detail === undefined ? {} : { detail })

function termScore(candidate: Candidate, term: string): number {
  const { name, qualified } = candidate
  if (name === term || qualified === term) return 100
  if (name.startsWith(term)) return 80
  if (qualified.startsWith(term)) return 75
  if (name.includes(`_${term}`)) return 60
  if (name.includes(term)) return 50
  if (qualified.includes(term)) return 40
  return (candidate.detail?.toLowerCase().includes(term) ?? false) ? 20 : 0
}

function candidates(database: Database, functions: readonly SchemaFunction[]): Candidate[] {
  return [
    ...database.tables.flatMap((table) => [
      {
        kind: 'table' as const,
        table: table.id,
        label: table.id,
        name: table.name.toLowerCase(),
        qualified: table.id.toLowerCase(),
        ...described(table.comment),
      },
      ...table.columns.map((column) => ({
        kind: 'column' as const,
        table: table.id,
        column: column.name,
        label: `${table.id}.${column.name}`,
        name: column.name.toLowerCase(),
        qualified: `${table.name}.${column.name}`.toLowerCase(),
        ...described(column.comment),
      })),
    ]),
    ...functions.map((fn) => ({
      kind: 'function' as const,
      table: fn.signature,
      label: fn.signature,
      name: (fn.signature.split('(')[0]?.split('.').at(-1) ?? '').toLowerCase(),
      qualified: fn.signature.toLowerCase(),
      ...described(fn.comment),
    })),
  ]
}

/** Every word typed must match somewhere; a table outranks a column that matches as well. */
export function searchSchema(
  database: Database,
  functions: readonly SchemaFunction[],
  query: string,
  limit = 30,
): readonly SearchResult[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  return candidates(database, functions)
    .flatMap(({ name, qualified, ...rest }) => {
      const scores = terms.map((term) => termScore({ ...rest, name, qualified }, term))
      if (scores.includes(0)) return []
      const bonus = rest.kind === 'table' ? TABLE_BONUS : 0
      return [{ ...rest, score: scores.reduce((sum, score) => sum + score, bonus) }]
    })
    .toSorted(
      (left, right) =>
        right.score - left.score ||
        left.label.length - right.label.length ||
        left.label.localeCompare(right.label),
    )
    .slice(0, limit)
}
