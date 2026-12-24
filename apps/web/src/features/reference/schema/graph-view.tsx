import { lazy, Suspense } from 'react'

import { Callout, Dialog, Spinner, useNarrowScreen } from '@quill/ui'

import { SelectField } from '../../../lib/forms/select-field.tsx'
import { importOnDemand } from '../../../lib/on-demand-imports.ts'
import { domainGraph, hubTables, neighbourhood, type Graph } from './graph.ts'
import type { GraphCanvasProps } from './graph-canvas.tsx'
import type { Domain } from './grouping.ts'
import type { Database } from './model.ts'
import { plural } from './plural.ts'
import { chipStyle as chip } from './styles.ts'
import { useGoToView, ViewLink } from './view-link.tsx'
import type { SchemaSearch } from './view-state.ts'

// The graph libraries load only when a graph is drawn.
const GraphCanvas = lazy(async () => ({
  default: (await importOnDemand(() => import('./graph-canvas.tsx'))).GraphCanvas,
}))

/** A table and its neighbours, or a whole domain, drawn and listed. */
export function GraphView({
  database,
  domains,
  search,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly search: SchemaSearch
}) {
  const go = useGoToView()
  const focus = search.table === undefined ? undefined : database.byId.get(search.table)
  const domain = focus === undefined ? domains.find((item) => item.id === search.domain) : undefined
  const showHubs = search.hubs === 'show'
  const depth = search.depth ?? 1
  const between = search.links === 'all'
  // A phone has no room for a graph inside a page that scrolls: it reads the list,
  // and opens the drawing full screen.
  const narrow = useNarrowScreen()
  const graph: Graph | undefined =
    focus !== undefined
      ? neighbourhood(database, focus.id, depth, { showHubs, between })
      : domain !== undefined
        ? domainGraph(database, domain, { showHubs })
        : undefined

  /** The view on display with one setting changed. */
  const setting = (change: Partial<Record<keyof SchemaSearch, string | number | undefined>>) =>
    Object.fromEntries(
      Object.entries({ ...search, ...change }).filter(([, value]) => value !== undefined),
    ) as SchemaSearch

  const drawn: DrawnGraph | undefined =
    graph === undefined
      ? undefined
      : {
          // Another subject or setting is a new drawing, centred afresh.
          key: `${database.name} ${focus?.id ?? domain?.id ?? ''} ${depth} ${search.cols ?? ''} ${search.hubs ?? ''} ${search.links ?? ''}`,
          graph,
          allColumns: search.cols === 'all',
          hiddenHubs: showHubs ? undefined : hubTables(database),
          onOpen: (id) => go({ view: 'table', table: id }),
        }

  return (
    <section aria-labelledby="schema-graph" className="flex min-w-0 flex-col gap-3">
      <h3
        id="schema-graph"
        tabIndex={-1}
        className="text-base font-semibold break-all text-foreground"
      >
        {focus !== undefined
          ? `Around ${focus.id}`
          : domain !== undefined
            ? `Domain ${domain.id}`
            : 'Graph'}
      </h3>
      <div className="grid gap-2 @lg:grid-cols-2">
        <SelectField
          label="Domain"
          value={domain?.id ?? ''}
          onChange={(event) =>
            go({
              view: 'graph',
              ...(event.target.value === '' ? {} : { domain: event.target.value }),
            })
          }
        >
          <option value="">Choose a domain</option>
          {domains.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id} ({item.tables.length})
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Table and its neighbours"
          value={focus?.id ?? ''}
          onChange={(event) =>
            go({
              view: 'graph',
              ...(event.target.value === '' ? {} : { table: event.target.value }),
            })
          }
        >
          <option value="">Choose a table</option>
          {database.tables.map((table) => (
            <option key={table.id} value={table.id}>
              {table.id}
            </option>
          ))}
        </SelectField>
      </div>

      {graph === undefined || drawn === undefined ? (
        <p className="text-sm text-muted">
          Choose a domain, or a table to see what it is joined to.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {focus === undefined ? null : (
              <div role="group" aria-label="Depth" className="flex gap-1">
                {[1, 2].map((value) => (
                  <ViewLink
                    key={value}
                    to={setting({ depth: value === 2 ? 2 : undefined })}
                    aria-current={depth === value ? 'page' : undefined}
                    className={chip()}
                  >
                    {value === 1 ? 'Neighbours' : 'Two steps'}
                  </ViewLink>
                ))}
              </div>
            )}
            <button
              type="button"
              aria-pressed={search.cols === 'all'}
              onClick={() =>
                go(setting({ cols: search.cols === 'all' ? undefined : 'all' }), { replace: true })
              }
              className={chip()}
            >
              All columns
            </button>
            {focus === undefined || depth > 1 ? null : (
              <button
                type="button"
                aria-pressed={between}
                onClick={() =>
                  go(setting({ links: between ? undefined : 'all' }), { replace: true })
                }
                className={chip()}
              >
                Links between neighbours
              </button>
            )}
            {showHubs || graph.hiddenHubEdges > 0 ? (
              <button
                type="button"
                aria-pressed={showHubs}
                onClick={() =>
                  go(setting({ hubs: showHubs ? undefined : 'show' }), { replace: true })
                }
                className={chip()}
              >
                {showHubs
                  ? 'Hub links shown'
                  : `Show ${plural(graph.hiddenHubEdges, 'hidden hub link')}`}
              </button>
            ) : null}
            <FullScreen title={focus?.id ?? domain?.id ?? ''} {...drawn} />
          </div>

          {narrow ? null : (
            <Suspense fallback={<Spinner />}>
              <GraphCanvas {...drawn} key={drawn.key} />
            </Suspense>
          )}
          <p className="text-xs text-muted">
            {focus === undefined
              ? 'Arrows run from a foreign key to the table it references.'
              : narrow
                ? 'Full screen draws the tables that reference it above, and those it references below.'
                : 'Tables that reference it are on the left, tables it references on the right.'}
            {domain === undefined ? '' : ' Dashed tables belong to another domain.'}{' '}
            {narrow
              ? ''
              : 'Point at a table or select a line to see its columns. Zoom with Ctrl and the wheel, or a pinch.'}
          </p>
          {graph.omitted > 0 ? (
            <Callout tone="info" title={`${plural(graph.omitted, 'table')} left out`}>
              Only {graph.nodes.length} tables are drawn at once. Choose a table to see the rest
              around it.
            </Callout>
          ) : null}

          <GraphList graph={graph} focus={focus?.id} open={narrow} />
        </>
      )}
    </section>
  )
}

type DrawnGraph = Omit<GraphCanvasProps, 'expanded'> & { readonly key: string }

/** The same graph filling the screen. */
function FullScreen({ title, key, ...canvas }: DrawnGraph & { readonly title: string }) {
  return (
    <Dialog
      title={`Graph of ${title}`}
      trigger={
        <button type="button" className={chip()}>
          Full screen
        </button>
      }
      className="h-[calc(100dvh-1rem)] max-h-none w-[calc(100vw-1rem)] max-w-none p-3"
    >
      <Suspense fallback={<Spinner />}>
        <GraphCanvas key={key} {...canvas} expanded />
      </Suspense>
    </Dialog>
  )
}

/** The same graph as text, for a narrow screen, a screen reader or anybody who prefers it. */
function GraphList({
  graph,
  focus,
  open,
}: {
  readonly graph: Graph
  readonly focus: string | undefined
  readonly open: boolean
}) {
  return (
    <details open={open} className="rounded-lg border border-border px-4 py-2.5">
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        Read as a list ({plural(graph.nodes.length, 'table')})
      </summary>
      <ul className="mt-2 flex flex-col gap-2 text-xs">
        {graph.nodes
          .toSorted(
            (left, right) => Number(right.table.id === focus) - Number(left.table.id === focus),
          )
          .map(({ table }) => {
            const out = graph.edges.filter((edge) => edge.from === table.id)
            return (
              <li key={table.id}>
                <ViewLink to={{ view: 'table', table: table.id }}>{table.id}</ViewLink>
                {out.length === 0 ? null : (
                  <ul className="ms-4 text-muted">
                    {out.map((edge) => (
                      <li key={edge.id} className="break-all">
                        {edge.columns.join(', ')} references {edge.to} (
                        {edge.targetColumns.join(', ')})
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
      </ul>
    </details>
  )
}
