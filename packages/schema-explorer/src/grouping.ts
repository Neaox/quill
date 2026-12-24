/**
 * Tables grouped into domains a newcomer can read: by schema, then by the
 * first word of the table name. A schema with few tables is one domain. A table
 * with a first word of its own joins the group it shares most foreign keys
 * with, and one that shares none is in that schema's "standalone". A table
 * that nearly everything references has "core" instead.
 */
import { hubTables } from './hubs.ts'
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
export const STANDALONE = 'standalone'
export const CORE = 'core'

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
  const hubs = hubTables(database)
  return schemas.flatMap(([schema, tables]) => {
    const whole = [{ id: schema, schema, label: schema, tables }]
    if (tables.length <= WHOLE_SCHEMA_TABLES) return whole
    const words = [...Map.groupBy(tables, (table) => firstWord(table.name))]
    const named = new Map(words.filter(([, group]) => group.length >= SMALLEST_GROUP))
    if (named.size === 0) return whole
    const loners = words.flatMap(([, group]) => (group.length < SMALLEST_GROUP ? group : []))
    // By the named groups alone, so the answer does not depend on the order of the loners.
    const home = new Map(
      [...named].flatMap(([word, group]) => group.map((table) => [table.id, word] as const)),
    )
    const joined = Map.groupBy(loners, (table) =>
      // A table nearly everything references belongs to no one group.
      hubs.has(table.id) ? CORE : (closestGroup(database, table, home, hubs) ?? STANDALONE),
    )
    for (const [word, more] of joined) {
      named.set(
        word,
        [...(named.get(word) ?? []), ...more].toSorted((left, right) =>
          left.name.localeCompare(right.name),
        ),
      )
    }
    return [...named]
      .toSorted(
        ([left], [right]) =>
          Number(left === STANDALONE) - Number(right === STANDALONE) || left.localeCompare(right),
      )
      .map(([word, group]) => ({ id: `${schema}.${word}`, schema, label: word, tables: group }))
  })
}

/** The group a table shares most foreign keys with, hub tables aside. */
function closestGroup(
  database: Database,
  table: Table,
  home: ReadonlyMap<string, string>,
  hubs: ReadonlySet<string>,
): string | undefined {
  const linked = [
    ...table.foreignKeys.flatMap((key) => (key.target === null ? [] : [key.target])),
    ...(database.referencedBy.get(table.id) ?? []).map((item) => item.from),
  ]
  const counts = new Map<string, number>()
  for (const id of linked) {
    const word = hubs.has(id) ? undefined : home.get(id)
    if (word !== undefined) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  return [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0]
}

/** `public` first, then by name. */
function compareSchemas(left: string, right: string): number {
  if (left === right) return 0
  if (left === 'public') return -1
  if (right === 'public') return 1
  return left.localeCompare(right)
}

/** What a domain is called beside others: outside `public`, its schema says which. */
export function domainName(domain: Domain): string {
  return domain.schema === 'public' || domain.label === domain.schema
    ? domain.label
    : `${domain.schema} ${domain.label}`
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
