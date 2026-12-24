import { BaseEdge, type Edge, type EdgeProps } from '@xyflow/react'
import { memo } from 'react'

import { endOf, markAt, type Cardinality } from './lines.ts'
import { roundedPath, type Route } from './route/path.ts'

export type RelationData = {
  readonly route: Route
  readonly sourceKind: Cardinality
  readonly targetKind: Cardinality
  /** The columns, shown while the line is the subject, and where clear of the tables. */
  readonly label: { readonly text: string; readonly x: number; readonly y: number } | undefined
}
export type RelationLine = Edge<RelationData, 'relation'>

export const Relation = memo(function Relation({ id, data }: EdgeProps<RelationLine>) {
  if (data === undefined) return null
  const { route } = data
  const [first, second] = route
  const last = route.at(-1)
  const before = route.at(-2)
  if (!first || !second || !last || !before) return null
  const path = roundedPath(route)
  const marks = [
    ['source', markAt(endOf(first, second), data.sourceKind)],
    ['target', markAt(endOf(last, before), data.targetKind)],
  ] as const
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={16}
        {...(data.label === undefined
          ? {}
          : { label: data.label.text, labelX: data.label.x, labelY: data.label.y })}
      />
      {marks.map(([end, mark]) => (
        <g key={end} className="schema-mark">
          <path d={mark.lines} />
          {mark.ring === undefined ? null : <circle cx={mark.ring.x} cy={mark.ring.y} r={3.5} />}
        </g>
      ))}
    </>
  )
})
