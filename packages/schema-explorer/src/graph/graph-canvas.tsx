/** The drawing itself: pan, zoom, drag and select over the placed tables. */
import {
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type ReactFlowInstance,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { cx } from '@quill/ui'

import type { Database } from '../model.ts'
import type { Canvas } from './canvas.ts'
import { endsOf, type Placed, type TableShape } from './geometry.ts'
import type { Edge } from './graph.ts'
import type { Position } from './layout.ts'
import { cardinality } from './lines.ts'
import { Relation, type RelationLine } from './relation-edge.tsx'
import { TableBox, type TableNode, type TableNodeData } from './table-node.tsx'

import '@xyflow/react/dist/base.css'
import './graph.css'

const NODE_TYPES = { table: TableBox }
const EDGE_TYPES = { relation: Relation }
/** Below this the column names cannot be read, so a larger canvas opens part of the way in. */
const SMALLEST_READABLE = 0.65
const MINIMAP_FROM = 8
const EDGE_ROOM = 48
/** How far the controls lying on the drawing reach down it. */
const CONTROLS_ROOM = 104
/** A canvas this narrow holds little beside the table it is about. */
const NARROW_CANVAS = 600
const FIT_PADDING = { top: `${CONTROLS_ROOM}px`, bottom: '32px', x: '32px' } as const

/** A composite key by its last column: in full it covers the tables it is between. */
const named = (columns: readonly string[]): string =>
  columns.length > 1 ? `${columns.at(-1)} +${columns.length - 1}` : (columns[0] ?? '')

/** What a table on the canvas says about itself, apart from where it is. */
export type TableDetails = Omit<TableNodeData, 'dim' | 'onPath'>

export interface FitRequest {
  /** Changes each time a fit is wanted. */
  readonly turn: number
  /** The tables to bring into view; all of them when empty. */
  readonly ids: readonly string[]
}

export interface GraphCanvasProps {
  readonly database: Database
  readonly canvas: Canvas
  readonly details: ReadonlyMap<string, TableDetails>
  readonly edges: readonly Edge[]
  readonly selected: ReadonlySet<string>
  /** Keys and tables of the join being shown between the selected. */
  readonly path: { readonly edges: ReadonlySet<string>; readonly tables: ReadonlySet<string> }
  readonly centre: string | undefined
  readonly fit: FitRequest
  readonly onSelect: (id: string, additive: boolean) => void
  readonly onClear: () => void
  readonly onMove: (positions: ReadonlyMap<string, Position>) => void
  readonly onExpand: (id: string) => void
  readonly onMenu: (id: string | undefined, point: { x: number; y: number }) => void
  readonly onFlow: (flow: ReactFlowInstance<TableNode, RelationLine>) => void
  /** Filling the screen, where there is no page to scroll: the wheel moves the drawing. */
  readonly expanded: boolean
  /** Whether the drawing runs from top to bottom. */
  readonly down: boolean
}

const reducedMotion = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

export const fitDuration = (): number => (reducedMotion() ? 0 : 250)

export function GraphCanvas({
  database,
  canvas,
  details,
  edges,
  selected,
  path,
  centre,
  fit,
  onSelect,
  onClear,
  onMove,
  onExpand,
  onMenu,
  onFlow,
  expanded,
  down,
}: GraphCanvasProps) {
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  // Where tables being dragged are, until they are let go.
  const [dragged, setDragged] = useState<ReadonlyMap<string, Position>>(new Map())
  const [flow, setFlow] = useState<ReactFlowInstance<TableNode, RelationLine> | undefined>()
  const container = useRef<HTMLDivElement>(null)

  const placed = useMemo(
    () =>
      new Map(
        canvas.tables.flatMap((table) => {
          const shape: TableShape | undefined = details.get(table.id)?.shape
          if (shape === undefined) return []
          const at = dragged.get(table.id) ?? table
          const rect: Placed = {
            x: at.x,
            y: at.y,
            width: shape.width,
            height: shape.height,
            columns: shape.columns,
          }
          return [[table.id, rect] as const]
        }),
      ),
    [canvas, details, dragged],
  )

  // What the reader is asking about: what they point at, or else what they selected.
  const subjects = hovered === undefined ? selected : new Set([hovered])
  const onPath = hovered === undefined && path.edges.size > 0
  const touches = (edge: Edge): boolean =>
    onPath ? path.edges.has(edge.id) : subjects.has(edge.from) || subjects.has(edge.to)
  const related = new Set(onPath ? path.tables : subjects)
  if (!onPath) {
    for (const edge of edges) {
      if (!touches(edge)) continue
      related.add(edge.from)
      related.add(edge.to)
    }
  }

  const nodes = [...placed].flatMap(([id, rect]): TableNode[] => {
    const own = details.get(id)
    if (own === undefined) return []
    return [
      {
        id,
        type: 'table',
        data: {
          ...own,
          dim: subjects.size > 0 && !related.has(id),
          onPath: path.tables.has(id),
        },
        position: { x: rect.x, y: rect.y },
        width: rect.width,
        height: rect.height,
        selected: selected.has(id),
      },
    ]
  })

  const lines = edges.flatMap((edge): RelationLine[] => {
    const from = placed.get(edge.from)
    const to = placed.get(edge.to)
    if (from === undefined || to === undefined) return []
    const ends = endsOf(from, edge.columns.at(-1), to, edge.targetColumns.at(-1), down)
    const kinds = cardinality(database, edge)
    const lit = subjects.size > 0 && touches(edge)
    return [
      {
        id: edge.id,
        type: 'relation',
        source: edge.from,
        target: edge.to,
        className: cx(lit && 'is-lit', subjects.size > 0 && !lit && 'is-dim'),
        zIndex: lit ? 1 : 0,
        data: {
          ...ends,
          sourceKind: kinds.source,
          targetKind: kinds.target,
          // Naming every line of a busy table at once would bury it.
          label:
            lit && (onPath || edges.filter(touches).length <= 6)
              ? `${named(edge.columns)} → ${named(edge.targetColumns)}`
              : undefined,
        },
      },
    ]
  })

  const asked = useRef(fit.turn)
  // Synchronises the viewport, which React Flow owns, with a fit that was asked for.
  useEffect(() => {
    if (flow === undefined || asked.current === fit.turn) return
    asked.current = fit.turn
    void flow.fitView({
      ...(fit.ids.length === 0 ? {} : { nodes: fit.ids.map((id) => ({ id })) }),
      padding: FIT_PADDING,
      maxZoom: 1,
      minZoom: fit.ids.length === 1 ? 0.9 : 0.2,
      duration: fitDuration(),
    })
  }, [flow, fit])

  const open = (instance: ReactFlowInstance<TableNode, RelationLine>): void => {
    setFlow(instance)
    onFlow(instance)
    const bounds = instance.getNodesBounds(nodes)
    const { clientWidth = 0, clientHeight = 0 } = container.current ?? {}
    const whole = Math.min(clientWidth / bounds.width, clientHeight / bounds.height) * 0.9
    const start = centre === undefined ? undefined : placed.get(centre)
    if (whole >= SMALLEST_READABLE || start === undefined) {
      void instance.fitView({ padding: FIT_PADDING, maxZoom: 1, minZoom: SMALLEST_READABLE })
      return
    }
    // As much of the drawing as fits, without losing the table it was opened around.
    const view = {
      width: clientWidth / SMALLEST_READABLE,
      height: clientHeight / SMALLEST_READABLE,
    }
    const towards = (middle: number, from: number, size: number, room: number): number => {
      const slack = Math.max(0, room / 2 - size / 2 - EDGE_ROOM)
      return Math.min(from + size / 2 + slack, Math.max(from + size / 2 - slack, middle))
    }
    void instance.setCenter(
      clientWidth < NARROW_CANVAS
        ? start.x + start.width / 2
        : towards(bounds.x + bounds.width / 2, start.x, start.width, view.width),
      // A table taller than the canvas is shown from its top.
      towards(
        bounds.y + bounds.height / 2,
        start.y,
        Math.min(start.height, view.height - 2 * EDGE_ROOM),
        view.height,
      ) -
        // Down a little, clear of the controls.
        CONTROLS_ROOM / 2 / SMALLEST_READABLE,
      { zoom: SMALLEST_READABLE },
    )
  }

  return (
    <div ref={container} data-expanded={expanded} className="schema-graph absolute inset-0">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={lines}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          onInit={open}
          onNodesChange={(changes) => {
            const moving = new Map(dragged)
            for (const change of changes) {
              if (change.type !== 'position' || change.dragging !== true) continue
              if (change.position !== undefined) moving.set(change.id, change.position)
            }
            if (moving.size > 0) setDragged(moving)
          }}
          onNodeDragStop={(_, _node, moved) => {
            onMove(new Map(moved.map((node) => [node.id, node.position])))
            setDragged(new Map())
          }}
          minZoom={0.15}
          maxZoom={1.75}
          zoomOnScroll={expanded}
          preventScrolling={expanded}
          zoomOnDoubleClick={false}
          nodeDragThreshold={4}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          disableKeyboardA11y
          onlyRenderVisibleElements={nodes.length > 60}
          onNodeMouseEnter={(event, node) => {
            // A tap also "enters", and would hide what it selected.
            if (event.nativeEvent instanceof MouseEvent) setHovered(node.id)
          }}
          onNodeMouseLeave={() => setHovered(undefined)}
          onNodeClick={(event, node) => {
            setHovered(undefined)
            onSelect(node.id, event.shiftKey || event.metaKey || event.ctrlKey)
          }}
          onNodeDoubleClick={(_, node) => onExpand(node.id)}
          onPaneClick={onClear}
          onNodeContextMenu={(event, node) => {
            event.preventDefault()
            onMenu(node.id, { x: event.clientX, y: event.clientY })
          }}
          onPaneContextMenu={(event) => {
            event.preventDefault()
            onMenu(undefined, { x: event.clientX, y: event.clientY })
          }}
        >
          <Controls showInteractive={false} />
          {nodes.length < MINIMAP_FROM || selected.size > 0 ? null : (
            <MiniMap
              pannable
              zoomable
              ariaLabel="Overview of the canvas"
              className="max-md:hidden"
            />
          )}
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}
