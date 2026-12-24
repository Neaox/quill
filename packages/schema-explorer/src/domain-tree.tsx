import { memo, useState } from 'react'

import { ChevronRightIcon, Input } from '@quill/ui'

import type { Domain } from './grouping.ts'
import { ViewLink } from './navigation.tsx'

/** A database this small is listed open. */
const OPEN_ALL_TABLES = 30

/** Schemas and their domains, each collapsible, with a filter on table names. */
export const DomainTree = memo(function DomainTree({
  domains,
  current,
  onNavigate,
}: {
  readonly domains: readonly Domain[]
  /** Id of the table on display. */
  readonly current: string | undefined
  readonly onNavigate: () => void
}) {
  const [filter, setFilter] = useState('')
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const needle = filter.trim().toLowerCase()
  const total = domains.reduce((sum, domain) => sum + domain.tables.length, 0)
  const shown = domains.flatMap((domain) => {
    const tables = domain.tables.filter((table) => table.id.toLowerCase().includes(needle))
    return tables.length === 0 ? [] : [{ ...domain, tables }]
  })
  const schemas = [...Map.groupBy(shown, (domain) => domain.schema)]
  const many = new Set(domains.map((domain) => domain.schema)).size > 1

  return (
    <nav aria-label="Tables by domain" className="flex min-h-0 flex-col gap-3">
      {/* The list is many tab stops long; this is the way past it. */}
      <button
        type="button"
        onClick={() => document.getElementById('schema-main')?.focus()}
        className="sr-only focus-visible:not-sr-only focus-visible:rounded-md focus-visible:bg-surface focus-visible:px-2 focus-visible:py-1 focus-visible:text-start focus-visible:text-xs focus-visible:outline-2 focus-visible:outline-focus-ring"
      >
        Skip to content
      </button>
      <Input
        label="Filter the list"
        placeholder="Filter tables"
        className="[&>label]:sr-only"
        type="search"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      {shown.length === 0 ? <p className="text-xs text-muted">No table matches.</p> : null}
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pe-1">
        {schemas.map(([schema, group]) => (
          <div key={schema} className="flex flex-col gap-0.5">
            {many ? (
              <p className="section-label sticky top-0 z-10 bg-background px-1 py-1">{schema}</p>
            ) : null}
            <ul className="flex flex-col gap-0.5">
              {group.map((domain) => {
                const holdsCurrent = domain.tables.some((table) => table.id === current)
                const open =
                  needle !== '' ||
                  (toggled.get(domain.id) ?? (holdsCurrent || total <= OPEN_ALL_TABLES))
                return (
                  <li key={domain.id}>
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setToggled(new Map(toggled).set(domain.id, !open))}
                      className="group flex w-full cursor-pointer items-center gap-1 rounded-md px-1 py-1 text-start text-xs font-medium text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring pointer-coarse:py-2.5"
                    >
                      <span
                        aria-hidden="true"
                        className="inline-flex text-muted transition-transform group-aria-expanded:rotate-90"
                      >
                        <ChevronRightIcon />
                      </span>
                      <span className="min-w-0 grow truncate">{domain.label}</span>
                      <span className="section-count text-2xs">{domain.tables.length}</span>
                    </button>
                    {open ? (
                      <ul className="ms-3 flex flex-col border-s border-border ps-2">
                        {domain.tables.map((table) => (
                          <li key={table.id} onClickCapture={onNavigate}>
                            <ViewLink
                              to={{ view: 'table', table: table.id }}
                              aria-current={table.id === current ? 'page' : undefined}
                              title={table.id}
                              className="block truncate rounded-md px-2 py-1 font-mono text-xs text-foreground-soft hover:bg-surface hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring current:bg-accent-subtle current:font-medium current:text-foreground pointer-coarse:py-2.5"
                            >
                              {table.name}
                            </ViewLink>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  )
})
