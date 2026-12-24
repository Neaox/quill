/**
 * Node positions for a graph. A neighbourhood is drawn around its table: what
 * references it to the left, what it references to the right, each wrapped into
 * columns. A domain is laid out left to right by dagre, its tall ranks wrapped
 * the same way and its unrelated tables in rows beneath.
 */
import { graphlib, layout } from '@dagrejs/dagre'

export interface LayoutNode {
  readonly id: string
  readonly width: number
  readonly height: number
}

export interface Position {
  readonly x: number
  readonly y: number
}

interface Link {
  readonly from: string
  readonly to: string
}

const NODE_GAP = 16
const RANK_GAP = 112
const COLUMN_GAP = 72
/** A column is at least this tall before another is started beside it. */
const COLUMN_HEIGHT = 960
/** Columns grow with their number, so that a great many stay wider than a strip. */
const WIDEST = 4

/** Splits into columns of about the same height, few enough to read across. */
function wrap(items: readonly LayoutNode[]): readonly (readonly LayoutNode[])[] {
  const total = items.reduce((sum, node) => sum + node.height + NODE_GAP, 0)
  const tallest = Math.max(COLUMN_HEIGHT, total / WIDEST)
  const columns: LayoutNode[][] = []
  let height = Number.POSITIVE_INFINITY
  for (const node of items) {
    if (height + node.height > tallest) {
      columns.push([])
      height = 0
    }
    columns.at(-1)?.push(node)
    height += node.height + NODE_GAP
  }
  return columns
}

const heightOfColumn = (column: readonly LayoutNode[]): number =>
  column.reduce((sum, node) => sum + node.height + NODE_GAP, -NODE_GAP)

/** Stacks a column centred on `middle`. */
function stack(
  positions: Map<string, Position>,
  column: readonly LayoutNode[],
  x: number,
  middle: number,
): void {
  let y = middle - heightOfColumn(column) / 2
  for (const node of column) {
    positions.set(node.id, { x, y })
    y += node.height + NODE_GAP
  }
}

export function layoutNeighbourhood(
  focus: string,
  nodes: readonly LayoutNode[],
  edges: readonly Link[],
): ReadonlyMap<string, Position> {
  const positions = new Map<string, Position>()
  const centre = nodes.find((node) => node.id === focus)
  if (centre === undefined) return positions
  positions.set(focus, { x: 0, y: 0 })
  const middle = centre.height / 2

  // Which side each table is on, and how many steps out: nearest first, what the
  // focus references on the right.
  const side = new Map<string, -1 | 1>()
  const ring = new Map([[focus, 0]])
  for (let step = 1, frontier = [focus]; frontier.length > 0; step += 1) {
    const next: string[] = []
    for (const id of frontier) {
      for (const [other, towards] of [
        ...edges.filter((edge) => edge.from === id).map((edge) => [edge.to, 1] as const),
        ...edges.filter((edge) => edge.to === id).map((edge) => [edge.from, -1] as const),
      ]) {
        if (ring.has(other)) continue
        ring.set(other, step)
        side.set(other, side.get(id) ?? towards)
        next.push(other)
      }
    }
    frontier = next
  }

  for (const towards of [-1, 1] as const) {
    const mine = nodes.filter((node) => (side.get(node.id) ?? 1) === towards && node.id !== focus)
    const rings = [...Map.groupBy(mine, (node) => ring.get(node.id) ?? 1)].toSorted(
      ([left], [right]) => left - right,
    )
    let edge = towards === 1 ? centre.width + RANK_GAP : -RANK_GAP
    for (const [, members] of rings) {
      for (const column of wrap(members)) {
        const width = Math.max(...column.map((node) => node.width))
        stack(positions, column, towards === 1 ? edge : edge - width, middle)
        edge += towards * (width + COLUMN_GAP)
      }
      edge += towards * (RANK_GAP - COLUMN_GAP)
    }
  }
  return positions
}

export function layoutGraph(
  nodes: readonly LayoutNode[],
  edges: readonly Link[],
): ReadonlyMap<string, Position> {
  const linked = new Set(
    edges.filter((edge) => edge.from !== edge.to).flatMap((edge) => [edge.from, edge.to]),
  )
  const graph = new graphlib.Graph()
  graph.setGraph({ rankdir: 'LR', nodesep: NODE_GAP, ranksep: RANK_GAP })
  graph.setDefaultEdgeLabel(() => ({}))
  const connected = nodes.filter((node) => linked.has(node.id))
  for (const node of connected) graph.setNode(node.id, { width: node.width, height: node.height })
  for (const edge of edges) {
    if (graph.hasNode(edge.from) && graph.hasNode(edge.to)) graph.setEdge(edge.from, edge.to)
  }
  layout(graph)

  const positions = new Map<string, Position>()
  const ranks = [...Map.groupBy(connected, (node) => Math.round(graph.node(node.id).x))].toSorted(
    ([left], [right]) => left - right,
  )
  let right = 0
  let bottom = 0
  for (const [, members] of ranks) {
    const ordered = members.toSorted((a, b) => graph.node(a.id).y - graph.node(b.id).y)
    for (const [index, column] of wrap(ordered).entries()) {
      if (right > 0) right += index === 0 ? RANK_GAP : COLUMN_GAP
      stack(positions, column, right, 0)
      right += Math.max(...column.map((node) => node.width))
      bottom = Math.max(bottom, heightOfColumn(column) / 2)
    }
  }

  const loose = nodes.filter((node) => !linked.has(node.id))
  const rowWidth = Math.max(right, 3 * ((loose[0]?.width ?? 0) + NODE_GAP))
  let x = 0
  let y = connected.length === 0 ? 0 : bottom + RANK_GAP / 2
  let tallest = 0
  for (const node of loose) {
    if (x > 0 && x + node.width > rowWidth) {
      x = 0
      y += tallest + NODE_GAP
      tallest = 0
    }
    positions.set(node.id, { x, y })
    x += node.width + NODE_GAP
    tallest = Math.max(tallest, node.height)
  }
  return positions
}
