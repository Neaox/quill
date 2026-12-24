import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Callout, SelectField, Spinner } from '@quill/ui'

import { DomainTree } from './domain-tree.tsx'
import { domainOfTables, groupDomains } from './grouping.ts'
import { JoinPath } from './join-path.tsx'
import { readSchemaModel, type SchemaModel } from './model.ts'
import { Overview } from './overview.tsx'
import { plural } from './plural.ts'
import { QuickSearch } from './quick-search.tsx'
import { Results } from './results.tsx'
import { TablePage } from './table-page.tsx'
import { NavigationProvider, useGoToView, ViewLink, type Navigation } from './navigation.tsx'
import type { ExplorerState } from './view-state.ts'

const tab =
  '-mb-px border-b-2 border-transparent px-2.5 py-2 text-sm text-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring current:border-accent current:font-medium current:text-foreground pointer-coarse:py-3'

// The drawing libraries load only when a graph is opened.
const GraphView = lazy(async () => ({
  default: (await import('./graph/graph-view.tsx')).GraphView,
}))

export interface SchemaExplorerProps extends Navigation {
  /** A schema snapshot as ingested. It is read defensively: any version, or not one at all. */
  readonly snapshot: unknown
  /** What the search field starts with, from a shared link. */
  readonly initialQuery?: string | undefined
}

/** A database schema to read and move around in (ADR-065). */
export function SchemaExplorer({
  snapshot,
  state,
  hrefFor,
  onStateChange,
  initialQuery = '',
}: SchemaExplorerProps) {
  const model = useMemo(() => readSchemaModel(snapshot), [snapshot])
  const navigation = useMemo(
    () => ({ state, hrefFor, onStateChange }),
    [state, hrefFor, onStateChange],
  )
  if (model === null) {
    return (
      <Callout tone="danger" title="This schema artifact cannot be read">
        Its shape is not the one this page knows. Ingest a snapshot from the current reader.
      </Callout>
    )
  }
  return (
    <NavigationProvider value={navigation}>
      <Explorer model={model} search={state} query={initialQuery} />
    </NavigationProvider>
  )
}

function Explorer({
  model,
  search,
  query,
}: {
  readonly model: SchemaModel
  readonly search: ExplorerState
  readonly query: string
}) {
  const go = useGoToView()
  const [browsing, setBrowsing] = useState(false)
  const database = model.databases.find((item) => item.name === search.db) ?? model.databases[0]
  const domains = useMemo(() => (database === undefined ? [] : groupDomains(database)), [database])
  const closeList = useCallback(() => setBrowsing(false), [])
  // A new view is announced by moving to its heading: the link followed may be gone,
  // and focus left on nothing says nothing. A field somebody is using keeps it.
  const shownView = `${database?.name} ${search.view} ${search.table} ${search.domain} ${search.find}`
  const lastView = useRef(shownView)
  // Synchronises the document's focus with the view the router shows.
  useEffect(() => {
    if (lastView.current === shownView) return
    lastView.current = shownView
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '')) return
    const heading = ['schema-table', 'schema-graph', 'schema-path', 'schema-results']
      .map((id) => document.getElementById(id))
      .find((element) => element !== null)
    ;(heading ?? document.getElementById('reference-contents'))?.focus({ preventScroll: true })
  }, [shownView])
  if (database === undefined) return null

  const view = search.view ?? 'overview'
  const table = search.table === undefined ? undefined : database.byId.get(search.table)

  return (
    <section aria-labelledby="reference-contents" className="@container flex flex-col gap-4">
      <h2 id="reference-contents" tabIndex={-1} className="sr-only">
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
        <QuickSearch model={model} current={database.name} initial={query} />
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

      <div
        data-wide={view === 'graph'}
        className="grid items-start gap-6 @3xl:data-[wide=false]:grid-cols-[14rem_minmax(0,1fr)]"
      >
        {view === 'graph' ? null : (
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
                current={view === 'table' ? table?.id : undefined}
                onNavigate={closeList}
              />
            </div>
          </div>
        )}

        <div id="schema-main" tabIndex={-1} className="@container min-w-0">
          {view === 'graph' ? (
            <Suspense fallback={<Spinner />}>
              <GraphView
                // Another subject is another canvas, with nothing to undo.
                key={`${database.name} ${search.table} ${search.domain}`}
                database={database}
                domains={domains}
                search={search}
              />
            </Suspense>
          ) : view === 'path' ? (
            <JoinPath database={database} search={search} />
          ) : view === 'search' ? (
            <Results model={model} current={database.name} find={search.find ?? ''} />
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
                column={search.col}
              />
            )
          ) : (
            <Overview
              database={database}
              domains={domains}
              functions={model.functions}
              namespaces={model.namespaces}
            />
          )}
        </div>
      </div>
    </section>
  )
}
