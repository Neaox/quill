/** Ranked search over table names, column names and descriptions, across databases. */
import { firstWord } from './grouping.ts'
import type { Database, SchemaFunction, SchemaModel } from './model.ts'

export interface SearchResult {
  readonly kind: 'table' | 'column' | 'function'
  readonly database: string
  /** Table id, or a function's signature. */
  readonly table: string
  readonly column?: string
  readonly label: string
  readonly detail?: string
  readonly score: number
}

interface Candidate extends Omit<SearchResult, 'score'> {
  readonly name: string
  readonly qualified: string
  /** A column's table: a term may match it, but not every term. */
  readonly context: string
  /** The description, lowered once. */
  readonly about: string
}

const TABLE_BONUS = 5
/** Shorter words are one edit from too much to be worth correcting. */
const TYPO_LENGTH = 4

const described = (detail: string | undefined) => (detail === undefined ? {} : { detail })

/** The word and its singular, so that `bookings` finds `booking`. */
function forms(term: string): readonly string[] {
  const single = firstWord(term)
  return single === term || term.includes('_') || term.includes('.') ? [term] : [term, single]
}

/** Whether one insertion, deletion, substitution or swap of neighbours turns one into the other. */
export function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start += 1
  let end = 0
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end += 1
  }
  const left = a.slice(start, a.length - end)
  const right = b.slice(start, b.length - end)
  if (left.length <= 1 && right.length <= 1) return true
  return left.length === 2 && right.length === 2 && left === `${right[1]}${right[0]}`
}

function ownScore(candidate: Candidate, term: string): number {
  const { name, qualified } = candidate
  if (name === term || qualified === term) return 100
  if (name.startsWith(term)) return 80
  if (qualified.startsWith(term)) return 75
  if (name.includes(`_${term}`)) return 60
  if (name.includes(term)) return 50
  if (candidate.context === '' && qualified.includes(term)) return 40
  return candidate.about.includes(term) ? 20 : 0
}

const typoScore = ({ name }: Candidate, term: string): number =>
  term.length >= TYPO_LENGTH && [name, ...name.split('_')].some((word) => oneEditApart(word, term))
    ? 10
    : 0

function score(candidate: Candidate, terms: readonly string[], typos: boolean): number | null {
  let total = 0
  let own = false
  for (const term of terms) {
    let best = 0
    for (const form of forms(term)) best = Math.max(best, ownScore(candidate, form))
    if (best === 0 && typos) best = typoScore(candidate, term)
    if (best > 0) own = true
    else if (forms(term).some((form) => candidate.context.includes(form))) best = 15
    else return null
    total += best
  }
  // A column answers only for itself: naming its table alone is a search for the table.
  if (!own) return null
  return total + (candidate.kind === 'table' ? TABLE_BONUS : 0)
}

/** Built once per database: a large schema has thousands of columns. */
const cache = new WeakMap<Database, readonly Candidate[]>()

function tableCandidates(database: Database): readonly Candidate[] {
  const known = cache.get(database)
  if (known !== undefined) return known
  const built = database.tables.flatMap((table): Candidate[] => [
    {
      kind: 'table',
      database: database.name,
      table: table.id,
      label: table.id,
      name: table.name.toLowerCase(),
      qualified: table.id.toLowerCase(),
      context: '',
      about: table.comment?.toLowerCase() ?? '',
      ...described(table.comment),
    },
    ...table.columns.map((column): Candidate => ({
      kind: 'column',
      database: database.name,
      table: table.id,
      column: column.name,
      label: `${table.id}.${column.name}`,
      name: column.name.toLowerCase(),
      qualified: `${table.name}.${column.name}`.toLowerCase(),
      context: table.id.toLowerCase(),
      about: column.comment?.toLowerCase() ?? '',
      ...described(column.comment),
    })),
  ])
  cache.set(database, built)
  return built
}

const functionCandidates = (database: string, functions: readonly SchemaFunction[]): Candidate[] =>
  functions.map((fn) => ({
    kind: 'function',
    database,
    table: fn.signature,
    label: fn.signature,
    name: (fn.signature.split('(')[0]?.split('.').at(-1) ?? '').toLowerCase(),
    qualified: fn.signature.toLowerCase(),
    context: '',
    about: fn.comment?.toLowerCase() ?? '',
    ...described(fn.comment),
  }))

function rank(candidates: readonly Candidate[], query: string): readonly SearchResult[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return []
  const pass = (typos: boolean): SearchResult[] =>
    candidates.flatMap((candidate) => {
      const value = score(candidate, terms, typos)
      if (value === null) return []
      const {
        name: _name,
        qualified: _qualified,
        context: _context,
        about: _about,
        ...rest
      } = candidate
      return [{ ...rest, score: value }]
    })
  const exact = pass(false)
  // Spelling is forgiven only when nothing matches as typed.
  return (exact.length > 0 ? exact : pass(true)).toSorted(
    (left, right) =>
      right.score - left.score ||
      left.label.length - right.label.length ||
      left.label.localeCompare(right.label),
  )
}

/** Every match in one database; every word typed must match somewhere. */
export function searchSchema(
  database: Database,
  functions: readonly SchemaFunction[],
  query: string,
): readonly SearchResult[] {
  return rank(
    [...tableCandidates(database), ...functionCandidates(database.name, functions)],
    query,
  )
}

/** Every match in every database; the one on display wins a tie. */
export function searchModel(
  model: SchemaModel,
  current: string,
  query: string,
): readonly SearchResult[] {
  const databases = model.databases.toSorted(
    (left, right) => Number(right.name === current) - Number(left.name === current),
  )
  return rank(
    [...databases.flatMap(tableCandidates), ...functionCandidates(current, model.functions)],
    query,
  )
}
