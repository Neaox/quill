import { BaseEdge, type Edge, type EdgeProps } from '@xyflow/react'
import { memo } from 'react'

import type { End } from './geometry.ts'
import { linePath, markAt, type Cardinality } from './lines.ts'

export type RelationData = {
  readonly source: End
  readonly target: End
  readonly sourceKind: Cardinality
  readonly targetKind: Cardinality
  /** The columns, shown while the line is the subject. */
  readonly label: string | undefined
}
export type RelationLine = Edge<RelationData, 'relation'>

export const Relation = memo(function Relation({ id, data }: EdgeProps<RelationLine>) {
  if (data === undefined) return null
  const { path, labelX, labelY } = linePath(data.source, data.target)
  const marks = [
    ['source', markAt(data.source, data.sourceKind)],
    ['target', markAt(data.target, data.targetKind)],
  ] as const
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={16}
        {...(data.label === undefined ? {} : { label: data.label, labelX, labelY })}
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
