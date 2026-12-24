/** One field to find a table on the canvas, or to put one there. */
import { useState, type Ref } from 'react'

import { Combobox, type ListboxGroup } from '@quill/ui'

import type { Database } from '../model.ts'
import { searchSchema } from '../search.ts'

const OFFERED = 8

export function TableFinder({
  database,
  present,
  onPick,
  inputRef,
}: {
  readonly database: Database
  readonly present: ReadonlySet<string>
  readonly onPick: (id: string) => void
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
  return (
    <Combobox
      label="Find or add a table"
      placeholder="Table or column name"
      inputRef={inputRef}
      value={value}
      onValueChange={setValue}
      opens="on-request"
      groups={[
        group('present', 'On the canvas', true),
        group('add', 'Add to the canvas', false),
      ].filter((each) => each.options.length > 0)}
      notice={matches.length === 0 ? 'Nothing matches.' : undefined}
      onSelect={(id) => {
        setValue('')
        onPick(id)
      }}
      onDismiss={() => setValue('')}
    />
  )
}
