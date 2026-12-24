/** What the selected tables have to do with each other: the join, and its SQL. */
import { Button } from '@quill/ui'

import { CopyButton } from '../copy-button.tsx'
import type { Database } from '../model.ts'
import { crossesHub, fanOut, joinSql, type Route } from '../path.ts'
import { plural } from '../plural.ts'

export function SelectionBar({
  database,
  selected,
  steps,
  unreached,
  missing,
  onAddMissing,
  onIsolate,
  onHide,
  onClear,
}: {
  readonly database: Database
  /** In the order they were selected: the query starts from the first. */
  readonly selected: readonly string[]
  readonly steps: Route
  readonly unreached: readonly string[]
  /** Tables the join passes through that are not on the canvas. */
  readonly missing: readonly string[]
  readonly onAddMissing: () => void
  readonly onIsolate: () => void
  readonly onHide: () => void
  readonly onClear: () => void
}) {
  const [first = ''] = selected
  const note =
    unreached.length > 0
      ? `No chain of foreign keys reaches ${unreached.join(', ')}.`
      : crossesHub(database, steps)
        ? 'This join goes through a hub table. Check it before relying on it.'
        : fanOut(steps) === undefined
          ? undefined
          : `This join fans out at ${fanOut(steps)}.`
  return (
    <section
      aria-label="Selected tables"
      className="absolute inset-x-2 bottom-2 z-10 mx-auto flex w-fit max-w-[calc(100%-1rem)] flex-col gap-1.5 rounded-lg border border-border-strong bg-surface-raised px-3 py-2 shadow-overlay"
    >
      <p className="text-xs text-foreground" role="status">
        <strong>{plural(selected.length, 'table')} selected</strong>
        {steps.length === 0 ? '' : ` · joined by ${plural(steps.length, 'join')}`}
      </p>
      {note === undefined ? null : <p className="text-2xs text-warning-ink">{note}</p>}
      <div className="flex flex-wrap gap-1.5">
        {steps.length === 0 ? null : (
          <CopyButton text={joinSql(database, first, steps)}>Copy join SQL</CopyButton>
        )}
        {missing.length === 0 ? null : (
          <Button variant="secondary" size="sm" onClick={onAddMissing}>
            Add {plural(missing.length, 'table')} on the way
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={onIsolate}>
          Isolate
        </Button>
        <Button variant="secondary" size="sm" onClick={onHide}>
          Hide
        </Button>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
    </section>
  )
}
