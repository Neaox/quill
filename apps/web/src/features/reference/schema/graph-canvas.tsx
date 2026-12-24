import {
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react'
import { useMemo, useRef, useState } from 'react'

import { cx, useNarrowScreen } from '@quill/ui'

import { keyColumns, type Graph, type GraphNode } from './graph.ts'
import { layoutGraph, layoutNeighbourhood } from './layout.ts'
import type { Column } from './model.ts'
import { ViewLink } from './view-link.tsx'

import '@xyflow/react/dist/base.css'
import './graph.css'

const NODE_WIDTH = 272
const SHORT_WIDTH = 224
/** Two of these and the space between them fit a phone. */
const STACKED_WIDTH = 200
const HEADER_HEIGHT = 34
const ROW_HEIGHT = 22
const EDGE_PADDING = 10
/** With more tables than this, all but the focus are drawn as their names alone. */
const MOST_WITH_COLUMNS = 12
/** Tables are opened on between these zooms: smaller and the column names cannot be read. */
const READABLE = 1
const SMALLEST_READABLE = 0.75
/** The space between the focus and the column of tables beside it. */
const BESIDE = 96

// A mapped type, not the interface itself: React Flow requires a `Record`.
type TableNodeData = { readonly [K in keyof GraphNode]: GraphNode[K] } & {
  readonly columns: readonly Column[]
  readonly hidden: number
  readonly width: number
  /** Lines run top to bottom, for a neighbourhood stacked on a narrow screen. */
  readonly stacked: boolean
}
type TableNode = Node<TableNodeData, 'table'>

const heightOf = (data: TableNodeData): number =>
  HEADER_HEIGHT +
  (data.columns.length + (data.hidden > 0 ? 1 : 0)) * ROW_HEIGHT +
  (data.columns.length + data.hidden > 0 ? EDGE_PADDING : 0)

function TableBox({ data, id, positionAbsoluteX, positionAbsoluteY }: NodeProps<TableNode>) {
  const flow = useReactFlow()
  const foreign = new Set(data.table.foreignKeys.flatMap((key) => key.columns))
  return (
    <div
      data-focus={data.focus}
      data-outside={data.outside}
      className="schema-node w-full rounded-lg border border-border-strong bg-surface-raised text-start shadow-raised data-[focus=true]:border-2 data-[focus=true]:border-accent data-[outside=true]:border-dashed data-[outside=true]:bg-background"
      // Tabbing to a table off the edge of the canvas brings it into view.
      onFocus={(event) => {
        if (!event.target.matches(':focus-visible')) return
        void flow.setCenter(
          positionAbsoluteX + data.width / 2,
          positionAbsoluteY + heightOf(data) / 2,
          { zoom: flow.getZoom() },
        )
      }}
    >
      <Handle
        type="target"
        position={data.stacked ? Position.Top : Position.Left}
        isConnectable={false}
      />
      <div className="flex h-8.5 items-center gap-1 rounded-t-lg border-b border-border bg-surface px-2.5">
        <ViewLink
          to={{ view: 'table', table: id }}
          title={data.table.comment ?? id}
          className="min-w-0 grow truncate rounded-sm font-mono text-xs font-semibold text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
        >
          {data.table.schema === 'public' ? data.table.name : id}
        </ViewLink>
        {data.focus ? null : (
          <ViewLink
            to={{ view: 'graph', table: id }}
            aria-label={`Centre the graph on ${id}`}
            title="Centre the graph here"
            className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-sm text-muted hover:bg-surface-raised hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            ⌖
          </ViewLink>
        )}
      </div>
      {data.columns.length + data.hidden === 0 ? null : (
        <ul className="py-1.25">
          {data.columns.map((column) => (
            <li
              key={column.name}
              className="relative flex h-5.5 items-center gap-1.5 px-2.5 text-xs"
            >
              {data.stacked ? null : (
                <Handle
                  type="target"
                  id={column.name}
                  position={Position.Left}
                  isConnectable={false}
                />
              )}
              <span className="w-5 shrink-0 font-mono text-muted">
                {column.primaryKey ? 'PK' : foreign.has(column.name) ? 'FK' : ''}
              </span>
              <span className="min-w-0 grow truncate font-mono text-foreground">{column.name}</span>
              <span className="max-w-24 truncate font-mono text-muted">{column.type}</span>
              {data.stacked ? null : (
                <Handle
                  type="source"
                  id={column.name}
                  position={Position.Right}
                  isConnectable={false}
                />
              )}
            </li>
          ))}
          {data.hidden > 0 ? (
            <li className="flex h-5.5 items-center px-2.5 ps-9 text-2xs text-muted">
              + {data.hidden} more
            </li>
          ) : null}
        </ul>
      )}
      <Handle
        type="source"
        position={data.stacked ? Position.Bottom : Position.Right}
        isConnectable={false}
      />
    </div>
  )
}

const NODE_TYPES = { table: TableBox }

export interface GraphCanvasProps {
  readonly graph: Graph
  readonly allColumns: boolean
  /** Hub tables whose links are not drawn, so their key columns are left out too. */
  readonly hiddenHubs: ReadonlySet<string> | undefined
  readonly onOpen: (table: string) => void
  /** Filling a dialog, where there is no page to scroll, the wheel and a finger move the graph. */
  readonly expanded?: boolean
}

/** The drawn graph: pan, zoom, fit and a minimap over the laid-out tables. */
export function GraphCanvas({
  graph,
  allColumns,
  hiddenHubs,
  onOpen,
  expanded = false,
}: GraphCanvasProps) {
  const [hovered, setHovered] = useState<string | undefined>(undefined)
  const [picked, setPicked] = useState<string | undefined>(undefined)

  const focus = graph.nodes.find((node) => node.focus)?.table.id
  const compact = !allColumns && graph.nodes.length > MOST_WITH_COLUMNS
  const stacked = useNarrowScreen() && focus !== undefined

  const { nodes, positions, shown } = useMemo(() => {
    const data = graph.nodes.map((node): TableNodeData => {
      const short = compact && !node.focus
      const columns = short
        ? []
        : allColumns
          ? node.table.columns
          : keyColumns(node.table, hiddenHubs)
      return {
        ...node,
        columns,
        hidden: short ? 0 : node.table.columns.length - columns.length,
        width: short ? (stacked ? STACKED_WIDTH : SHORT_WIDTH) : NODE_WIDTH,
        stacked,
      }
    })
    const boxes = data.map((item) => ({
      id: item.table.id,
      width: item.width,
      height: heightOf(item),
    }))
    const placed =
      focus === undefined
        ? layoutGraph(boxes, graph.edges)
        : layoutNeighbourhood(focus, boxes, graph.edges, { stacked })
    return {
      positions: placed,
      shown: new Map(
        data.map((item) => [
          item.table.id,
          new Set(stacked ? [] : item.columns.map((column) => column.name)),
        ]),
      ),
      nodes: data.map((item): TableNode => ({
        id: item.table.id,
        type: 'table',
        data: item,
        position: placed.get(item.table.id) ?? { x: 0, y: 0 },
        width: item.width,
        height: heightOf(item),
      })),
    }
  }, [graph, allColumns, hiddenHubs, focus, compact, stacked])

  // Keys between the same two tables are one line, so that neither hides the other.
  const lines = [...Map.groupBy(graph.edges, (edge) => `${edge.from}>${edge.to}`)]
  const edges = lines.flatMap(([id, keys]): Edge[] => {
    const [first] = keys
    if (first === undefined) return []
    const lit =
      id === picked || (hovered !== undefined && (first.from === hovered || first.to === hovered))
    // Hovering the focus would label every line at once; its neighbours and lines say which.
    const labelled = id === picked || (lit && hovered !== focus)
    const column = first.columns[0]
    const target = first.targetColumns[0]
    return [
      {
        id,
        source: first.from,
        target: first.to,
        sourceHandle:
          column !== undefined && shown.get(first.from)?.has(column) === true ? column : null,
        targetHandle:
          target !== undefined && shown.get(first.to)?.has(target) === true ? target : null,
        ...(labelled
          ? {
              label: keys
                .map((key) => `${key.columns.join(', ')} → ${key.targetColumns.join(', ')}`)
                .join('; '),
            }
          : {}),
        className: cx(lit && 'is-lit', (hovered ?? picked) !== undefined && !lit && 'is-dim'),
        zIndex: lit ? 1 : 0,
        interactionWidth: 16,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      },
    ]
  })

  // What the view opens on: the table asked for, or the domain's most connected.
  const degree = (id: string): number =>
    graph.edges.filter((edge) => edge.from === id || edge.to === id).length
  const start =
    focus ??
    graph.nodes
      .filter((node) => !node.outside)
      .toSorted((left, right) => degree(right.table.id) - degree(left.table.id))[0]?.table.id
  const startNode = nodes.find((node) => node.id === start)

  // A finger dragging an inline graph scrolls the page; a mouse drag pans it.
  const coarse = window.matchMedia?.('(pointer: coarse)').matches === true

  const container = useRef<HTMLDivElement>(null)

  return (
    <div
      ref={container}
      role="group"
      aria-label="Graph of tables"
      data-expanded={expanded}
      className="schema-graph h-[62svh] min-h-96 w-full overflow-hidden rounded-lg border border-border bg-background data-[expanded=true]:h-[calc(100dvh-7rem)]"
    >
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onInit={(flow) => {
            if (startNode === undefined) return
            const at = positions.get(startNode.id) ?? { x: 0, y: 0 }
            const width = startNode.width ?? NODE_WIDTH
            // Room for the table and a column on either side of it, while it stays readable.
            const wanted = stacked
              ? 2 * STACKED_WIDTH + 24
              : width + 2 * (BESIDE + SHORT_WIDTH) + 24
            const zoom = Math.max(
              SMALLEST_READABLE,
              Math.min(READABLE, (container.current?.clientWidth || wanted) / wanted),
            )
            // A table taller than the canvas is shown from its top.
            void flow.setCenter(at.x + width / 2, at.y + Math.min(startNode.height ?? 0, 360) / 2, {
              zoom,
            })
          }}
          minZoom={0.3}
          maxZoom={1.75}
          zoomOnScroll={expanded}
          preventScrolling={expanded}
          panOnDrag={expanded || !coarse}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          zoomOnDoubleClick={false}
          onNodeMouseEnter={(_, node) => setHovered(node.id)}
          onNodeMouseLeave={() => setHovered(undefined)}
          onEdgeClick={(_, edge) => setPicked(edge.id === picked ? undefined : edge.id)}
          onPaneClick={() => setPicked(undefined)}
          onFocus={(event) => {
            const node = (event.target as Element).closest('.react-flow__node')
            setHovered(node?.getAttribute('data-id') ?? undefined)
          }}
          onNodeClick={(event, node) => {
            // A link inside the node has already gone where it points.
            if ((event.target as Element).closest('a') === null) onOpen(node.id)
          }}
        >
          <Controls showInteractive={false} />
          <MiniMap pannable zoomable ariaLabel="Overview of the graph" className="max-sm:hidden" />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}
