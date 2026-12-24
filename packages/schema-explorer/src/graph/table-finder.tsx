/** One field to find a table on the canvas, to put one there, or to start from a domain. */
import { useState, type Ref } from 'react'

import { Combobox, type ListboxGroup } from '@quill/ui'

import { domainName, type Domain } from '../grouping.ts'
import type { Database } from '../model.ts'
import { searchSchema } from '../search.ts'

const OFFERED = 8
const DOMAIN = 'domain:'

export function TableFinder({
  database,
  domains,
  present,
  onPick,
  onDomain,
  inputRef,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly present: ReadonlySet<string>
  readonly onPick: (id: string) => void
  readonly onDomain: (id: string) => void
  readonly inputRef: Ref<HTMLInputElement>
}) {
  const [value, setValue] = useState('')
  const matches =
    value.trim() === ''
      ? database.tables.map((table) => table.id)
      : [
          ...new Set(
            searchSchema(database, [], value)
              .filter((result) => result.kind !== 'function')
              .map((result) => result.table),
          ),
        ]
  const group = (id: string, label: string, on: boolean): ListboxGroup => ({
    id,
    label,
    options: matches
      .filter((table) => present.has(table) === on)
      .slice(0, OFFERED)
      .map((table) => ({
        id: table,
        label: <code className="font-mono text-xs">{table}</code>,
      })),
  })
  const needle = value.trim().toLowerCase()
  const startFrom: ListboxGroup = {
    id: 'domains',
    label: 'Start from a domain',
    options: domains
      .filter((domain) => domain.id.toLowerCase().includes(needle))
      .map((domain) => ({
        id: `${DOMAIN}${domain.id}`,
        label: `${domainName(domain)} (${domain.tables.length})`,
      })),
  }
  const tables = [group('present', 'On the canvas', true), group('add', 'Add to the canvas', false)]
  return (
    <Combobox
      label="Find or add a table"
      placeholder="Add a table or domain"
      className="[&>label]:sr-only"
      inputRef={inputRef}
      value={value}
      onValueChange={setValue}
      // Before anything is typed, where to start; after, the tables that match first.
      groups={(needle === '' ? [startFrom, ...tables] : [...tables, startFrom]).filter(
        (each) => each.options.length > 0,
      )}
      notice={
        matches.length === 0 && startFrom.options.length === 0 ? 'Nothing matches.' : undefined
      }
      onSelect={(id) => {
        setValue('')
        if (id.startsWith(DOMAIN)) onDomain(id.slice(DOMAIN.length))
        else onPick(id)
      }}
      onDismiss={() => setValue('')}
    />
  )
}
