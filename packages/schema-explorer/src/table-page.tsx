import { useState } from 'react'

import { Badge, buttonClassName, ChevronDownIcon, CopyIcon, Input, MenuButton, cx } from '@quill/ui'

import { writeClipboard } from './clipboard.ts'
import { ColumnPairs, Name } from './column-pairs.tsx'
import { KeyMark } from './key-mark.tsx'
import { keysOf } from './keys.ts'
import { plural } from './plural.ts'
import { Description } from './description.tsx'
import { domainName, type Domain } from './grouping.ts'
import type { Column, Database, ForeignKey, NamedDefinition, Table } from './model.ts'
import { columnUse, markdownTable, mermaidDiagram } from './export.ts'
import { columnList, quoteTable, selectSql } from './sql.ts'
import { CopyButton } from './copy-button.tsx'
import { linkClass, useNavigation, ViewLink } from './navigation.tsx'
import type { ExplorerState } from './view-state.ts'

const SHOWN_RELATIONS = 12
const SHOWN_USES = 6

/** One table, set out as a document is: what it is for, then its columns and its joins. */
export function TablePage({
  database,
  table,
  domain,
  column,
}: {
  readonly database: Database
  readonly table: Table
  readonly domain: Domain | undefined
  /** The column the page was opened at. */
  readonly column: string | undefined
}) {
  const incoming = database.referencedBy.get(table.id) ?? []
  const sections: readonly (readonly [string, string])[] = [
    ['schema-columns', 'Columns'],
    ['schema-references', 'References'],
    ['schema-referenced-by', 'Referenced by'],
    ...(
      [
        ['Indexes', table.indexes],
        ['Checks', table.checks],
        ['Policies', table.policies],
        ['Triggers', table.triggers],
      ] as const
    ).flatMap(([title, items]) =>
      items.length > 0 ? [[`schema-${title.toLowerCase()}`, title] as const] : [],
    ),
  ]
  return (
    <article
      aria-labelledby="schema-table"
      className="grid min-w-0 grid-cols-1 items-start gap-x-8 gap-y-4 @3xl:grid-cols-[minmax(0,1fr)_9rem]"
    >
      <header className="flex min-w-0 flex-col gap-3 @3xl:col-start-1">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            {domain === undefined ? null : (
              <p className="text-2xs font-semibold tracking-caps text-muted uppercase">
                <ViewLink to={{ view: 'graph', domain: domain.id }}>{domainName(domain)}</ViewLink>
              </p>
            )}
            <h3
              id="schema-table"
              tabIndex={-1}
              className="font-mono text-2xl font-semibold break-all text-foreground"
            >
              {table.id}
            </h3>
          </div>
          <TableActions database={database} table={table} />
        </div>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 border-y border-border py-2 text-xs text-muted">
          <li>{table.kind === 'view' ? <Badge tone="accent">View</Badge> : 'Table'}</li>
          <li>{plural(table.columns.length, 'column')}</li>
          <li>Referenced by {incoming.length}</li>
          {table.rowSecurity ? (
            <li>
              <Badge tone="success">Row-level security</Badge>
            </li>
          ) : null}
          {table.partitionKey === undefined ? null : (
            <li>
              Partitioned by <code className="text-foreground">{table.partitionKey}</code>
            </li>
          )}
        </ul>
        {table.comment === undefined ? (
          <p className="text-sm text-muted">No description.</p>
        ) : (
          <p className="max-w-2xl font-reading text-base leading-relaxed text-body">
            <Description text={table.comment} />
          </p>
        )}
      </header>

      <OnThisPage sections={sections} />

      <div className="flex min-w-0 flex-col gap-8 @3xl:col-start-1">
        <Columns key={table.id} database={database} table={table} selected={column} />

        <div className="grid gap-6 @xl:grid-cols-2">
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
      </div>
    </article>
  )
}

/** The one thing most readers do next, with everything that can be taken away behind "Copy". */
function TableActions({ database, table }: { readonly database: Database; readonly table: Table }) {
  const [status, setStatus] = useState('')
  const copy = (label: string, what: string, text: () => string) => ({
    kind: 'action' as const,
    label,
    onSelect: () => {
      void writeClipboard(text).then((copied) =>
        setStatus(copied ? `Copied ${what}.` : `Could not copy ${what}.`),
      )
    },
  })
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span role="status" className="text-2xs text-muted">
        {status}
      </span>
      <ViewLink
        to={{ view: 'path', from: table.id }}
        className={buttonClassName({ variant: 'ghost', size: 'sm' })}
      >
        Join to another table
      </ViewLink>
      <MenuButton
        label="Copy"
        align="end"
        sections={[
          {
            id: 'copy',
            entries: [
              copy('Table name', 'the name', () => quoteTable(table)),
              copy('Column list', 'the columns', () => columnList(table)),
              copy('SELECT statement', 'the SELECT', () => selectSql(table)),
              copy('Markdown table', 'the Markdown', () => markdownTable(table)),
              copy('Mermaid diagram', 'the Mermaid diagram', () => mermaidDiagram(database, table)),
            ],
          },
        ]}
      >
        <CopyIcon />
        Copy
        <ChevronDownIcon />
      </MenuButton>
      <ViewLink to={{ view: 'graph', table: table.id }} className={buttonClassName({ size: 'sm' })}>
        Show in graph
      </ViewLink>
    </div>
  )
}

/** The page's sections, in the column a document keeps its contents in. */
function OnThisPage({ sections }: { readonly sections: readonly (readonly [string, string])[] }) {
  return (
    <nav
      aria-label="On this page"
      className="flex min-w-0 flex-col gap-2 @3xl:sticky @3xl:top-(--anchor-offset) @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1"
    >
      <p className="section-label hidden @3xl:block">On this page</p>
      <ul className="flex gap-1 overflow-x-auto @3xl:flex-col @3xl:gap-0 @3xl:border-s @3xl:border-border">
        {sections.map(([id, title]) => (
          <li key={id}>
            <button
              type="button"
              onClick={() => {
                const target = document.getElementById(id)
                if (target instanceof HTMLDetailsElement) target.open = true
                target?.scrollIntoView?.({ block: 'start' })
              }}
              className="cursor-pointer rounded-sm px-2 py-1 text-xs whitespace-nowrap text-muted hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2.5 @3xl:px-3"
            >
              {title}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Brings the column the page was opened at into view, once, as its row appears. */
const showRow = (row: HTMLTableRowElement | null): void => {
  row?.scrollIntoView?.({ block: 'center' })
}

/** Where a column's foreign keys point, each table a link. */
function Targets({ table, column }: { readonly table: Table; readonly column: string }) {
  const keys = table.foreignKeys.filter(
    (key) => key.columns.includes(column) && key.target !== null,
  )
  return keys.length === 0 ? null : (
    <span className="mt-1 flex flex-col items-start gap-1">
      {keys.map((key) => (
        <span
          key={`${key.targetName} ${key.columns.join()}`}
          className="flex min-w-0 flex-col gap-0.5 text-muted"
        >
          <span>
            →{' '}
            <ViewLink to={{ view: 'table', table: key.targetName }}>
              <code className="wrap-break-word">
                <Name>{key.targetName.replace(/^public\./, '')}</Name>
              </code>
            </ViewLink>
          </span>
          {/* The pairs of a longer key are under References, where there is room for them. */}
          {key.columns.length === 1 ? null : (
            <span className="ms-4">{key.columns.length}-column key</span>
          )}
        </span>
      ))}
    </span>
  )
}

function ColumnLink({ table, column }: { readonly table: string; readonly column: string }) {
  const { state, hrefFor } = useNavigation()
  const to: ExplorerState = { view: 'table', table, col: column }
  if (state.db !== undefined) to.db = state.db
  return (
    <CopyButton text={new URL(hrefFor(to), window.location.origin).href}>
      Copy link to column
    </CopyButton>
  )
}

function ColumnUse({
  database,
  table,
  column,
}: {
  readonly database: Database
  readonly table: Table
  readonly column: string
}) {
  const { incoming, definitions } = columnUse(database, table, column)
  const [all, setAll] = useState(false)
  // A key everything points at is named by dozens; the rest are one press away.
  const shown = all ? incoming : incoming.slice(0, SHOWN_USES)
  return (
    <div className="flex flex-col items-start gap-1 text-xs text-muted">
      {incoming.length === 0 && definitions.length === 0 ? (
        <p>No key, index, check, policy or trigger of this table names it.</p>
      ) : (
        <ul>
          {shown.map(({ from, key }) => (
            <li key={`${from} ${key.columns.join()}`} className="flex flex-col gap-0.5 py-1">
              <span>
                Referenced by{' '}
                <ViewLink to={{ view: 'table', table: from, col: key.columns[0] ?? '' }}>
                  <Name>{from}</Name>
                </ViewLink>
              </span>
              <ColumnPairs columns={key.columns} targetColumns={key.targetColumns} />
              {key.onDelete === undefined ? null : <span>On delete {key.onDelete}</span>}
            </li>
          ))}
          {definitions.map(({ kind, name }) => (
            <li key={`${kind} ${name}`}>
              {kind} <code className="break-all">{name}</code>
            </li>
          ))}
        </ul>
      )}
      {incoming.length > SHOWN_USES ? (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className={cx(linkClass, 'w-fit cursor-pointer pointer-coarse:py-2')}
        >
          {all ? 'Show fewer' : `Show all ${incoming.length} references`}
        </button>
      ) : null}
      <ColumnLink table={table.id} column={column} />
    </div>
  )
}

/** The type, and under it what a writer of a row has to know: null or not, and the default. */
function ColumnType({ column }: { readonly column: Column }) {
  return (
    <span className="flex flex-col font-mono text-muted">
      <span className="text-foreground-soft">{column.type}</span>
      <span className="text-2xs">
        {column.nullable ? 'null' : 'not null'}
        {column.default === undefined ? '' : ` · default ${column.default}`}
      </span>
    </span>
  )
}

function Columns({
  database,
  table,
  selected,
}: {
  readonly database: Database
  readonly table: Table
  readonly selected: string | undefined
}) {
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
        <h4
          id="schema-columns"
          className="scroll-mt-(--anchor-offset) text-base font-semibold text-foreground"
        >
          {needle === ''
            ? plural(table.columns.length, 'column')
            : `${columns.length} of ${plural(table.columns.length, 'column')}`}
        </h4>
        <Input
          label="Filter columns"
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="w-full @md:w-56 [&>label]:sr-only"
          placeholder="Filter columns"
        />
      </div>
      {/* Narrow, the other cells fold under the name rather than scrolling sideways. */}
      <div className="rounded-lg border border-border bg-surface-raised">
        <table className="w-full border-separate border-spacing-0 text-start text-xs">
          <caption className="sr-only">Columns of {table.id}</caption>
          <thead className="@max-xl:sr-only">
            <tr className="text-start text-muted">
              {['Column', 'Type', 'Description'].map((heading) => (
                <th
                  key={heading}
                  scope="col"
                  className="border-b border-border bg-surface px-3 py-2 text-start font-mono text-2xs font-medium tracking-caps uppercase first:rounded-ss-lg last:rounded-se-lg @xl:sticky @xl:top-(--sticky-chrome-top)"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {columns.map((column) => (
              <tr
                key={column.name}
                ref={column.name === selected ? showRow : undefined}
                data-selected={column.name === selected}
                className="align-top data-[selected=true]:bg-accent-subtle *:border-b *:border-border last:*:border-b-0"
              >
                <th scope="row" className="px-3 py-2 text-start font-normal">
                  <span className="flex flex-wrap items-center gap-1.5 @xl:flex-nowrap">
                    <ViewLink
                      to={{ view: 'table', table: table.id, col: column.name }}
                      aria-current={column.name === selected ? 'page' : undefined}
                      className="rounded-sm font-mono font-medium break-all text-foreground @xl:break-normal hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2"
                    >
                      {column.name}
                    </ViewLink>
                    {keysOf(table, column).map((kind) => (
                      <KeyMark key={kind} kind={kind} />
                    ))}
                    {column.unique && !column.primaryKey ? <Badge>Unique</Badge> : null}
                  </span>
                  <Targets table={table} column={column.name} />
                  <span className="mt-1 flex flex-col gap-1 @xl:hidden">
                    <ColumnType column={column} />
                    {column.comment === undefined ? null : (
                      <span className="text-body">
                        <Description text={column.comment} />
                      </span>
                    )}
                  </span>
                  {column.name === selected ? (
                    <ColumnUse database={database} table={table} column={column.name} />
                  ) : null}
                </th>
                <td className="max-w-48 px-3 py-2 wrap-break-word @max-xl:hidden">
                  <ColumnType column={column} />
                </td>
                <td className="w-full min-w-48 px-3 py-2 text-body @max-xl:hidden">
                  <Description text={column.comment ?? ''} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
      <h4 id={id} className="scroll-mt-(--anchor-offset) text-base font-semibold text-foreground">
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
              <code className="wrap-break-word text-foreground">
                <Name>{key.targetName}</Name>{' '}
                <span className="text-muted">(not in this snapshot)</span>
              </code>
            ) : (
              <ViewLink
                to={{ view: 'table', table: other }}
                className="w-fit max-w-full rounded-sm font-mono wrap-break-word text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-1.5"
              >
                <Name>{other}</Name>
              </ViewLink>
            )}
            <ColumnPairs columns={key.columns} targetColumns={key.targetColumns} />
            {key.onDelete === undefined ? null : (
              <span className="text-muted">On delete {key.onDelete}</span>
            )}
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
    <details
      id={`schema-${title.toLowerCase()}`}
      className="scroll-mt-(--anchor-offset) rounded-lg border border-border px-4 py-2.5"
    >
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
