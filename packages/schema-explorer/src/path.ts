/** Routes between two tables along foreign keys, and the SQL that joins along one. */
import { allEdges, type Edge } from './graph/graph.ts'
import { hubTables } from './hubs.ts'
import type { Database, Table } from './model.ts'
import { quoteIdentifier, quoteTable } from './sql.ts'

export interface Step {
  /** The table already in the query. */
  readonly from: string
  /** The table this step joins. */
  readonly to: string
  readonly edge: Edge
  /** Every key between the two tables, the preferred one first. */
  readonly choices: readonly Edge[]
}

export type Route = readonly Step[]

/** Passing through a hub joins rows that only share a tenant, so it costs more than any detour. */
const HUB_COST = 10_000
/** Up to a shared parent and back down pairs rows that are not related, so a detour beats it. */
const FAN_OUT_COST = 5
export const MAX_ROUTES = 3

/** Whether a step follows a key from the table holding it to the table it references. */
const isUp = (step: Pick<Step, 'from' | 'edge'>): boolean => step.edge.from === step.from

/** Whether a key can be empty, so that a row may have nothing on the other side of it. */
export function isOptional(database: Database, edge: Edge): boolean {
  const table = database.byId.get(edge.from)
  return edge.columns.some(
    (name) => table?.columns.find((column) => column.name === name)?.nullable === true,
  )
}

/** Fewest nullable columns, then fewest columns: the key that drops the fewest rows. */
function preference(database: Database) {
  const table = (edge: Edge) => database.byId.get(edge.from)
  const nullable = (edge: Edge): number =>
    edge.columns.filter(
      (name) => table(edge)?.columns.find((column) => column.name === name)?.nullable === true,
    ).length
  return (left: Edge, right: Edge): number =>
    nullable(left) - nullable(right) ||
    left.columns.length - right.columns.length ||
    left.id.localeCompare(right.id)
}

const pairOf = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`)

/** The steps leaving each table, one per neighbour, whichever way its keys point. */
function links(database: Database): ReadonlyMap<string, readonly Step[]> {
  const between = Map.groupBy(
    allEdges(database).filter((edge) => edge.from !== edge.to),
    (edge) => `${edge.from}>${edge.to}`,
  )
  const byFrom = new Map<string, Step[]>()
  const add = (step: Step): void => {
    const list = byFrom.get(step.from)
    if (list === undefined) byFrom.set(step.from, [step])
    else list.push(step)
  }
  for (const group of between.values()) {
    const choices = group.toSorted(preference(database))
    const [edge] = choices
    if (edge === undefined) continue
    add({ from: edge.from, to: edge.to, edge, choices })
    add({ from: edge.to, to: edge.from, edge, choices })
  }
  return byFrom
}

interface Found {
  readonly steps: Route
  readonly cost: number
}

/** Dijkstra over (table, direction arrived), because the cost of a step depends on the last one. */
function cheapest(
  graph: ReadonlyMap<string, readonly Step[]>,
  hubs: ReadonlySet<string>,
  start: string,
  end: string,
  banned: ReadonlySet<string>,
): Found | null {
  interface State {
    readonly at: string
    readonly up: boolean
    readonly cost: number
    readonly steps: Route
  }
  const best = new Map<string, number>()
  const open: State[] = [{ at: start, up: false, cost: 0, steps: [] }]
  while (open.length > 0) {
    let index = 0
    for (let next = 1; next < open.length; next += 1) {
      if ((open[next]?.cost ?? 0) < (open[index]?.cost ?? 0)) index = next
    }
    const [state] = open.splice(index, 1)
    if (state === undefined) break
    if (state.at === end) return { steps: state.steps, cost: state.cost }
    for (const step of graph.get(state.at) ?? []) {
      if (banned.has(pairOf(step.from, step.to))) continue
      if (step.to === start || state.steps.some((taken) => taken.to === step.to)) continue
      const up = isUp(step)
      const cost =
        state.cost +
        1 +
        (hubs.has(step.to) && step.to !== end ? HUB_COST : 0) +
        (state.up && !up ? FAN_OUT_COST : 0)
      const key = `${step.to} ${up ? 'up' : 'down'}`
      if (cost >= (best.get(key) ?? Number.POSITIVE_INFINITY)) continue
      best.set(key, cost)
      open.push({ at: step.to, up, cost, steps: [...state.steps, step] })
    }
  }
  return null
}

/**
 * The best routes, cheapest first: the best one, then the best that avoids one
 * of its steps. Empty when the tables are not connected.
 */
export function findRoutes(database: Database, start: string, end: string): readonly Route[] {
  if (!database.byId.has(start) || !database.byId.has(end)) return []
  if (start === end) return [[]]
  const hubs = hubTables(database)
  const graph = links(database)
  const first = cheapest(graph, hubs, start, end, new Set())
  if (first === null) return []
  const found = new Map<string, Found>()
  const remember = (route: Found): void => {
    found.set(route.steps.map((step) => step.to).join(' '), route)
  }
  remember(first)
  for (const step of first.steps) {
    const other = cheapest(graph, hubs, start, end, new Set([pairOf(step.from, step.to)]))
    // A route through a hub is offered only when there is no other.
    if (other !== null && (other.cost < HUB_COST || first.cost >= HUB_COST)) remember(other)
  }
  return [...found.values()]
    .toSorted((left, right) => left.cost - right.cost)
    .slice(0, MAX_ROUTES)
    .map((route) => route.steps)
}

/** The route with the key picked for each step; `picks` is step index to choice index. */
export function withKeys(route: Route, picks: ReadonlyMap<number, number>): Route {
  return route.map((step, index) => {
    const edge = step.choices[picks.get(index) ?? 0]
    return edge === undefined ? step : { ...step, edge }
  })
}

/** Whether a path goes through a hub rather than only starting or ending at one. */
export function crossesHub(database: Database, steps: Route): boolean {
  const hubs = hubTables(database)
  return steps.slice(0, -1).some((step) => hubs.has(step.to))
}

/** The table two sibling branches meet at, when the route goes up to it and back down. */
export function fanOut(steps: Route): string | undefined {
  const turn = steps.findIndex((step, index) => {
    const next = steps[index + 1]
    return next !== undefined && isUp(step) && !isUp(next)
  })
  return steps[turn]?.to
}

/**
 * Whether the table already in the query may hold rows with nothing to join at
 * a step: always going down to the rows that reference it, and going up only
 * where the key can be empty.
 */
export const keepsRows = (database: Database, step: Pick<Step, 'from' | 'edge'>): boolean =>
  !isUp(step) || isOptional(database, step.edge)

/**
 * `JOIN` along each step's key. A step where rows may have nothing to join is a
 * `LEFT JOIN`, so that they are kept, and so is everything joined beyond it.
 */
export function joinSql(database: Database, start: string, steps: Route): string {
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
    return `${quoteTable(table)} AS ${quoteIdentifier(as)}`
  }
  const lines = ['SELECT *', `FROM ${named(first)}`]
  const outer = new Set<string>()
  for (const step of steps) {
    const joined = database.byId.get(step.to)
    const held = database.byId.get(step.edge.from)
    const referenced = database.byId.get(step.edge.to)
    if (joined === undefined || held === undefined || referenced === undefined) return ''
    const left = outer.has(step.from) || keepsRows(database, step)
    if (left) outer.add(step.to)
    lines.push(`${left ? 'LEFT JOIN' : 'JOIN'} ${named(joined)}`)
    const target = quoteIdentifier(alias(referenced))
    const source = quoteIdentifier(alias(held))
    step.edge.columns.forEach((column, index) => {
      const other = step.edge.targetColumns[index] ?? column
      lines.push(
        `  ${index === 0 ? 'ON' : 'AND'} ${target}.${quoteIdentifier(other)} = ${source}.${quoteIdentifier(column)}`,
      )
    })
  }
  return `${lines.join('\n')};`
}

/**
 * One query over several tables: each is reached by the cheapest route from a
 * table already in it. `unreached` names those no chain of keys connects.
 */
export function joinTree(
  database: Database,
  tables: readonly string[],
): { readonly steps: Route; readonly unreached: readonly string[] } {
  const [first, ...rest] = tables
  if (first === undefined) return { steps: [], unreached: [] }
  const included = new Set([first])
  const steps: Step[] = []
  const unreached: string[] = []
  for (const target of rest) {
    if (included.has(target)) continue
    let best: Route | undefined
    for (const start of included) {
      const route = findRoutes(database, start, target)[0]
      if (route !== undefined && (best === undefined || route.length < best.length)) best = route
    }
    if (best === undefined) {
      unreached.push(target)
      continue
    }
    for (const step of best) {
      if (included.has(step.to)) continue
      included.add(step.to)
      steps.push(step)
    }
  }
  return { steps, unreached }
}
