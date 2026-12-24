import { useEffect, useRef, useState } from 'react'

import { Combobox, type ListboxGroup } from '@quill/ui'

import { plural } from './plural.ts'
import type { Database, SchemaFunction } from './model.ts'
import { searchSchema, type SearchResult } from './search.ts'
import { useGoToView } from './view-link.tsx'

const GROUPS = [
  { kind: 'table', label: 'Tables' },
  { kind: 'column', label: 'Columns' },
  { kind: 'function', label: 'Functions' },
] as const

const idOf = (result: SearchResult): string => `${result.kind}|${result.label}`

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/** Search over table names, column names and descriptions; "/" moves to it. */
export function QuickSearch({
  database,
  functions,
  query,
  onQuery,
}: {
  readonly database: Database
  readonly functions: readonly SchemaFunction[]
  readonly query: string
  readonly onQuery: (value: string) => void
}) {
  // What is typed lives here so the caret does not wait on the router; the URL follows it.
  const [value, setValue] = useState(query)
  const input = useRef<HTMLInputElement>(null)
  const go = useGoToView()
  const results = searchSchema(database, functions, value)

  // Subscribes to the window's keydown stream so "/" answers from anywhere on the page.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== '/' || event.defaultPrevented) return
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return
      event.preventDefault()
      input.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const groups: ListboxGroup[] = GROUPS.map(({ kind, label }) => ({
    id: kind,
    label,
    options: results
      .filter((result) => result.kind === kind)
      .map((result) => ({
        id: idOf(result),
        label: <code className="font-mono text-xs">{result.label}</code>,
        detail:
          result.detail === undefined ? undefined : (
            <span className="line-clamp-2 text-xs text-muted">{result.detail}</span>
          ),
      })),
  })).filter((group) => group.options.length > 0)

  const change = (next: string): void => {
    setValue(next)
    onQuery(next)
  }

  return (
    <Combobox
      label="Find a table or column"
      placeholder="Name or description — press / to search"
      inputRef={input}
      value={value}
      onValueChange={change}
      groups={groups}
      notice={value.trim() !== '' && results.length === 0 ? 'Nothing matches.' : undefined}
      status={value.trim() === '' ? '' : plural(results.length, 'result')}
      onSelect={(id) => {
        const chosen = results.find((result) => idOf(result) === id)
        if (chosen === undefined) return
        setValue('')
        input.current?.blur()
        // A function has no page of its own; the overview lists them all.
        go(chosen.kind === 'function' ? {} : { view: 'table', table: chosen.table })
      }}
      onDismiss={() => change('')}
    />
  )
}
