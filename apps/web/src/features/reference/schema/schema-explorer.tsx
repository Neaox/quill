import { useMemo, useState } from 'react'

import { Callout } from '@quill/ui'

import { SelectField } from '../../../lib/forms/select-field.tsx'
import { DomainTree } from './domain-tree.tsx'
import { GraphView } from './graph-view.tsx'
import { domainOfTables, groupDomains } from './grouping.ts'
import { JoinPath } from './join-path.tsx'
import type { SchemaModel } from './model.ts'
import { Overview } from './overview.tsx'
import { plural } from './plural.ts'
import { QuickSearch } from './quick-search.tsx'
import { TablePage } from './table-page.tsx'
import { useGoToView, ViewLink } from './view-link.tsx'
import type { SchemaSearch } from './view-state.ts'

const tab =
  '-mb-px border-b-2 border-transparent px-2.5 py-2 text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring current:border-accent current:font-medium current:text-foreground pointer-coarse:py-3'

/** A database schema to read and move around in (ADR-065). */
export function SchemaExplorer({
  model,
  search,
  query,
  onQuery,
}: {
  readonly model: SchemaModel
  readonly search: SchemaSearch
  readonly query: string
  readonly onQuery: (value: string) => void
}) {
  const go = useGoToView()
  const [browsing, setBrowsing] = useState(false)
  const database = model.databases.find((item) => item.name === search.db) ?? model.databases[0]
  const domains = useMemo(() => (database === undefined ? [] : groupDomains(database)), [database])
  if (database === undefined) return null

  const view = search.view ?? 'overview'
  const table = search.table === undefined ? undefined : database.byId.get(search.table)

  return (
    <section aria-labelledby="reference-contents" className="@container flex flex-col gap-4">
      <h2 id="reference-contents" className="sr-only">
        Schema of {database.name}
      </h2>
      <div className="grid items-end gap-3 @xl:grid-cols-[auto_minmax(0,32rem)]">
        {model.databases.length > 1 ? (
          <SelectField
            label="Database"
            value={database.name}
            onChange={(event) => go({ db: event.target.value })}
          >
            {model.databases.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name} ({plural(item.tables.length, 'table')})
              </option>
            ))}
          </SelectField>
        ) : null}
        <QuickSearch
          key={database.name}
          database={database}
          functions={model.functions}
          query={query}
          onQuery={onQuery}
        />
      </div>

      <nav aria-label="Schema views" className="flex border-b border-border">
        <ViewLink to={{}} aria-current={view === 'overview' ? 'page' : undefined} className={tab}>
          Overview
        </ViewLink>
        {view === 'table' && table !== undefined ? (
          <ViewLink to={{ view: 'table', table: table.id }} aria-current="page" className={tab}>
            Table
          </ViewLink>
        ) : null}
        <ViewLink
          to={{ view: 'graph', ...(table === undefined ? {} : { table: table.id }) }}
          aria-current={view === 'graph' ? 'page' : undefined}
          className={tab}
        >
          Graph
        </ViewLink>
        <ViewLink
          to={{ view: 'path', ...(table === undefined ? {} : { from: table.id }) }}
          aria-current={view === 'path' ? 'page' : undefined}
          className={tab}
        >
          Join path
        </ViewLink>
      </nav>

      <div className="grid items-start gap-6 @3xl:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-2 @3xl:sticky @3xl:top-(--anchor-offset) @3xl:max-h-[calc(100svh-var(--anchor-offset)-1rem)]">
          <button
            type="button"
            aria-expanded={browsing}
            onClick={() => setBrowsing(!browsing)}
            className="w-full cursor-pointer rounded-md border border-border bg-surface px-3 py-2.5 text-start text-sm font-medium text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring @3xl:hidden"
          >
            {browsing ? 'Hide tables' : `Browse ${plural(database.tables.length, 'table')}`}
          </button>
          <div
            data-state={browsing ? 'open' : 'closed'}
            className="flex max-h-[60svh] min-h-0 flex-col @max-3xl:data-[state=closed]:hidden @3xl:max-h-none"
          >
            <DomainTree
              key={database.name}
              domains={domains}
              current={view === 'table' || view === 'graph' ? table?.id : undefined}
              onNavigate={() => setBrowsing(false)}
            />
          </div>
        </div>

        <div className="@container min-w-0">
          {view === 'graph' ? (
            <GraphView database={database} domains={domains} search={search} />
          ) : view === 'path' ? (
            <JoinPath database={database} from={search.from} to={search.to} />
          ) : view === 'table' ? (
            table === undefined ? (
              <Callout tone="warning" title="No such table">
                {search.table ?? 'That table'} is not in this snapshot of {database.name}. It may
                have been renamed or removed.
              </Callout>
            ) : (
              <TablePage
                database={database}
                table={table}
                domain={domainOfTables(domains).get(table.id)}
              />
            )
          ) : (
            <Overview database={database} domains={domains} functions={model.functions} />
          )}
        </div>
      </div>
    </section>
  )
}
