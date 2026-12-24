/** The shortest foreign-key path between two tables, and the SQL that joins along it. */
import { allEdges, hubTables, type Edge } from './graph.ts'
import type { Database, Table } from './model.ts'
import { quoteIdentifier, quoteTable } from './sql.ts'

export interface Step {
  /** The table already in the query. */
  readonly from: string
  /** The table this step joins. */
  readonly to: string
  readonly edge: Edge
}

/** Passing through a hub joins rows that only share a tenant, so it costs more than any detour. */
const HUB_COST = 10_000

export function findPath(database: Database, start: string, end: string): readonly Step[] | null {
  if (!database.byId.has(start) || !database.byId.has(end)) return null
  if (start === end) return []
  const hubs = hubTables(database)
  const links = new Map<string, Step[]>()
  const add = (step: Step): void => {
    const list = links.get(step.from)
    if (list === undefined) links.set(step.from, [step])
    else list.push(step)
  }
  for (const edge of allEdges(database)) {
    if (edge.from === edge.to) continue
    add({ from: edge.from, to: edge.to, edge })
    add({ from: edge.to, to: edge.from, edge })
  }

  const cost = new Map([[start, 0]])
  const arrived = new Map<string, Step>()
  const open = new Set([start])
  while (open.size > 0) {
    let current = ''
    let lowest = Number.POSITIVE_INFINITY
    for (const id of open) {
      const value = cost.get(id) ?? Number.POSITIVE_INFINITY
      if (value < lowest) [current, lowest] = [id, value]
    }
    if (current === end) break
    open.delete(current)
    for (const step of links.get(current) ?? []) {
      const throughHub = hubs.has(step.to) && step.to !== end
      const next = lowest + (throughHub ? HUB_COST : 1)
      if (next < (cost.get(step.to) ?? Number.POSITIVE_INFINITY)) {
        cost.set(step.to, next)
        arrived.set(step.to, step)
        open.add(step.to)
      }
    }
  }

  const steps: Step[] = []
  for (let at = end; at !== start;) {
    const step = arrived.get(at)
    if (step === undefined) return null
    steps.unshift(step)
    at = step.from
  }
  return steps
}

/** Whether a path goes through a hub rather than only starting or ending at one. */
export function crossesHub(database: Database, steps: readonly Step[]): boolean {
  const hubs = hubTables(database)
  return steps.slice(0, -1).some((step) => hubs.has(step.to))
}

export function joinSql(database: Database, start: string, steps: readonly Step[]): string {
  const first = database.byId.get(start)
  if (first === undefined) return ''
  const aliases = new Map<string, string>()
  const alias = (table: Table): string => {
    const known = aliases.get(table.id)
    if (known !== undefined) return known
    const taken = new Set(aliases.values())
    const name = taken.has(table.name) ? `${table.schema}_${table.name}` : table.name
    aliases.set(table.id, name)
    return name
  }
  const named = (table: Table): string => {
    const as = alias(table)
    const full = quoteTable(table)
    return `${full} AS ${quoteIdentifier(as)}`
  }
  const lines = ['SELECT *', `FROM ${named(first)}`]
  for (const step of steps) {
    const joined = database.byId.get(step.to)
    const held = database.byId.get(step.edge.from)
    const referenced = database.byId.get(step.edge.to)
    if (joined === undefined || held === undefined || referenced === undefined) return ''
    lines.push(`JOIN ${named(joined)}`)
    const left = quoteIdentifier(alias(referenced))
    const right = quoteIdentifier(alias(held))
    step.edge.columns.forEach((column, index) => {
      const target = step.edge.targetColumns[index] ?? column
      lines.push(
        `  ${index === 0 ? 'ON' : 'AND'} ${left}.${quoteIdentifier(target)} = ${right}.${quoteIdentifier(column)}`,
      )
    })
  }
  return `${lines.join('\n')};`
}
