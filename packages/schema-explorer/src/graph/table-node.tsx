/** A table on the canvas: its name, its domain, its columns and what it can do. */
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { createContext, memo, useContext } from 'react'

import { KeyMark } from '../key-mark.tsx'
import { keysOf } from '../keys.ts'
import type { Table } from '../model.ts'
import type { TableShape } from './geometry.ts'

export type TableNodeData = {
  readonly table: Table
  readonly shape: TableShape
  readonly title: string
  readonly domain: string
  /** Which of the domain colours, or none when domains are not coloured. */
  readonly hue: number | undefined
  readonly centre: boolean
  readonly pinned: boolean
  readonly dim: boolean
  readonly onPath: boolean
  /** Columns at an end of a relationship being pointed at. */
  readonly lit: ReadonlySet<string> | undefined
  /** Neighbours that expanding would add, and that collapsing would take off. */
  readonly more: number
  readonly fewer: number
}
export type TableNode = Node<TableNodeData, 'table'>

export interface NodeActions {
  readonly select: (id: string, additive: boolean) => void
  readonly expand: (id: string) => void
  readonly collapse: (id: string) => void
  readonly menu: (id: string, box: DOMRect) => void
}

export const NodeActionsContext = createContext<NodeActions | undefined>(undefined)

const action =
  'nodrag inline-flex h-6 min-w-6 shrink-0 cursor-pointer items-center justify-center rounded-sm px-1 text-2xs font-semibold text-muted hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:outline-focus-ring pointer-coarse:h-9 pointer-coarse:min-w-9'

export const TableBox = memo(function TableBox({ id, data, selected }: NodeProps<TableNode>) {
  const actions = useContext(NodeActionsContext)
  const { table, shape } = data
  return (
    <div
      title={table.comment}
      data-focus={data.centre}
      data-selected={selected}
      data-dim={data.dim}
      data-path={data.onPath}
      data-hue={data.hue}
      className="schema-node flex size-full flex-col overflow-hidden rounded-lg border border-border-strong bg-surface-raised text-start shadow-raised data-[dim=true]:opacity-35 data-[focus=true]:border-accent data-[path=true]:border-accent data-[selected=true]:border-accent data-[selected=true]:ring-2 data-[selected=true]:ring-accent"
    >
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <div className="schema-node-header flex h-11.5 shrink-0 items-center gap-0.5 bg-surface ps-2.5 pe-1">
        <div className="flex min-w-0 grow flex-col">
          <button
            type="button"
            aria-pressed={selected}
            onClick={(event) => {
              event.stopPropagation()
              actions?.select(id, event.shiftKey || event.metaKey || event.ctrlKey)
            }}
            aria-label={`${id}, ${data.domain}${data.pinned ? ', pinned' : ''}`}
            className="min-w-0 cursor-pointer truncate rounded-sm text-start font-mono text-xs font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            {data.title}
          </button>
          <span className="truncate text-2xs text-muted">
            {data.pinned ? 'Pinned · ' : ''}
            {table.kind === 'view' ? 'View · ' : ''}
            {data.domain}
          </span>
        </div>
        {data.more > 0 ? (
          <button
            type="button"
            aria-label={`Expand ${id}: add ${data.more} joined`}
            title={`Add ${data.more} joined tables`}
            onClick={(event) => {
              event.stopPropagation()
              actions?.expand(id)
            }}
            className={action}
          >
            +{data.more}
          </button>
        ) : data.fewer > 0 ? (
          <button
            type="button"
            aria-label={`Collapse ${id}: remove ${data.fewer} joined`}
            title={`Remove ${data.fewer} joined tables`}
            onClick={(event) => {
              event.stopPropagation()
              actions?.collapse(id)
            }}
            className={action}
          >
            −{data.fewer}
          </button>
        ) : null}
        <button
          type="button"
          aria-label={`Actions for ${id}`}
          aria-haspopup="menu"
          onClick={(event) => {
            event.stopPropagation()
            actions?.menu(id, event.currentTarget.getBoundingClientRect())
          }}
          className={action}
        >
          ⋯
        </button>
      </div>
      {shape.columns.length + shape.unlisted === 0 ? null : (
        <ul className="border-t border-border py-1">
          {shape.columns.map((column) => (
            <li
              key={column.name}
              data-lit={data.lit?.has(column.name) === true}
              className="flex h-5.5 items-center gap-1.5 px-2.5 text-2xs data-[lit=true]:bg-surface data-[lit=true]:font-semibold"
            >
              <span className="flex w-8.5 shrink-0 gap-0.5">
                {keysOf(table, column).map((kind) => (
                  <KeyMark key={kind} kind={kind} />
                ))}
              </span>
              <span className="min-w-0 grow truncate font-mono text-foreground">{column.name}</span>
              <span className="max-w-24 shrink-0 truncate font-mono text-muted">
                {column.type}
                {column.nullable ? (
                  <>
                    <span aria-hidden="true">?</span>
                    <span className="sr-only">, can be null</span>
                  </>
                ) : null}
              </span>
            </li>
          ))}
          {shape.unlisted > 0 ? (
            <li className="flex h-5.5 items-center px-2.5 ps-12.5 text-2xs text-muted">
              + {shape.unlisted} more
            </li>
          ) : null}
        </ul>
      )}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  )
})
