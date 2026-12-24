import { useState } from 'react'

import { Badge, Input } from '@quill/ui'

import { plural } from './plural.ts'
import type { Domain } from './grouping.ts'
import type { Column, Database, ForeignKey, NamedDefinition, Table } from './model.ts'
import { columnList, quoteTable, selectSql } from './sql.ts'
import { CopyButton } from './copy-button.tsx'
import { ViewLink } from './view-link.tsx'

const SHOWN_RELATIONS = 12

const actionClass =
  'inline-flex h-7 items-center rounded-md border border-border bg-surface-raised px-2.5 text-2xs font-medium text-foreground hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:h-11'

/** One table: what it is for, its columns, and what it is joined to. */
export function TablePage({
  database,
  table,
  domain,
}: {
  readonly database: Database
  readonly table: Table
  readonly domain: Domain | undefined
}) {
  const incoming = database.referencedBy.get(table.id) ?? []
  return (
    <article aria-labelledby="schema-table" className="flex min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-2">
        {domain === undefined ? null : (
          <p className="text-xs text-muted">
            Domain <ViewLink to={{ view: 'graph', domain: domain.id }}>{domain.label}</ViewLink>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <h3
            id="schema-table"
            className="font-mono text-lg font-semibold break-all text-foreground"
          >
            {table.id}
          </h3>
          {table.kind === 'view' ? <Badge tone="accent">View</Badge> : null}
          {table.rowSecurity ? <Badge tone="success">Row-level security</Badge> : null}
          {table.partitionKey === undefined ? null : <Badge>Partitioned</Badge>}
        </div>
        {table.comment === undefined ? (
          <p className="text-sm text-muted">No description.</p>
        ) : (
          <p className="max-w-3xl text-sm text-body">{table.comment}</p>
        )}
        {table.partitionKey === undefined ? null : (
          <p className="text-xs text-muted">
            Partitioned by <code className="text-foreground">{table.partitionKey}</code>
          </p>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <CopyButton text={quoteTable(table)}>Copy name</CopyButton>
          <CopyButton text={columnList(table)}>Copy columns</CopyButton>
          <CopyButton text={selectSql(table)}>Copy SELECT</CopyButton>
          <ViewLink to={{ view: 'graph', table: table.id }} className={actionClass}>
            Show in graph
          </ViewLink>
          <ViewLink to={{ view: 'path', from: table.id }} className={actionClass}>
            Join to another table
          </ViewLink>
        </div>
      </header>

      <Columns key={table.id} table={table} />

      <div className="grid gap-6 @3xl:grid-cols-2">
        <Relations
          key={`${table.id} out`}
          title="References"
          empty="No foreign keys."
          items={table.foreignKeys.map((key) => ({ key, other: key.target, from: table.id }))}
        />
        <Relations
          key={`${table.id} in`}
          title="Referenced by"
          empty="Nothing references this table."
          items={incoming.map(({ key, from }) => ({ key, other: from, from }))}
        />
      </div>

      <div className="flex flex-col gap-2">
        <Definitions title="Indexes" items={table.indexes} />
        <Definitions title="Checks" items={table.checks} />
        <Definitions title="Policies" items={table.policies} />
        <Definitions title="Triggers" items={table.triggers} />
      </div>
    </article>
  )
}

/** A column's keys, spelled out so nothing rests on colour. */
function marks(table: Table, column: Column): readonly string[] {
  return [
    column.primaryKey ? 'PK' : undefined,
    table.foreignKeys.some((key) => key.columns.includes(column.name)) ? 'FK' : undefined,
    column.unique && !column.primaryKey ? 'Unique' : undefined,
  ].filter((mark) => mark !== undefined)
}

function Columns({ table }: { readonly table: Table }) {
  const [filter, setFilter] = useState('')
  const needle = filter.trim().toLowerCase()
  const columns = table.columns.filter((column) =>
    [column.name, column.type, column.comment ?? ''].some((value) =>
      value.toLowerCase().includes(needle),
    ),
  )
  return (
    <section aria-labelledby="schema-columns" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h4 id="schema-columns" className="text-sm font-semibold text-foreground">
          {needle === ''
            ? plural(table.columns.length, 'column')
            : `${columns.length} of ${plural(table.columns.length, 'column')}`}
        </h4>
        <Input
          label="Filter columns"
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="w-full @md:w-64"
        />
      </div>
      {/* Narrow, the other cells fold under the name rather than scrolling sideways. */}
      <table className="w-full border-collapse text-start text-xs">
        <caption className="sr-only">Columns of {table.id}</caption>
        <thead className="@max-2xl:sr-only">
          <tr className="border-b border-border text-start text-muted">
            {['Column', 'Type', 'Null', 'Default', 'Description'].map((heading) => (
              <th key={heading} scope="col" className="py-1.5 pe-3 text-start font-medium">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {columns.map((column) => (
            <tr key={column.name} className="border-b border-border/60 align-top last:border-0">
              <th scope="row" className="py-2 pe-3 text-start font-normal">
                <span className="flex flex-wrap items-center gap-1.5 @2xl:flex-nowrap">
                  <code className="font-mono font-medium break-all text-foreground @2xl:break-normal">
                    {column.name}
                  </code>
                  {marks(table, column).map((mark) => (
                    <Badge key={mark} tone={mark === 'PK' ? 'accent' : 'neutral'}>
                      {mark}
                    </Badge>
                  ))}
                </span>
                <span className="mt-1 flex flex-col gap-1 @2xl:hidden">
                  <span className="font-mono break-all text-muted">
                    {column.type}
                    {column.nullable ? ' · null' : ' · not null'}
                    {column.default === undefined ? '' : ` · default ${column.default}`}
                  </span>
                  {column.comment === undefined ? null : (
                    <span className="text-body">{column.comment}</span>
                  )}
                </span>
              </th>
              <td className="py-2 pe-3 font-mono text-muted @max-2xl:hidden">{column.type}</td>
              <td className="py-2 pe-3 text-muted @max-2xl:hidden">
                {column.nullable ? 'yes' : 'no'}
              </td>
              <td className="max-w-56 py-2 pe-3 font-mono wrap-break-word text-muted @max-2xl:hidden">
                {column.default ?? '—'}
              </td>
              <td className="py-2 text-body @max-2xl:hidden">{column.comment ?? ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {columns.length === 0 ? <p className="text-xs text-muted">No column matches.</p> : null}
    </section>
  )
}

function Relations({
  title,
  empty,
  items,
}: {
  readonly title: string
  readonly empty: string
  readonly items: readonly {
    readonly key: ForeignKey
    /** The table at the far end, when the snapshot holds it. */
    readonly other: string | null
    /** The table holding the foreign key. */
    readonly from: string
  }[]
}) {
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, SHOWN_RELATIONS)
  const id = `schema-${title.toLowerCase().replaceAll(' ', '-')}`
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2">
      <h4 id={id} className="text-sm font-semibold text-foreground">
        {title} {items.length === 0 ? null : <span className="text-muted">({items.length})</span>}
      </h4>
      {items.length === 0 ? <p className="text-xs text-muted">{empty}</p> : null}
      <ul className="flex flex-col divide-y divide-border/60">
        {shown.map(({ key, other, from }) => (
          <li
            key={`${from} ${key.columns.join()} ${key.targetName}`}
            className="flex flex-col gap-0.5 py-1.5 text-xs"
          >
            {other === null ? (
              <code className="break-all text-foreground">
                {key.targetName} <span className="text-muted">(not in this snapshot)</span>
              </code>
            ) : (
              <ViewLink
                to={{ view: 'table', table: other }}
                className="w-fit rounded-sm font-mono break-all text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-1.5"
              >
                {other}
              </ViewLink>
            )}
            <span className="font-mono break-all text-muted">
              {key.columns.join(', ')} → {key.targetColumns.join(', ') || key.targetName}
              {key.onDelete === undefined ? '' : ` · on delete ${key.onDelete}`}
            </span>
          </li>
        ))}
      </ul>
      {items.length > SHOWN_RELATIONS ? (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="w-fit cursor-pointer rounded-sm text-xs text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2"
        >
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      ) : null}
    </section>
  )
}

function Definitions({
  title,
  items,
}: {
  readonly title: string
  readonly items: readonly NamedDefinition[]
}) {
  if (items.length === 0) return null
  return (
    <details className="rounded-lg border border-border px-4 py-2.5">
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        {title} <span className="text-muted">({items.length})</span>
      </summary>
      <dl className="mt-2 flex flex-col gap-2 text-xs">
        {items.map((item) => (
          <div key={item.name}>
            <dt className="font-mono font-medium break-all text-foreground">{item.name}</dt>
            <dd className="font-mono break-words whitespace-pre-wrap text-muted">
              {item.definition}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
