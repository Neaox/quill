/** The canvas's tables as cards and rows, for a screen too small to draw them on. */
import { Description } from '../description.tsx'
import { domainName, type Domain } from '../grouping.ts'
import type { Database, Table } from '../model.ts'
import { linkClass, ViewLink } from '../navigation.tsx'
import { plural } from '../plural.ts'
import type { Edge } from './graph.ts'

const shortName = (id: string): string => id.replace(/^public\./, '')

export function TableCards({
  database,
  tables,
  edges,
  centre,
  domains,
}: {
  readonly database: Database
  readonly tables: readonly string[]
  readonly edges: readonly Edge[]
  /** The table the graph is around, when it is around one. */
  readonly centre: string | undefined
  readonly domains: ReadonlyMap<string, Domain>
}) {
  const middle = centre === undefined ? undefined : database.byId.get(centre)
  const out = new Set(edges.flatMap((edge) => (edge.from === centre ? edge.to : [])))
  const into = new Set(edges.flatMap((edge) => (edge.to === centre ? edge.from : [])))
  const others = tables.filter((id) => id !== centre)
  const groups: readonly (readonly [string, readonly string[]])[] =
    middle === undefined
      ? [['Tables', others]]
      : [
          ['References', others.filter((id) => out.has(id))],
          ['Referenced by', others.filter((id) => into.has(id) && !out.has(id))],
          ['Also in the graph', others.filter((id) => !into.has(id) && !out.has(id))],
        ]
  return (
    <div className="flex flex-col gap-4">
      {middle === undefined ? null : <Middle table={middle} domain={domains.get(middle.id)} />}
      {groups.map(([label, ids]) =>
        ids.length === 0 ? null : (
          <section key={label} aria-label={label} className="flex flex-col gap-1.5">
            <h4 className="section-label">
              {label} <span className="section-count">{ids.length}</span>
            </h4>
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface-raised">
              {ids.map((id) => (
                <li key={id}>
                  <Row database={database} id={id} edges={edges} />
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
    </div>
  )
}

function Middle({ table, domain }: { readonly table: Table; readonly domain: Domain | undefined }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-accent bg-surface-raised p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 font-mono text-sm font-semibold break-all text-foreground">
          {shortName(table.id)}
        </p>
        {domain === undefined ? null : (
          <span className="shrink-0 text-2xs text-muted">{domainName(domain)}</span>
        )}
      </div>
      {table.comment === undefined ? null : (
        <p className="text-xs text-body">
          <Description text={table.comment} />
        </p>
      )}
      <p className="text-2xs text-muted">
        {plural(table.columns.length, 'column')} ·{' '}
        <ViewLink to={{ view: 'table', table: table.id }} className={linkClass}>
          Open table page
        </ViewLink>
      </p>
    </div>
  )
}

/** One table: pressed, it becomes the middle of the graph. */
function Row({
  database,
  id,
  edges,
}: {
  readonly database: Database
  readonly id: string
  readonly edges: readonly Edge[]
}) {
  const comment = database.byId.get(id)?.comment
  const joins = edges.filter((edge) => edge.from === id || edge.to === id).length
  return (
    <ViewLink
      to={{ view: 'graph', table: id }}
      className="flex min-h-11 flex-col gap-0.5 px-3 py-2 hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring"
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 font-mono text-xs font-semibold break-all text-foreground">
          {shortName(id)}
        </span>
        <span className="shrink-0 text-2xs text-muted">{plural(joins, 'link')}</span>
      </span>
      {comment === undefined ? null : (
        <span className="line-clamp-1 text-2xs text-muted">{comment}</span>
      )}
    </ViewLink>
  )
}
