/**
 * A graph as ELK is asked to lay it out, and its answer as positions and
 * routes. ELK's layered algorithm orders each column to cross as few lines as
 * it can, places tables so lines run straight, routes them at right angles
 * between the tables and merges those that share an end. Tables with no lines
 * are set in rows beneath.
 */
import type { ElkNode } from 'elkjs/lib/elk-api.js'

import type { Column } from '../../model.ts'
import type { Rect } from '../geometry.ts'
import type { Edge } from '../graph.ts'
import { GAP } from '../space.ts'
import { anchorsOf, type Anchor } from './anchors.ts'
import { layersOf } from './layers.ts'
import { simplify, type Point, type Route } from './path.ts'

export interface Box {
  readonly id: string
  readonly width: number
  readonly height: number
  readonly columns: readonly Column[]
  /** Tables of one group are offered to the layout beside each other. */
  readonly group: string
}

export interface ArrangeInput {
  readonly boxes: readonly Box[]
  readonly edges: readonly Edge[]
  /** Whether the drawing runs from top to bottom. */
  readonly down: boolean
}

export interface Routed {
  readonly points: Route
  readonly anchor: Anchor
}

export interface Arrangement {
  readonly rects: ReadonlyMap<string, Rect>
  readonly routes: ReadonlyMap<string, Routed>
}

/** A pixel over what tables keep, as places are rounded to whole ones. */
const NODE_GAP = GAP + 1
const RANK_GAP = 56
const ROW_GAP = GAP
/** A column longer than this, along its length, is cut into several. */
const TALLEST = 1200
const WIDEST = 2400

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.partitioning.activate': 'true',
  'elk.spacing.nodeNode': String(NODE_GAP),
  'elk.spacing.componentComponent': String(NODE_GAP),
  'elk.spacing.edgeNode': '16',
  'elk.spacing.edgeEdge': '10',
  'elk.layered.spacing.nodeNodeBetweenLayers': String(RANK_GAP),
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '10',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.crossingMinimization.greedySwitch.type': 'TWO_SIDED',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.thoroughness': '20',
}

const byPlace = (a: Box, b: Box): number =>
  a.group.localeCompare(b.group) || a.id.localeCompare(b.id)

const linkedIds = (edges: readonly Edge[]): ReadonlySet<string> =>
  new Set(edges.flatMap((edge) => [edge.from, edge.to]))

/** The tables joined to something, as ELK's graph. */
export function toElk({ boxes, edges, down }: ArrangeInput): ElkNode {
  const linked = linkedIds(edges)
  const joined = boxes.filter((box) => linked.has(box.id)).toSorted(byPlace)
  const anchors = anchorsOf(new Map(boxes.map((box) => [box.id, box.columns])), edges)
  const layers = layersOf(
    joined.map((box) => ({ id: box.id, size: down ? box.width : box.height })),
    edges,
    { longest: down ? WIDEST : TALLEST, gap: NODE_GAP },
  )
  const widths = new Map(boxes.map((box) => [box.id, box.width]))
  const ports = new Map<string, Map<string, { side: 'EAST' | 'WEST'; y: number }>>()
  const port = (table: string, side: 'EAST' | 'WEST', y: number): string => {
    const id = `${table} ${side} ${y}`
    const mine = ports.get(table) ?? new Map<string, { side: 'EAST' | 'WEST'; y: number }>()
    ports.set(table, mine.set(id, { side, y }))
    return id
  }
  const lines = edges
    .toSorted((a, b) => a.id.localeCompare(b.id))
    .map((edge) => {
      const anchor = anchors.get(edge.id) ?? { from: 0, into: 0 }
      return {
        id: edge.id,
        sources: [port(edge.from, 'EAST', anchor.from)],
        targets: [port(edge.to, 'WEST', anchor.into)],
      }
    })
  return {
    id: 'canvas',
    layoutOptions: { ...OPTIONS, 'elk.direction': down ? 'DOWN' : 'RIGHT' },
    children: joined.map((box) => ({
      id: box.id,
      width: box.width,
      height: box.height,
      layoutOptions: {
        'elk.portConstraints': 'FIXED_POS',
        'elk.partitioning.partition': String(layers.get(box.id) ?? 0),
      },
      ports: [...(ports.get(box.id) ?? [])].map(([id, { side, y }]) => ({
        id,
        x: side === 'EAST' ? (widths.get(box.id) ?? 0) : 0,
        y,
        width: 0,
        height: 0,
        layoutOptions: { 'elk.port.side': side },
      })),
    })),
    edges: lines,
  }
}

/** Places the tables with no lines in rows, under `below` and about as wide as the rest. */
function rows(boxes: readonly Box[], below: number, width: number): [string, Rect][] {
  const widest = Math.max(width, 3 * ((boxes[0]?.width ?? 0) + ROW_GAP))
  let x = 0
  let y = below
  let tallest = 0
  return boxes.map((box) => {
    if (x > 0 && x + box.width > widest) {
      x = 0
      y += tallest + ROW_GAP
      tallest = 0
    }
    const rect = { x, y, width: box.width, height: box.height }
    x += box.width + ROW_GAP
    tallest = Math.max(tallest, box.height)
    return [box.id, rect]
  })
}

const half = (value: number): number => Math.round(value * 2) / 2

/** ELK's line, moved onto the whole numbers the tables are placed at. */
function snapped(points: readonly Point[], start: Point, end: Point): Route {
  const out = points.map(({ x, y }) => ({ x: half(x), y: half(y) }))
  const fix = (at: number, beside: number, to: Point): void => {
    const point = out[at]
    const next = out[beside]
    if (point === undefined || next === undefined) return
    if (Math.abs(next.y - point.y) < 1.5) out[beside] = { x: next.x, y: to.y }
    out[at] = to
  }
  fix(0, 1, start)
  fix(out.length - 1, out.length - 2, end)
  return simplify(out)
}

export function fromElk(input: ArrangeInput, result: ElkNode): Arrangement {
  const sizes = new Map(input.boxes.map((box) => [box.id, box]))
  const rects = new Map<string, Rect>(
    (result.children ?? []).map((child) => {
      const box = sizes.get(child.id)
      return [
        child.id,
        {
          x: Math.round(child.x ?? 0),
          y: Math.round(child.y ?? 0),
          width: box?.width ?? 0,
          height: box?.height ?? 0,
        },
      ]
    }),
  )
  const right = Math.max(0, ...[...rects.values()].map((rect) => rect.x + rect.width))
  const bottom = Math.max(0, ...[...rects.values()].map((rect) => rect.y + rect.height))
  const loose = input.boxes.filter((box) => !rects.has(box.id)).toSorted(byPlace)
  for (const [id, rect] of rows(loose, rects.size === 0 ? 0 : bottom + RANK_GAP, right)) {
    rects.set(id, rect)
  }

  const anchors = anchorsOf(new Map(input.boxes.map((box) => [box.id, box.columns])), input.edges)
  const ends = new Map(input.edges.map((edge) => [edge.id, edge]))
  const routes = new Map<string, Routed>(
    (result.edges ?? []).flatMap((line) => {
      const edge = ends.get(line.id ?? '')
      const anchor = anchors.get(line.id ?? '')
      const from = rects.get(edge?.from ?? '')
      const to = rects.get(edge?.to ?? '')
      const points = (line.sections ?? []).flatMap((section) => [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
      ])
      if (edge === undefined || anchor === undefined || !from || !to || points.length < 2) {
        return []
      }
      const route = snapped(
        points,
        { x: from.x + from.width, y: from.y + anchor.from },
        { x: to.x, y: to.y + anchor.into },
      )
      return [[edge.id, { points: route, anchor }]]
    }),
  )
  return { rects, routes }
}

/** What to show if ELK cannot be run: the tables in rows, their lines routed around them. */
export function inRows(input: ArrangeInput): Arrangement {
  const width = Math.sqrt(input.boxes.length) * 2 * (input.boxes[0]?.width ?? 0)
  const spread = input.boxes.toSorted(byPlace).map((box) => ({ ...box, height: box.height + 48 }))
  return {
    rects: new Map(
      rows(spread, 0, width).map(([id, rect]) => [
        id,
        { ...rect, x: rect.x * 2, height: rect.height - 48 },
      ]),
    ),
    routes: new Map(),
  }
}
