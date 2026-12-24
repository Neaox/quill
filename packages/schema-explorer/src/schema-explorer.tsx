import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import { Button, Callout, ChoiceMenu, ChevronDownIcon, Spinner } from '@quill/ui'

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

// "Where am I" is a soft selection, as in the rest of the application's chrome.
const tab =
  'rounded-md px-2.5 py-1.5 text-xs whitespace-nowrap text-muted hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring current:bg-accent-subtle current:font-semibold current:text-foreground pointer-coarse:py-2.5'

// The drawing libraries load only when a graph is opened.
const GraphView = lazy(async () => ({
  default: (await import('./graph/graph-view.tsx')).GraphView,
}))

export interface SchemaExplorerProps extends Navigation {
  /** A schema snapshot as ingested. It is read defensively: any version, or not one at all. */
  readonly snapshot: unknown
  /** What the search field starts with, from a shared link. */
  readonly initialQuery?: string | undefined
  /** The host's own title and controls, at the start of the toolbar. */
  readonly leading?: ReactNode
  /** The host's facts about the snapshot, at the end of the toolbar. */
  readonly trailing?: ReactNode
}

/** A database schema to read and move around in (ADR-065). */
export function SchemaExplorer({
  snapshot,
  state,
  hrefFor,
  onStateChange,
  initialQuery = '',
  leading,
  trailing,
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
      <Explorer
        model={model}
        search={state}
        query={initialQuery}
        leading={leading}
        trailing={trailing}
      />
    </NavigationProvider>
  )
}

function Explorer({
  model,
  search,
  query,
  leading,
  trailing,
}: {
  readonly model: SchemaModel
  readonly search: ExplorerState
  readonly query: string
  readonly leading: ReactNode
  readonly trailing: ReactNode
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
    <section
      aria-labelledby="reference-contents"
      data-view={view}
      // The drawing takes the whole of the window under the application bar.
      className="@container flex flex-col data-[view=graph]:h-[calc(100svh-var(--spacing-shell-header))] data-[view=graph]:min-h-144"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-4 py-2 sm:px-6">
        {leading}
        {model.databases.length > 1 ? (
          <ChoiceMenu
            label="Database"
            value={database.name}
            onValueChange={(db) => go({ db })}
            options={model.databases.map((item) => ({
              value: item.name,
              label: item.name,
              description: plural(item.tables.length, 'table'),
            }))}
            trigger={
              <Button variant="secondary" size="sm" iconEnd={<ChevronDownIcon />}>
                <span className="sr-only">Database: </span>
                {database.name}
              </Button>
            }
          />
        ) : null}
        <nav aria-label="Schema views" className="order-2 flex gap-0.5 @3xl:order-none">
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
        <div className="order-3 w-full @3xl:order-none @3xl:ms-auto @3xl:w-60">
          <QuickSearch model={model} current={database.name} initial={query} />
        </div>
        <div className="order-1 ms-auto @3xl:order-none @3xl:ms-0">{trailing}</div>
      </div>

      <h2 id="reference-contents" tabIndex={-1} className="sr-only">
        Schema of {database.name}
      </h2>
      <div
        data-view={view}
        className="grid min-h-0 grow items-start gap-8 px-4 py-6 sm:px-6 data-[view=graph]:items-stretch data-[view=graph]:p-0 @3xl:data-[view=overview]:grid-cols-[14rem_minmax(0,1fr)] @3xl:data-[view=table]:grid-cols-[14rem_minmax(0,1fr)]"
      >
        {view !== 'overview' && view !== 'table' ? null : (
          <div className="flex min-w-0 flex-col gap-2 @3xl:sticky @3xl:top-(--anchor-offset) @3xl:max-h-[calc(100svh-var(--anchor-offset)-1rem)]">
            <Button
              variant="secondary"
              aria-expanded={browsing}
              onClick={() => setBrowsing(!browsing)}
              className="w-full @3xl:hidden"
            >
              {browsing ? 'Hide tables' : `Browse ${plural(database.tables.length, 'table')}`}
            </Button>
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

        <div id="schema-main" tabIndex={-1} className="@container flex min-h-0 min-w-0 flex-col">
          {view === 'graph' ? (
            <Suspense
              fallback={
                <div className="p-6">
                  <Spinner />
                </div>
              }
            >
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
