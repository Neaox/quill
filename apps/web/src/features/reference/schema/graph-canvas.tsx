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
import { useMemo, useState } from 'react'

import { cx, useNarrowScreen } from '@quill/ui'

import { keyColumns, type Graph, type GraphNode } from './graph.ts'
import { layoutGraph } from './layout.ts'
import type { Column } from './model.ts'
import { ViewLink } from './view-link.tsx'

import '@xyflow/react/dist/base.css'
import './graph.css'

const NODE_WIDTH = 272
const HEADER_HEIGHT = 34
const ROW_HEIGHT = 22
const EDGE_PADDING = 10

// A mapped type, not the interface itself: React Flow requires a `Record`.
type TableNodeData = { readonly [K in keyof GraphNode]: GraphNode[K] } & {
  readonly columns: readonly Column[]
  readonly hidden: number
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
      className="schema-node w-full overflow-hidden rounded-lg border border-border-strong bg-surface-raised text-start shadow-raised data-[focus=true]:border-2 data-[focus=true]:border-accent data-[outside=true]:border-dashed data-[outside=true]:bg-background"
      // Tabbing to a table off the edge of the canvas brings it into view.
      onFocus={(event) => {
        if (!event.target.matches(':focus-visible')) return
        void flow.setCenter(
          positionAbsoluteX + NODE_WIDTH / 2,
          positionAbsoluteY + heightOf(data) / 2,
          { zoom: flow.getZoom() },
        )
      }}
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="flex h-8.5 items-center gap-1 border-b border-border bg-surface px-2.5">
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
            <li key={column.name} className="flex h-5.5 items-center gap-1.5 px-2.5 text-xs">
              <span className="w-5 shrink-0 font-mono text-muted">
                {column.primaryKey ? 'PK' : foreign.has(column.name) ? 'FK' : ''}
              </span>
              <span className="min-w-0 grow truncate font-mono text-foreground">{column.name}</span>
              <span className="max-w-24 truncate font-mono text-muted">{column.type}</span>
            </li>
          ))}
          {data.hidden > 0 ? (
            <li className="flex h-5.5 items-center px-2.5 ps-9 text-2xs text-muted">
              + {data.hidden} more
            </li>
          ) : null}
        </ul>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  )
}

const NODE_TYPES = { table: TableBox }

/** The drawn graph: pan, zoom, fit and a minimap over the laid-out tables. */
export function GraphCanvas({
  graph,
  allColumns,
  hiddenHubs,
  onOpen,
}: {
  readonly graph: Graph
  readonly allColumns: boolean
  /** Hub tables whose links are not drawn, so their key columns are left out too. */
  readonly hiddenHubs: ReadonlySet<string> | undefined
  readonly onOpen: (table: string) => void
}) {
  const [active, setActive] = useState<string | undefined>(undefined)
  const narrow = useNarrowScreen()

  const nodes = useMemo(() => {
    const data = graph.nodes.map((node): TableNodeData => {
      const columns = allColumns ? node.table.columns : keyColumns(node.table, hiddenHubs)
      return { ...node, columns, hidden: node.table.columns.length - columns.length }
    })
    const positions = layoutGraph(
      data.map((item) => ({ id: item.table.id, width: NODE_WIDTH, height: heightOf(item) })),
      graph.edges,
    )
    return data.map((item): TableNode => ({
      id: item.table.id,
      type: 'table',
      data: item,
      position: positions.get(item.table.id) ?? { x: 0, y: 0 },
      width: NODE_WIDTH,
      height: heightOf(item),
    }))
  }, [graph, allColumns, hiddenHubs])

  const edges = graph.edges.map((edge): Edge => {
    const lit = active !== undefined && (edge.from === active || edge.to === active)
    return {
      id: edge.id,
      source: edge.from,
      target: edge.to,
      className: cx(lit && 'is-lit', active !== undefined && !lit && 'is-dim'),
      zIndex: lit ? 1 : 0,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    }
  })

  // A phone cannot show a large graph legibly, so it starts on one table: the one
  // asked for, or the domain's most connected.
  const degree = (node: GraphNode): number =>
    graph.edges.filter((edge) => edge.from === node.table.id || edge.to === node.table.id).length
  const start =
    graph.nodes.find((node) => node.focus) ??
    graph.nodes
      .filter((node) => !node.outside)
      .toSorted((left, right) => degree(right) - degree(left))[0]

  return (
    <div
      role="group"
      aria-label="Graph of tables"
      className="schema-graph h-[75svh] min-h-96 w-full overflow-hidden rounded-lg border border-border bg-background"
    >
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{
            padding: 0.08,
            maxZoom: 1,
            // Below this the column names cannot be read; a wider graph is panned.
            minZoom: narrow ? 0.55 : 0.7,
            ...(narrow && start !== undefined ? { nodes: [{ id: start.table.id }] } : {}),
          }}
          minZoom={0.15}
          maxZoom={1.75}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          zoomOnDoubleClick={false}
          onNodeMouseEnter={(_, node) => setActive(node.id)}
          onNodeMouseLeave={() => setActive(undefined)}
          onFocus={(event) => {
            const node = (event.target as Element).closest('.react-flow__node')
            setActive(node?.getAttribute('data-id') ?? undefined)
          }}
          onNodeClick={(event, node) => {
            // A link inside the node has already gone where it points.
            if ((event.target as Element).closest('a') === null) onOpen(node.id)
          }}
        >
          <Controls showInteractive={false} />
          {narrow ? null : <MiniMap pannable zoomable ariaLabel="Overview of the graph" />}
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}
