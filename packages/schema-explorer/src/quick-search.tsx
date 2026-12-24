import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'

import { Combobox, type ListboxGroup } from '@quill/ui'

import type { SchemaModel } from './model.ts'
import { plural } from './plural.ts'
import { searchModel, type SearchResult } from './search.ts'
import { useGoToView } from './navigation.tsx'
import type { ExplorerState } from './view-state.ts'

const OFFERED = 30
const ALL = 'all'

const GROUPS = [
  { kind: 'table', label: 'Tables' },
  { kind: 'column', label: 'Columns' },
  { kind: 'function', label: 'Functions' },
] as const

const idOf = (result: SearchResult): string => `${result.kind}|${result.database}|${result.label}`

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))

/** Where a result leads: a table, at the column that matched. */
export function viewOf(result: SearchResult): ExplorerState {
  // A function has no page of its own; the overview lists them all.
  if (result.kind === 'function') return { db: result.database }
  return {
    db: result.database,
    view: 'table',
    table: result.table,
    ...(result.column === undefined ? {} : { col: result.column }),
  }
}

/** Search over names and descriptions in every database; "/" moves to it. */
export function QuickSearch({
  model,
  current,
  initial,
}: {
  readonly model: SchemaModel
  readonly current: string
  readonly initial: string
}) {
  // What is typed lives here, not in the URL: a keystroke then redraws this field alone.
  const [value, setValue] = useState(initial)
  const typed = useDeferredValue(value)
  const input = useRef<HTMLInputElement>(null)
  const go = useGoToView()
  const results = useMemo(() => searchModel(model, current, typed), [model, current, typed])
  const offered = results.slice(0, OFFERED)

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
    options: offered
      .filter((result) => result.kind === kind)
      .map((result) => ({
        id: idOf(result),
        label: <code className="font-mono text-xs">{result.label}</code>,
        detail:
          result.detail === undefined && result.database === current ? undefined : (
            <span className="line-clamp-2 text-xs text-muted">
              {result.database === current ? '' : `In ${result.database}. `}
              {result.detail}
            </span>
          ),
      })),
  })).filter((group) => group.options.length > 0)

  const count =
    results.length > OFFERED
      ? `${OFFERED} of ${plural(results.length, 'result')}`
      : plural(results.length, 'result')
  if (results.length > OFFERED) {
    groups.push({
      id: ALL,
      label: count,
      options: [{ id: ALL, label: `Show all ${plural(results.length, 'result')}` }],
    })
  }

  return (
    <Combobox
      label="Find a table or column"
      placeholder="Search tables and columns  /"
      inputRef={input}
      value={value}
      onValueChange={setValue}
      groups={groups}
      notice={value.trim() !== '' && results.length === 0 ? 'Nothing matches.' : undefined}
      status={value.trim() === '' ? '' : count}
      onSelect={(id) => {
        const chosen = offered.find((result) => idOf(result) === id)
        if (id !== ALL && chosen === undefined) return
        const find = value.trim()
        setValue('')
        input.current?.blur()
        go(chosen === undefined ? { view: 'search', find } : viewOf(chosen))
      }}
      onDismiss={() => setValue('')}
      // The placeholder says what it is; the label is for those who do not see it.
      className="[&>label]:sr-only"
    />
  )
}
