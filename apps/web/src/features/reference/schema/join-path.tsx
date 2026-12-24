import { useState } from 'react'

import { Button, Callout, CodeBlock, Combobox, SwapIcon } from '@quill/ui'

import { plural } from './plural.ts'
import { CopyButton } from './copy-button.tsx'
import type { Database } from './model.ts'
import { crossesHub, findPath, joinSql } from './path.ts'
import { searchSchema } from './search.ts'
import { useGoToView, ViewLink } from './view-link.tsx'

const OFFERED = 20

/** Picks two tables and shows how to join them along their foreign keys. */
export function JoinPath({
  database,
  from,
  to,
}: {
  readonly database: Database
  readonly from: string | undefined
  readonly to: string | undefined
}) {
  const go = useGoToView()
  const start = from !== undefined && database.byId.has(from) ? from : undefined
  const end = to !== undefined && database.byId.has(to) ? to : undefined
  const set = (next: { from?: string | undefined; to?: string | undefined }): void => {
    go(
      {
        view: 'path',
        ...(next.from === undefined ? {} : { from: next.from }),
        ...(next.to === undefined ? {} : { to: next.to }),
      },
      { replace: true },
    )
  }
  const steps =
    start === undefined || end === undefined ? undefined : findPath(database, start, end)

  return (
    <section aria-labelledby="schema-path" className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 id="schema-path" className="text-base font-semibold text-foreground">
          Join path
        </h3>
        <p className="text-xs text-muted">
          The shortest route between two tables along their foreign keys.
        </p>
      </div>
      <div className="grid items-end gap-2 @lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <TablePicker
          key={`from ${start ?? ''}`}
          label="From table"
          database={database}
          selected={start}
          onSelect={(id) => set({ from: id, to: end })}
        />
        <Button
          variant="secondary"
          iconStart={<SwapIcon />}
          disabled={start === undefined && end === undefined}
          onClick={() => set({ from: end, to: start })}
          className="@max-lg:w-fit"
        >
          Swap
        </Button>
        <TablePicker
          key={`to ${end ?? ''}`}
          label="To table"
          database={database}
          selected={end}
          onSelect={(id) => set({ from: start, to: id })}
        />
      </div>

      {steps === undefined || start === undefined ? (
        <p className="text-sm text-muted">Choose both tables to see the joins.</p>
      ) : steps === null ? (
        <Callout tone="info" title="No path">
          No chain of foreign keys connects these two tables.
        </Callout>
      ) : (
        <>
          {crossesHub(database, steps) ? (
            <Callout tone="warning" title="This path goes through a hub table">
              The only route passes a table most others reference, so the rows it joins may share
              nothing but that. Check the join before relying on it.
            </Callout>
          ) : null}
          <p className="text-sm text-muted">{plural(steps.length, 'join')}</p>
          <ol className="flex flex-wrap items-center gap-1.5 text-xs">
            {[start, ...steps.map((step) => step.to)].map((id, index) => (
              <li key={id} className="flex items-center gap-1.5">
                {index === 0 ? null : (
                  <span aria-hidden="true" className="text-muted">
                    →
                  </span>
                )}
                <ViewLink
                  to={{ view: 'table', table: id }}
                  className="rounded-md bg-surface px-2 py-1 font-mono text-foreground hover:bg-accent-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2.5"
                >
                  {id}
                </ViewLink>
              </li>
            ))}
          </ol>
          <CodeBlock
            label="Join SQL"
            source="SQL"
            actions={<CopyButton text={joinSql(database, start, steps)}>Copy SQL</CopyButton>}
          >
            {joinSql(database, start, steps)}
          </CodeBlock>
        </>
      )}
    </section>
  )
}

/** A table chosen by typing part of its name or description. */
function TablePicker({
  label,
  database,
  selected,
  onSelect,
}: {
  readonly label: string
  readonly database: Database
  readonly selected: string | undefined
  readonly onSelect: (id: string) => void
}) {
  const [value, setValue] = useState(selected ?? '')
  const typed = value === selected ? '' : value
  const matches =
    typed.trim() === ''
      ? database.tables.map((table) => table.id)
      : searchSchema(database, [], typed, Number.POSITIVE_INFINITY)
          .filter((result) => result.kind === 'table')
          .map((result) => result.table)
  return (
    <Combobox
      label={label}
      value={value}
      onValueChange={setValue}
      opens="on-request"
      groups={[
        {
          id: 'tables',
          label: 'Tables',
          options: matches.slice(0, OFFERED).map((id) => ({
            id,
            label: <code className="font-mono text-xs">{id}</code>,
          })),
        },
      ]}
      notice={matches.length === 0 ? 'Nothing matches.' : undefined}
      onSelect={(id) => {
        setValue(id)
        onSelect(id)
      }}
    />
  )
}
