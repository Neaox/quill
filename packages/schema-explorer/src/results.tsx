import { useMemo } from 'react'

import type { SchemaModel } from './model.ts'
import { plural } from './plural.ts'
import { viewOf } from './quick-search.tsx'
import { searchModel } from './search.ts'
import { ViewLink } from './navigation.tsx'

/** Every match for a search, under the table it belongs to. */
export function Results({
  model,
  current,
  find,
}: {
  readonly model: SchemaModel
  readonly current: string
  readonly find: string
}) {
  const results = useMemo(() => searchModel(model, current, find), [model, current, find])
  const tables = [...Map.groupBy(results, (result) => `${result.database}\n${result.table}`)]
  const several = model.databases.length > 1
  return (
    <section
      aria-labelledby="schema-results"
      className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-3"
    >
      <h3
        id="schema-results"
        tabIndex={-1}
        className="text-base font-semibold break-all text-foreground"
      >
        {plural(results.length, 'result')} for “{find}”
      </h3>
      <ul className="flex flex-col divide-y divide-border/60">
        {tables.map(([key, matches]) => {
          const [first] = matches
          if (first === undefined) return null
          return (
            <li key={key} className="flex flex-col gap-1 py-2 text-xs">
              <span className="flex flex-wrap items-baseline gap-2">
                <ViewLink
                  to={
                    first.kind === 'function'
                      ? viewOf(first)
                      : { db: first.database, view: 'table', table: first.table }
                  }
                >
                  <code className="break-all">{first.table}</code>
                </ViewLink>
                {several ? <span className="text-muted">{first.database}</span> : null}
              </span>
              <ul className="ms-4 flex flex-col gap-1">
                {matches
                  .filter((match) => match.column !== undefined)
                  .map((match) => (
                    <li key={match.column} className="flex flex-wrap gap-x-2">
                      <ViewLink to={viewOf(match)}>
                        <code className="break-all">{match.column}</code>
                      </ViewLink>
                      <span className="text-muted">{match.detail}</span>
                    </li>
                  ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
