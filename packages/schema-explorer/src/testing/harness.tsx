/** A host for the tests: the view state in React, with its own history. */
import { act, render } from '@testing-library/react'
import { useSyncExternalStore } from 'react'

import { SchemaExplorer } from '../schema-explorer.tsx'
import { readExplorerState, type ExplorerState } from '../view-state.ts'
import { ARTIFACT } from './fixtures.ts'

const hrefFor = (state: ExplorerState): string =>
  `/reference?${new URLSearchParams(Object.entries(state).map(([k, v]) => [k, String(v)])).toString()}`

export function open(
  params = '',
  snapshot: unknown = ARTIFACT,
  /** The accessibility tests render into a landmark of their own. */
  initialQuery?: string,
) {
  const stack: ExplorerState[] = [
    readExplorerState(Object.fromEntries(new URLSearchParams(params))),
  ]
  const listeners = new Set<() => void>()
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  const current = () => stack.at(-1) ?? {}
  const redraw = () => {
    for (const listener of listeners) listener()
  }
  function Host() {
    const state = useSyncExternalStore(subscribe, current)
    return (
      <SchemaExplorer
        snapshot={snapshot}
        state={state}
        initialQuery={initialQuery}
        hrefFor={hrefFor}
        onStateChange={(next, { replace = false } = {}) => {
          if (replace) stack.pop()
          stack.push(next)
          redraw()
        }}
      />
    )
  }
  render(<Host />)
  return {
    /** The view state on display. */
    state: (): ExplorerState => stack.at(-1) ?? {},
    entries: (): number => stack.length,
    go(next: ExplorerState): void {
      act(() => {
        stack.push(next)
        redraw()
      })
    },
    back(): void {
      act(() => {
        stack.pop()
        redraw()
      })
    },
  }
}
