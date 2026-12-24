/**
 * Node positions for a graph: related tables laid out left to right by dagre,
 * unrelated ones in rows beneath, so they do not stack into one tall column.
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

const NODE_GAP = 16
const RANK_GAP = 96

export function layoutGraph(
  nodes: readonly LayoutNode[],
  edges: readonly { readonly from: string; readonly to: string }[],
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
  let bottom = 0
  let right = 0
  for (const node of connected) {
    const { x, y } = graph.node(node.id)
    positions.set(node.id, { x: x - node.width / 2, y: y - node.height / 2 })
    bottom = Math.max(bottom, y + node.height / 2)
    right = Math.max(right, x + node.width / 2)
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
