/**
 * Tables grouped into domains a newcomer can read: by schema, then by the
 * first word of the table name. A schema with few tables is one domain, and a
 * word only one table has goes into that schema's "other".
 */
import type { Database, Table } from './model.ts'

export interface Domain {
  /** `schema`, or `schema.word`. */
  readonly id: string
  readonly schema: string
  readonly label: string
  readonly tables: readonly Table[]
}

/** A schema this small reads better whole. */
const WHOLE_SCHEMA_TABLES = 6
const SMALLEST_GROUP = 2
const OTHER = 'other'

/** `booking_guest` and `bookings` are both about `booking`. */
export function firstWord(name: string): string {
  const word = (name.split('_').find((part) => part !== '') ?? name).toLowerCase()
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`
  return word.endsWith('s') && !/(ss|us|is)$/.test(word) && word.length > 3
    ? word.slice(0, -1)
    : word
}

export function groupDomains(database: Database): readonly Domain[] {
  const schemas = [...Map.groupBy(database.tables, (table) => table.schema)].toSorted(
    ([left], [right]) => compareSchemas(left, right),
  )
  return schemas.flatMap(([schema, tables]) => {
    const whole = [{ id: schema, schema, label: schema, tables }]
    if (tables.length <= WHOLE_SCHEMA_TABLES) return whole
    const words = [...Map.groupBy(tables, (table) => firstWord(table.name))]
    const named = words.filter(([, group]) => group.length >= SMALLEST_GROUP)
    if (named.length === 0) return whole
    const rest = words.filter(([, group]) => group.length < SMALLEST_GROUP).flatMap(([, g]) => g)
    const domains = named
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([word, group]) => ({ id: `${schema}.${word}`, schema, label: word, tables: group }))
    return rest.length === 0
      ? domains
      : [
          ...domains,
          {
            id: `${schema}.${OTHER}`,
            schema,
            label: OTHER,
            tables: rest.toSorted((left, right) => left.name.localeCompare(right.name)),
          },
        ]
  })
}

/** `public` first, then by name. */
function compareSchemas(left: string, right: string): number {
  if (left === right) return 0
  if (left === 'public') return -1
  if (right === 'public') return 1
  return left.localeCompare(right)
}

/** What a domain is called beside others: every schema has its own "other". */
export function domainName(domain: Domain): string {
  return domain.label === OTHER ? domain.id : domain.label
}

export function domainOfTables(domains: readonly Domain[]): ReadonlyMap<string, Domain> {
  return new Map(domains.flatMap((domain) => domain.tables.map((table) => [table.id, domain])))
}

export interface DomainSummary {
  readonly domain: Domain
  /** Foreign keys with both ends in the domain. */
  readonly internal: number
  /** Foreign keys crossing its edge, counted per other domain, most first. */
  readonly linked: readonly { readonly domain: Domain; readonly count: number }[]
}

export function summariseDomains(
  database: Database,
  domains: readonly Domain[],
  hubs: ReadonlySet<string>,
): readonly DomainSummary[] {
  const of = domainOfTables(domains)
  const internal = new Map<string, number>()
  const linked = new Map<string, Map<string, number>>()
  const bump = (from: string, to: string): void => {
    const counts = linked.get(from) ?? new Map<string, number>()
    linked.set(from, counts.set(to, (counts.get(to) ?? 0) + 1))
  }
  for (const table of database.tables) {
    for (const key of table.foreignKeys) {
      // A key to a hub table says nothing about which domains work together.
      if (key.target === null || (hubs.has(key.target) && key.target !== table.id)) continue
      const from = of.get(table.id)
      const to = of.get(key.target)
      if (from === undefined || to === undefined) continue
      if (from === to) internal.set(from.id, (internal.get(from.id) ?? 0) + 1)
      else {
        bump(from.id, to.id)
        bump(to.id, from.id)
      }
    }
  }
  const byId = new Map(domains.map((domain) => [domain.id, domain]))
  return domains.map((domain) => ({
    domain,
    internal: internal.get(domain.id) ?? 0,
    linked: [...(linked.get(domain.id) ?? [])]
      .flatMap(([id, count]) => {
        const other = byId.get(id)
        return other === undefined ? [] : [{ domain: other, count }]
      })
      .toSorted((left, right) => right.count - left.count),
  }))
}
