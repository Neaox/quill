import { memo, useState } from 'react'

import { cx } from '@quill/ui'

import { DomainLinks } from './domain-links.tsx'
import { plural } from './plural.ts'
import { Description } from './description.tsx'
import { hubTables } from './hubs.ts'
import {
  domainName,
  STANDALONE,
  summariseDomains,
  type Domain,
  type DomainSummary,
} from './grouping.ts'
import type { Database, SchemaFunction, Table } from './model.ts'
import { linkClass, ViewLink } from './navigation.tsx'

const START_HERE = 6
const LISTED_LINKS = 3

/** What a newcomer reads first: how the domains connect, and the tables everything points at. */
export const Overview = memo(function Overview({
  database,
  domains,
  functions,
  namespaces,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly functions: readonly SchemaFunction[]
  readonly namespaces: ReadonlyMap<string, string>
}) {
  const hubs = hubTables(database)
  const referenced = [...database.referencedBy]
    .flatMap(([id, incoming]) => {
      const table = database.byId.get(id)
      return table === undefined ? [] : [{ table, count: incoming.length }]
    })
    .toSorted((left, right) => right.count - left.count)
    .slice(0, START_HERE)
  const summaries = summariseDomains(database, domains, hubs)
  const relationships = database.tables.reduce((sum, table) => sum + table.foreignKeys.length, 0)

  return (
    <div className="flex flex-col gap-8">
      {/* Set in the reading face, as a document's opening paragraph is. */}
      <p className="max-w-2xl font-reading text-base leading-relaxed text-body">
        {plural(database.tables.length, 'table')} in {plural(domains.length, 'domain')}, joined by{' '}
        {plural(relationships, 'foreign key')}. A domain is the tables whose names begin with the
        same word, with any others that mostly join them. Core tables are those nearly everything
        references; standalone tables join no domain.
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

      <DomainLinks
        summaries={summaries}
        hubs={referenced.flatMap(({ table }) => (hubs.has(table.id) ? [table.name] : []))}
      />

      <section aria-labelledby="schema-domains" className="flex flex-col gap-3">
        <h3 id="schema-domains" className="text-base font-semibold text-foreground">
          All domains
        </h3>
        {[...Map.groupBy(summaries, (summary) => summary.domain.schema)].map(([schema, group]) => (
          <div key={schema} className="flex flex-col gap-1">
            <h4 className="section-label">{schema}</h4>
            {namespaces.get(schema) === undefined ? null : (
              <p className="line-clamp-2 text-xs text-muted">{namespaces.get(schema)}</p>
            )}
            <ul className="flex flex-col divide-y divide-border/60">
              {group.toSorted(bySize).map((summary) => (
                <li key={summary.domain.id}>
                  <DomainRow summary={summary} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      {functions.length === 0 ? null : (
        <section aria-labelledby="schema-functions" className="flex flex-col gap-2">
          <h3 id="schema-functions" className="text-base font-semibold text-foreground">
            Functions
          </h3>
          <details>
            <summary className="cursor-pointer text-sm text-muted">
              {plural(functions.length, 'function')}
            </summary>
            <dl className="mt-2 flex flex-col gap-3">
              {functions.map((fn) => (
                <div key={fn.signature}>
                  <dt className="text-xs break-all text-foreground">
                    <code>{fn.signature}</code>
                    {fn.returns === undefined ? null : (
                      <span className="text-muted">
                        {' '}
                        returns <code>{fn.returns}</code>
                      </span>
                    )}
                  </dt>
                  {fn.comment === undefined ? null : (
                    <dd className="max-w-3xl text-xs text-muted">{fn.comment}</dd>
                  )}
                </div>
              ))}
            </dl>
          </details>
        </section>
      )}

      <Undocumented database={database} />
    </div>
  )
})

const linksOf = (summary: DomainSummary): number =>
  summary.linked.reduce((sum, link) => sum + link.count, summary.internal)

/** Most connected first, then largest; the leftovers last. */
const bySize = (left: DomainSummary, right: DomainSummary): number =>
  Number(left.domain.label === STANDALONE) - Number(right.domain.label === STANDALONE) ||
  linksOf(right) - linksOf(left) ||
  right.domain.tables.length - left.domain.tables.length

/** What still needs a description, so that somebody can write it. */
function Undocumented({ database }: { readonly database: Database }) {
  const gaps = database.tables.flatMap((table) => {
    const columns = table.columns.filter((column) => column.comment === undefined).length
    return table.comment === undefined || columns > 0 ? [{ table, columns }] : []
  })
  if (gaps.length === 0) return null
  return (
    <details className="rounded-lg border border-border px-4 py-2.5">
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        Missing descriptions ({plural(gaps.length, 'table')})
      </summary>
      <ul className="mt-2 flex flex-col gap-1 text-xs">
        {gaps.map(({ table, columns }) => (
          <li key={table.id} className="flex flex-wrap gap-x-2">
            <ViewLink to={{ view: 'table', table: table.id }}>{table.id}</ViewLink>
            <span className="text-muted">
              {table.comment === undefined ? 'no table description' : ''}
              {table.comment === undefined && columns > 0 ? ', ' : ''}
              {columns > 0 ? `${plural(columns, 'column')} without one` : ''}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}

function StartCard({ table, count }: { readonly table: Table; readonly count: number }) {
  return (
    <ViewLink
      to={{ view: 'table', table: table.id }}
      className="flex h-full flex-col gap-1 rounded-lg border border-border bg-surface-raised px-3 py-2.5 hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
    >
      <code className="text-sm font-medium break-all text-foreground">
        {table.schema === 'public' ? table.name : table.id}
      </code>
      {table.comment === undefined ? null : (
        <span className="line-clamp-2 text-xs text-muted">
          <Description text={table.comment} />
        </span>
      )}
      <span className="mt-auto pt-1 text-2xs text-muted">
        Referenced by {plural(count, 'foreign key')}
      </span>
    </ViewLink>
  )
}

function DomainRow({ summary }: { readonly summary: DomainSummary }) {
  const { domain, internal, linked } = summary
  const [open, setOpen] = useState(false)
  const main = linked.slice(0, LISTED_LINKS)
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-x-3 py-1.5 text-xs pointer-coarse:py-2.5">
        <span className="text-sm font-medium text-foreground">{domain.label}</span>
        <span className="text-muted">{plural(domain.tables.length, 'table')}</span>
        {main.length === 0 ? null : (
          <span className="min-w-0 truncate text-muted">
            joins {main.map((link) => `${domainName(link.domain)} (${link.count})`).join(', ')}
          </span>
        )}
      </summary>
      {/* Drawn when opened: a large schema has hundreds of tables. */}
      {open ? (
        <div className="flex flex-col gap-2 pb-3">
          <p className="text-xs text-muted">{plural(internal, 'relationship')} inside</p>
          <TableChips tables={domain.tables} />
          <p className="flex flex-wrap gap-x-3 text-xs">
            <ViewLink to={{ view: 'graph', domain: domain.id }}>
              Graph of {domainName(domain)}
            </ViewLink>
            {linked.map((link) => (
              <ViewLink
                key={link.domain.id}
                to={{ view: 'graph', domain: link.domain.id }}
                className={cx(linkClass, 'underline')}
              >
                {domainName(link.domain)} ({link.count})
              </ViewLink>
            ))}
          </p>
        </div>
      ) : null}
    </details>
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
