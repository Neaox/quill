/** A table's details beside the canvas, without leaving it. */
import { Button, CloseIcon } from '@quill/ui'

import { CopyButton } from '../copy-button.tsx'
import { Name } from '../column-pairs.tsx'
import { Description } from '../description.tsx'
import { KeyMark } from '../key-mark.tsx'
import { keysOf } from '../keys.ts'
import type { Database, Table } from '../model.ts'
import { ViewLink } from '../navigation.tsx'
import { plural } from '../plural.ts'
import { selectSql } from '../sql.ts'
import { chipStyle } from '../styles.ts'

export interface PeekActions {
  readonly close: () => void
  readonly show: (table: string) => void
  readonly expand: (() => void) | undefined
  readonly collapse: (() => void) | undefined
  readonly pin: () => void
  readonly hide: () => void
  readonly isolate: () => void
}

export function PeekPanel({
  database,
  table,
  domain,
  present,
  pinned,
  actions,
}: {
  readonly database: Database
  readonly table: Table
  readonly domain: string
  readonly present: ReadonlySet<string>
  readonly pinned: boolean
  readonly actions: PeekActions
}) {
  const out = [...new Set(table.foreignKeys.flatMap((key) => key.target ?? []))]
  const into = [...new Set((database.referencedBy.get(table.id) ?? []).map((item) => item.from))]
  return (
    <aside
      aria-label={`Details of ${table.id}`}
      className="absolute z-10 flex flex-col border-border bg-surface-raised shadow-overlay max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[60%] max-md:rounded-t-xl max-md:border-t md:inset-y-0 md:end-0 md:w-80 md:border-s"
    >
      <header className="flex items-start gap-2 border-b border-border px-3 py-2">
        <div className="min-w-0 grow">
          <p className="text-2xs text-muted">{domain}</p>
          <h3 className="font-mono text-sm font-semibold break-all text-foreground">{table.id}</h3>
        </div>
        <Button variant="ghost" size="sm" onClick={actions.close} aria-label="Close details">
          <CloseIcon />
        </Button>
      </header>
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain p-3">
        <p className="text-xs text-body">
          <Description text={table.comment ?? 'No description.'} />
        </p>
        <div className="flex flex-wrap gap-1.5">
          <ViewLink to={{ view: 'table', table: table.id }} className={chipStyle()}>
            Open table page
          </ViewLink>
          {actions.expand === undefined ? null : (
            <button type="button" onClick={actions.expand} className={chipStyle()}>
              Expand
            </button>
          )}
          {actions.collapse === undefined ? null : (
            <button type="button" onClick={actions.collapse} className={chipStyle()}>
              Collapse
            </button>
          )}
          <button type="button" aria-pressed={pinned} onClick={actions.pin} className={chipStyle()}>
            Pin
          </button>
          <button type="button" onClick={actions.isolate} className={chipStyle()}>
            Isolate
          </button>
          <button type="button" onClick={actions.hide} className={chipStyle()}>
            Hide
          </button>
          <CopyButton text={selectSql(table)}>Copy SELECT</CopyButton>
        </div>
        <section aria-label="Columns" className="flex flex-col">
          <h4 className="section-label">{plural(table.columns.length, 'column')}</h4>
          <ul className="flex flex-col divide-y divide-border">
            {table.columns.map((column) => (
              <li key={column.name} className="flex flex-col gap-0.5 py-1.5 text-xs">
                <span className="flex flex-wrap items-center gap-x-1.5">
                  <span className="font-mono font-medium break-all text-foreground">
                    {column.name}
                  </span>
                  {keysOf(table, column).map((kind) => (
                    <KeyMark key={kind} kind={kind} />
                  ))}
                  <span className="font-mono text-2xs text-muted">
                    {column.type}
                    {column.nullable ? ', null' : ''}
                  </span>
                </span>
                {column.comment === undefined ? null : (
                  <span className="text-muted">
                    <Description text={column.comment} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
        <Joined title="References" tables={out} present={present} onShow={actions.show} />
        <Joined title="Referenced by" tables={into} present={present} onShow={actions.show} />
      </div>
    </aside>
  )
}

function Joined({
  title,
  tables,
  present,
  onShow,
}: {
  readonly title: string
  readonly tables: readonly string[]
  readonly present: ReadonlySet<string>
  readonly onShow: (table: string) => void
}) {
  if (tables.length === 0) return null
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h4 className="section-label">
        {title} ({tables.length})
      </h4>
      <ul className="flex flex-col">
        {tables.map((table) => (
          <li key={table}>
            <button
              type="button"
              onClick={() => onShow(table)}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-1 py-1 text-start text-xs hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2.5"
            >
              <span className="min-w-0 font-mono wrap-break-word text-foreground">
                <Name>{table}</Name>
              </span>
              <span className="shrink-0 text-2xs text-muted">
                {present.has(table) ? 'Show' : 'Add'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
