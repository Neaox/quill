import { useState } from 'react'

import {
  Button,
  Callout,
  ChevronDownIcon,
  ChoiceMenu,
  CodeBlock,
  Combobox,
  SwapIcon,
} from '@quill/ui'

import { ColumnPairs, Name } from './column-pairs.tsx'
import { CopyButton } from './copy-button.tsx'
import type { Database } from './model.ts'
import { crossesHub, fanOut, findRoutes, joinSql, keepsRows, withKeys, type Route } from './path.ts'
import { plural } from './plural.ts'
import { searchSchema } from './search.ts'
import { chipStyle } from './styles.ts'
import { useGoToView, ViewLink } from './navigation.tsx'
import type { ExplorerState } from './view-state.ts'

const OFFERED = 20

/** `0.1-2.1`: step 0 uses its second key, step 2 its second. */
const readPicks = (value: string | undefined): ReadonlyMap<number, number> =>
  new Map(
    (value?.split('-') ?? []).flatMap((pair) => {
      const [step, choice] = pair.split('.').map(Number)
      return step !== undefined && choice !== undefined && step >= 0 && choice > 0
        ? [[step, choice] as const]
        : []
    }),
  )

const writePicks = (picks: ReadonlyMap<number, number>): string | undefined => {
  const pairs = [...picks]
    .filter(([, choice]) => choice > 0)
    .map(([step, choice]) => `${step}.${choice}`)
  return pairs.length === 0 ? undefined : pairs.join('-')
}

/** Picks two tables and shows how to join them along their foreign keys. */
export function JoinPath({
  database,
  search,
}: {
  readonly database: Database
  readonly search: ExplorerState
}) {
  const go = useGoToView()
  const { from, to } = search
  const start = from !== undefined && database.byId.has(from) ? from : undefined
  const end = to !== undefined && database.byId.has(to) ? to : undefined
  const set = (next: {
    from?: string | undefined
    to?: string | undefined
    route?: number | undefined
    keys?: string | undefined
  }): void => {
    go(
      {
        view: 'path',
        ...(next.from === undefined ? {} : { from: next.from }),
        ...(next.to === undefined ? {} : { to: next.to }),
        ...(next.route === undefined || next.route === 0 ? {} : { route: next.route }),
        ...(next.keys === undefined ? {} : { keys: next.keys }),
      },
      { replace: true },
    )
  }
  const routes =
    start === undefined || end === undefined ? undefined : findRoutes(database, start, end)
  const chosen = Math.min(search.route ?? 0, Math.max((routes?.length ?? 1) - 1, 0))
  const picks = readPicks(search.keys)
  const route = routes?.[chosen]
  const steps = route === undefined ? undefined : withKeys(route, picks)

  return (
    <section
      aria-labelledby="schema-path"
      className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4"
    >
      <div>
        <h3 id="schema-path" tabIndex={-1} className="text-base font-semibold text-foreground">
          Join path
        </h3>
        <p className="text-xs text-muted">
          Routes between two tables along their foreign keys, best first.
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

      {routes === undefined || start === undefined ? (
        <p className="text-sm text-muted">Choose both tables to see the joins.</p>
      ) : steps === undefined ? (
        <Callout tone="info" title="No path">
          No chain of foreign keys connects these two tables.
        </Callout>
      ) : (
        <>
          {routes.length > 1 ? (
            <div role="group" aria-label="Route" className="flex flex-col gap-1.5">
              {routes.map((each, index) => (
                <ViewLink
                  key={each.map((step) => step.to).join()}
                  to={{ view: 'path', from: start, to: end ?? start, route: index }}
                  aria-current={index === chosen ? 'page' : undefined}
                  className={chipStyle({ shape: 'row' })}
                >
                  <span className="shrink-0 font-semibold">{plural(each.length, 'join')}</span>
                  {each.length < 2 ? (
                    <span className="text-muted">direct</span>
                  ) : (
                    <span className="flex min-w-0 flex-col font-mono wrap-break-word text-muted">
                      {each.slice(0, -1).map((step) => (
                        <span key={step.to}>
                          via <Name>{step.to}</Name>
                        </span>
                      ))}
                    </span>
                  )}
                </ViewLink>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">{plural(steps.length, 'join')}</p>
          )}
          <Warnings database={database} steps={steps} />
          <ol className="flex flex-col gap-1.5 text-xs">
            {steps.map((step, index) => (
              <li key={step.to} className="flex flex-col gap-1 rounded-lg bg-surface px-3 py-2">
                <span className="flex flex-col font-mono wrap-break-word">
                  <ViewLink to={{ view: 'table', table: step.from }}>
                    <Name>{step.from}</Name>
                  </ViewLink>
                  <span className="text-muted">
                    joins{' '}
                    <ViewLink to={{ view: 'table', table: step.to }}>
                      <Name>{step.to}</Name>
                    </ViewLink>
                  </span>
                </span>
                {keepsRows(database, step) ? (
                  <span className="text-muted">
                    {step.edge.from === step.from ? 'Optional key' : 'May have none'}: LEFT JOIN
                  </span>
                ) : null}
                <ColumnPairs
                  columns={step.edge.columns}
                  targetColumns={step.edge.targetColumns}
                  from={step.edge.from}
                  to={step.edge.to}
                />
                {step.choices.length > 1 ? (
                  <ChoiceMenu
                    label={`Key for ${step.from} to ${step.to}`}
                    value={String(picks.get(index) ?? 0)}
                    options={step.choices.map((edge, choice) => ({
                      value: String(choice),
                      label: `${edge.from}: ${edge.columns.join(', ')}`,
                    }))}
                    onValueChange={(value) =>
                      set({
                        from: start,
                        to: end,
                        route: chosen,
                        keys: writePicks(new Map(picks).set(index, Number(value))),
                      })
                    }
                    trigger={
                      <Button variant="secondary" size="sm" iconEnd={<ChevronDownIcon />}>
                        <span className="sr-only">
                          Key for {step.from} to {step.to}:{' '}
                        </span>
                        Key {(picks.get(index) ?? 0) + 1} of {step.choices.length}
                      </Button>
                    }
                  />
                ) : null}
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

function Warnings({ database, steps }: { readonly database: Database; readonly steps: Route }) {
  const shared = fanOut(steps)
  if (crossesHub(database, steps)) {
    return (
      <Callout tone="warning" title="This path goes through a hub table">
        The only route passes a table most others reference, so the rows it joins may share nothing
        but that. Check the join before relying on it.
      </Callout>
    )
  }
  return shared === undefined ? null : (
    <Callout tone="warning" title="This path fans out">
      It goes up to {shared} and back down, so every row on one side pairs with every row on the
      other that shares it.
    </Callout>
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
      : searchSchema(database, [], typed)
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
