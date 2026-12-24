/**
 * Which tables and relationships a graph draws. Every graph is bounded: a
 * database of hundreds of tables is never laid out at once.
 */
import type { Domain } from './grouping.ts'
import type { Database, Table } from './model.ts'

export const MAX_NODES = 60
const HUB_SHARE = 0.3
const HUB_MINIMUM = 5

export interface Edge {
  readonly id: string
  /** The table holding the foreign key. */
  readonly from: string
  /** The table it references. */
  readonly to: string
  readonly columns: readonly string[]
  readonly targetColumns: readonly string[]
}

export interface GraphNode {
  readonly table: Table
  /** The table a neighbourhood is drawn around. */
  readonly focus: boolean
  /** Outside the domain on display. */
  readonly outside: boolean
}

export interface Graph {
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly Edge[]
  /** Relationships to hub tables left out. */
  readonly hiddenHubEdges: number
  /** Tables left out to stay within the node limit. */
  readonly omitted: number
}

/** Tables referenced by a large share of all tables, such as a tenant table. */
export function hubTables(database: Database): ReadonlySet<string> {
  const threshold = Math.max(HUB_MINIMUM, database.tables.length * HUB_SHARE)
  return new Set(
    [...database.referencedBy]
      .filter(([id, incoming]) => {
        const others = new Set(incoming.map((item) => item.from).filter((from) => from !== id))
        return others.size >= threshold
      })
      .map(([id]) => id),
  )
}

export function allEdges(database: Database): readonly Edge[] {
  return database.tables.flatMap((table) =>
    table.foreignKeys.flatMap((key, index) =>
      key.target === null
        ? []
        : [
            {
              id: `${table.id}:${key.name ?? String(index)}`,
              from: table.id,
              to: key.target,
              columns: key.columns,
              targetColumns: key.targetColumns,
            },
          ],
    ),
  )
}

export interface GraphOptions {
  readonly showHubs: boolean
  /** In a neighbourhood, draw the links between neighbours too, not only the focus's own. */
  readonly between?: boolean
  readonly limit?: number
}

/**
 * The drawable edges: all of them, or those that do not point at a hub. `keep`
 * is the one table the reader asked to be drawn around, whose own relationships
 * stay; which domain a table is grouped into never changes what a hub is.
 */
function visibleEdges(
  database: Database,
  showHubs: boolean,
  keep: ReadonlySet<string>,
): readonly Edge[] {
  const edges = allEdges(database)
  if (showHubs) return edges
  const hubs = hubTables(database)
  return edges.filter((edge) => !hubs.has(edge.to) || keep.has(edge.to))
}

export function neighbourhood(
  database: Database,
  focus: string,
  depth: number,
  { showHubs, between = false, limit = MAX_NODES }: GraphOptions,
): Graph {
  const start = database.byId.get(focus)
  if (start === undefined) return { nodes: [], edges: [], hiddenHubEdges: 0, omitted: 0 }
  const edges = visibleEdges(database, showHubs, new Set([focus]))
  const adjacent = adjacency(edges)
  const reached = new Set([focus])
  let frontier = [focus]
  for (let step = 0; step < depth; step += 1) {
    const next: string[] = []
    for (const id of frontier) {
      for (const neighbour of adjacent.get(id) ?? []) {
        if (reached.has(neighbour)) continue
        reached.add(neighbour)
        next.push(neighbour)
      }
    }
    frontier = next
  }
  // One step out, a link between two neighbours answers a question nobody asked.
  const drawn =
    between || depth > 1 ? edges : edges.filter((edge) => edge.from === focus || edge.to === focus)
  return build(database, [...reached], drawn, {
    limit,
    focus,
    inside: undefined,
    hidden: (ids) => hiddenCount(database, showHubs, new Set([focus]), ids),
  })
}

export function domainGraph(
  database: Database,
  domain: Domain,
  { showHubs, limit = MAX_NODES }: GraphOptions,
): Graph {
  const inside = new Set(domain.tables.map((table) => table.id))
  const edges = visibleEdges(database, showHubs, new Set())
  const outside = edges.flatMap((edge) => {
    if (inside.has(edge.from) === inside.has(edge.to)) return []
    return [inside.has(edge.from) ? edge.to : edge.from]
  })
  return build(database, [...inside, ...new Set(outside)], edges, {
    limit,
    focus: undefined,
    inside,
    hidden: (ids) => hiddenCount(database, showHubs, new Set(), ids),
  })
}

function hiddenCount(
  database: Database,
  showHubs: boolean,
  keep: ReadonlySet<string>,
  shown: ReadonlySet<string>,
): number {
  if (showHubs) return 0
  const hubs = hubTables(database)
  return allEdges(database).filter(
    (edge) => hubs.has(edge.to) && !keep.has(edge.to) && shown.has(edge.from),
  ).length
}

function adjacency(edges: readonly Edge[]): ReadonlyMap<string, readonly string[]> {
  const map = new Map<string, string[]>()
  const add = (from: string, to: string): void => {
    const list = map.get(from)
    if (list === undefined) map.set(from, [to])
    else list.push(to)
  }
  for (const edge of edges) {
    add(edge.from, edge.to)
    add(edge.to, edge.from)
  }
  return map
}

function build(
  database: Database,
  ids: readonly string[],
  edges: readonly Edge[],
  {
    limit,
    focus,
    inside,
    hidden,
  }: {
    readonly limit: number
    readonly focus: string | undefined
    readonly inside: ReadonlySet<string> | undefined
    readonly hidden: (shown: ReadonlySet<string>) => number
  },
): Graph {
  // Ids arrive nearest first (the domain's own, then its neighbours), so the cut falls outermost.
  const kept = ids.slice(0, limit)
  const shown = new Set(kept)
  return {
    nodes: kept.flatMap((id) => {
      const table = database.byId.get(id)
      return table === undefined
        ? []
        : [{ table, focus: id === focus, outside: inside !== undefined && !inside.has(id) }]
    }),
    edges: edges.filter(
      (edge) =>
        shown.has(edge.from) &&
        shown.has(edge.to) &&
        // Between two outside neighbours is another domain's business.
        (inside === undefined || inside.has(edge.from) || inside.has(edge.to)),
    ),
    hiddenHubEdges: hidden(shown),
    omitted: ids.length - kept.length,
  }
}

/**
 * The columns a node shows when not showing all of them: keys. A key into a
 * table in `ignored` is left out, as the line it would explain is not drawn.
 */
export function keyColumns(
  table: Table,
  ignored: ReadonlySet<string> = new Set(),
): Table['columns'] {
  const foreign = new Set(
    table.foreignKeys
      .filter((key) => key.target === null || !ignored.has(key.target))
      .flatMap((key) => key.columns),
  )
  return table.columns.filter((column) => column.primaryKey || foreign.has(column.name))
}
