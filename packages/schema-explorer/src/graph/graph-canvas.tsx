/** The drawing itself: pan, zoom, drag and select over the placed tables. */
import {
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type ReactFlowInstance,
} from '@xyflow/react'
import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react'

import { cx } from '@quill/ui'

import { Name } from '../column-pairs.tsx'
import type { Database } from '../model.ts'
import type { Canvas, Position } from './canvas.ts'
import type { Rect, TableShape } from './geometry.ts'
import type { Edge } from './graph.ts'
import { cardinality } from './lines.ts'
import { labelSpot, linesAt, type Route } from './route/path.ts'
import { whileDragging, type Card } from './route/routes.ts'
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
export type TableDetails = Omit<TableNodeData, 'dim' | 'onPath' | 'lit'>

/** How near a line the pointer counts as on it, in the drawing's units. */
const REACH = 3
/** A label's size in the drawing's units: its monospace text and the paper round it. */
const LABEL_CHAR = 6.7
const LABEL_PADDING = 12
const LABEL_HEIGHT = 18
/** Lines named in the corner when there is no room to name them on the drawing. */
const MOST_CAPTIONS = 4

export interface FitRequest {
  /** Changes each time a fit is wanted. */
  readonly turn: number
  /** The tables to bring into view; all of them when empty. */
  readonly ids: readonly string[]
  /**
   * Still to be done. A fit asked for while the tables are being laid out waits
   * for the canvas that draws them.
   */
  readonly pending?: boolean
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
  readonly onFitted: () => void
  readonly onSelect: (id: string, additive: boolean) => void
  readonly onClear: () => void
  readonly onMove: (positions: ReadonlyMap<string, Position>) => void
  readonly onExpand: (id: string) => void
  readonly onMenu: (id: string | undefined, point: { x: number; y: number }) => void
  readonly onFlow: (flow: ReactFlowInstance<TableNode, RelationLine>) => void
  /** Filling the screen, where there is no page to scroll: the wheel moves the drawing. */
  readonly expanded: boolean
  /** The line of each key, by its id. */
  readonly routes: ReadonlyMap<string, Route>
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
  onFitted,
  onSelect,
  onClear,
  onMove,
  onExpand,
  onMenu,
  onFlow,
  expanded,
  routes,
}: GraphCanvasProps) {
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  // The lines under the pointer: one, or all that share the trunk it is on.
  const [traced, setTraced] = useState<readonly string[]>([])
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
          const rect: Card = {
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
  const pointed = traced.length > 0 || hovered !== undefined
  const subjects = traced.length > 0 ? new Set<string>() : hovered ? new Set([hovered]) : selected
  const onPath = !pointed && path.edges.size > 0
  const touches = (edge: Edge): boolean => {
    if (traced.length > 0) return traced.includes(edge.id)
    return onPath ? path.edges.has(edge.id) : subjects.has(edge.from) || subjects.has(edge.to)
  }
  const asking = subjects.size > 0 || traced.length > 0
  const related = new Set(onPath ? path.tables : subjects)
  // The columns at both ends of the lines lit.
  const columns = new Map<string, Set<string>>()
  const mark = (table: string, names: readonly string[]): void => {
    const known = columns.get(table) ?? new Set<string>()
    for (const name of names) known.add(name)
    columns.set(table, known)
  }
  for (const edge of asking ? edges : []) {
    if (!touches(edge)) continue
    related.add(edge.from)
    related.add(edge.to)
    mark(edge.from, edge.columns)
    mark(edge.to, edge.targetColumns)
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
          dim: asking && !related.has(id),
          onPath: path.tables.has(id),
          lit: columns.get(id),
        },
        position: { x: rect.x, y: rect.y },
        width: rect.width,
        height: rect.height,
        // Sizes are worked out here, so a redrawn node is never one still to be measured.
        measured: { width: rect.width, height: rect.height },
        selected: selected.has(id),
      },
    ]
  })

  const shown = whileDragging(placed, edges, routes, new Set(dragged.keys()))
  const few = edges.filter(touches).length <= 6
  // Names go where no table is, and not on one another.
  const taken: Rect[] = [...placed.values()]
  const captions: Edge[] = []
  const lines = edges.flatMap((edge): RelationLine[] => {
    const route = shown.get(edge.id)
    if (route === undefined) return []
    const kinds = cardinality(database, edge)
    const lit = asking && touches(edge)
    // Naming every line of a busy table at once would bury it.
    const text =
      lit && (onPath || few) ? `${named(edge.columns)} → ${named(edge.targetColumns)}` : undefined
    const spot =
      text === undefined
        ? undefined
        : labelSpot(
            route,
            { width: text.length * LABEL_CHAR + LABEL_PADDING, height: LABEL_HEIGHT },
            taken,
          )
    if (spot !== undefined) taken.push(spot)
    else if (text !== undefined) captions.push(edge)
    return [
      {
        id: edge.id,
        type: 'relation',
        source: edge.from,
        target: edge.to,
        className: cx(lit && 'is-lit', asking && !lit && 'is-dim'),
        zIndex: lit ? 1 : 0,
        data: {
          route,
          sourceKind: kinds.source,
          targetKind: kinds.target,
          label:
            spot === undefined || text === undefined
              ? undefined
              : { text, x: spot.x + spot.width / 2, y: spot.y + spot.height / 2 },
        },
      },
    ]
  })

  const trace = (event: { clientX: number; clientY: number }): void => {
    if (flow === undefined) return
    const at = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const found = linesAt(shown, at, REACH / Math.min(1, flow.getZoom()))
    if (found.join() !== traced.join()) setTraced(found)
  }

  const asked = useRef(fit.pending === true ? -1 : fit.turn)
  // Synchronises the viewport, which React Flow owns, with a fit that was asked for.
  useEffect(() => {
    if (flow === undefined || asked.current === fit.turn) return
    asked.current = fit.turn
    onFitted()
    void flow.fitView({
      ...(fit.ids.length === 0 ? {} : { nodes: fit.ids.map((id) => ({ id })) }),
      padding: FIT_PADDING,
      maxZoom: 1,
      minZoom: fit.ids.length === 1 ? 0.9 : 0.2,
      duration: fitDuration(),
    })
  }, [flow, fit, onFitted])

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

  /** A table reached by Tab while out of view is brought into it. */
  const bringIntoView = (event: FocusEvent): void => {
    const node = event.target.closest('.react-flow__node')
    const frame = container.current
    if (flow === undefined || node === null || frame === null) return
    if (!event.target.matches(':focus-visible')) return
    const [inner, outer] = [node.getBoundingClientRect(), frame.getBoundingClientRect()]
    if (
      inner.left >= outer.left &&
      inner.right <= outer.right &&
      inner.top >= outer.top &&
      inner.bottom <= outer.bottom
    ) {
      return
    }
    // The browser scrolls a hidden overflow to show what is focused, which pans twice.
    for (const each of frame.querySelectorAll('.react-flow, .react-flow__renderer')) {
      each.scrollTo?.(0, 0)
    }
    const zoom = flow.getZoom()
    void flow.fitView({
      nodes: [{ id: node.getAttribute('data-id') ?? '' }],
      minZoom: zoom,
      maxZoom: zoom,
      duration: fitDuration(),
    })
  }

  return (
    <div
      ref={container}
      data-expanded={expanded}
      className="schema-graph absolute inset-0"
      onFocus={bringIntoView}
    >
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
          onEdgeMouseMove={trace}
          onEdgeClick={trace}
          onEdgeMouseLeave={() => setTraced([])}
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
          onPaneClick={() => {
            setTraced([])
            onClear()
          }}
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
      {captions.length === 0 ? null : (
        <ul
          aria-label="Lines shown"
          className="pointer-events-none absolute end-2 bottom-8 z-10 flex max-w-[calc(100%-5rem)] flex-col gap-0.5 rounded-md border border-border-strong bg-surface-raised px-2 py-1 font-mono text-2xs text-foreground shadow-raised"
        >
          {captions.slice(0, MOST_CAPTIONS).map((edge) => (
            <li key={edge.id} className="wrap-break-word">
              <Name>{`${edge.from.replace(/^public\./, '')}.${named(edge.columns)}`}</Name>
              {' → '}
              <Name>{`${edge.to.replace(/^public\./, '')}.${named(edge.targetColumns)}`}</Name>
            </li>
          ))}
          {captions.length > MOST_CAPTIONS ? (
            <li className="text-muted">and {captions.length - MOST_CAPTIONS} more</li>
          ) : null}
        </ul>
      )}
    </div>
  )
}
