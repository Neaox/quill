import { plural } from './plural.ts'
import { hubTables } from './graph.ts'
import { domainName, summariseDomains, type Domain, type DomainSummary } from './grouping.ts'
import type { Database, SchemaFunction, Table } from './model.ts'
import { ViewLink } from './view-link.tsx'

const START_HERE = 6
const LISTED_TABLES = 8
const LISTED_LINKS = 4

/** What a newcomer reads first: the domains, and the tables everything points at. */
export function Overview({
  database,
  domains,
  functions,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly functions: readonly SchemaFunction[]
}) {
  const referenced = [...database.referencedBy]
    .flatMap(([id, incoming]) => {
      const table = database.byId.get(id)
      return table === undefined ? [] : [{ table, count: incoming.length }]
    })
    .toSorted((left, right) => right.count - left.count)
    .slice(0, START_HERE)
  const summaries = summariseDomains(database, domains, hubTables(database))
  const relationships = database.tables.reduce((sum, table) => sum + table.foreignKeys.length, 0)

  return (
    <div className="flex flex-col gap-8">
      <p className="text-sm text-muted">
        {plural(database.tables.length, 'table')} in {plural(domains.length, 'domain')}, joined by{' '}
        {plural(relationships, 'foreign key')}.
      </p>

      {referenced.length === 0 ? null : (
        <section aria-labelledby="schema-start" className="flex flex-col gap-3">
          <div>
            <h3 id="schema-start" className="text-base font-semibold text-foreground">
              Start here
            </h3>
            <p className="text-xs text-muted">The tables most others reference.</p>
          </div>
          <ul className="grid gap-2 @lg:grid-cols-2 @3xl:grid-cols-3">
            {referenced.map(({ table, count }) => (
              <li key={table.id}>
                <StartCard table={table} count={count} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="schema-domains" className="flex flex-col gap-3">
        <h3 id="schema-domains" className="text-base font-semibold text-foreground">
          Domains
        </h3>
        <ul className="grid items-start gap-3 @2xl:grid-cols-2">
          {summaries.map((summary) => (
            <li key={summary.domain.id}>
              <DomainCard summary={summary} />
            </li>
          ))}
        </ul>
      </section>

      {functions.length === 0 ? null : (
        <section aria-labelledby="schema-functions" className="flex flex-col gap-2">
          <h3 id="schema-functions" className="text-base font-semibold text-foreground">
            Functions
          </h3>
          {functions.map((fn) => (
            <details
              key={fn.signature}
              className="rounded-lg border border-border bg-surface px-4 py-3"
            >
              <summary className="cursor-pointer text-sm break-all text-foreground">
                <code>{fn.signature}</code>
              </summary>
              {fn.comment === undefined ? null : (
                <p className="mt-2 max-w-3xl text-sm text-muted">{fn.comment}</p>
              )}
              {fn.returns === undefined ? null : (
                <p className="mt-1 text-xs text-muted">
                  Returns <code>{fn.returns}</code>
                </p>
              )}
            </details>
          ))}
        </section>
      )}
    </div>
  )
}

function StartCard({ table, count }: { readonly table: Table; readonly count: number }) {
  return (
    <ViewLink
      to={{ view: 'table', table: table.id }}
      className="flex h-full flex-col gap-1 rounded-lg border border-border bg-surface px-3 py-2.5 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      <code className="text-sm font-medium break-all text-foreground">{table.id}</code>
      {table.comment === undefined ? null : (
        <span className="line-clamp-2 text-xs text-muted">{table.comment}</span>
      )}
      <span className="mt-auto pt-1 text-2xs text-muted">
        Referenced by {plural(count, 'foreign key')}
      </span>
    </ViewLink>
  )
}

function DomainCard({ summary }: { readonly summary: DomainSummary }) {
  const { domain, internal, linked } = summary
  const name = `${domain.schema}.${domain.label}`
  const rest = domain.tables.slice(LISTED_TABLES)
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-border px-4 py-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="text-sm font-semibold text-foreground">
          {domain.id === domain.schema ? domain.schema : name}
        </h4>
        <ViewLink
          to={{ view: 'graph', domain: domain.id }}
          aria-label={`Graph of ${domain.id}`}
          className="rounded-sm text-xs text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2"
        >
          Graph
        </ViewLink>
      </header>
      <p className="text-xs text-muted">
        {plural(domain.tables.length, 'table')}, {plural(internal, 'relationship')} inside
      </p>
      <TableChips tables={domain.tables.slice(0, LISTED_TABLES)} />
      {rest.length === 0 ? null : (
        <details>
          <summary className="cursor-pointer text-xs text-muted">
            {plural(rest.length, 'more table')}
          </summary>
          <div className="mt-2">
            <TableChips tables={rest} />
          </div>
        </details>
      )}
      {linked.length === 0 ? null : (
        <p className="text-xs text-muted">
          Linked to{' '}
          {linked.slice(0, LISTED_LINKS).map((link, index) => (
            <span key={link.domain.id}>
              {index === 0 ? '' : ', '}
              <ViewLink to={{ view: 'graph', domain: link.domain.id }}>
                {domainName(link.domain)}
              </ViewLink>{' '}
              ({link.count})
            </span>
          ))}
          {linked.length > LISTED_LINKS ? ` and ${linked.length - LISTED_LINKS} more` : ''}
        </p>
      )}
    </article>
  )
}

function TableChips({ tables }: { readonly tables: readonly Table[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {tables.map((table) => (
        <li key={table.id}>
          <ViewLink
            to={{ view: 'table', table: table.id }}
            title={table.comment}
            className="inline-block rounded-md bg-surface px-2 py-1 font-mono text-xs break-all text-foreground hover:bg-accent-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2"
          >
            {table.name}
          </ViewLink>
        </li>
      ))}
    </ul>
  )
}
