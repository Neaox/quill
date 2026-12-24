/**
 * Undo and redo over the view state: every change to the canvas is a new state
 * written in place, so the earlier ones are kept here to go back to.
 */
import { useState } from 'react'

import { useGoToView } from '../navigation.tsx'
import type { ExplorerState } from '../view-state.ts'

const KEPT = 100

export function useHistory(state: ExplorerState) {
  const go = useGoToView()
  const [history, setHistory] = useState<{
    readonly past: readonly ExplorerState[]
    readonly future: readonly ExplorerState[]
  }>({ past: [], future: [] })
  const show = (next: ExplorerState): void => go(next, { replace: true })

  return {
    commit(next: ExplorerState): void {
      setHistory({ past: [...history.past.slice(1 - KEPT), state], future: [] })
      show(next)
    },
    undo:
      history.past.length === 0
        ? undefined
        : (): void => {
            const previous = history.past.at(-1) ?? state
            setHistory({ past: history.past.slice(0, -1), future: [state, ...history.future] })
            show(previous)
          },
    redo:
      history.future.length === 0
        ? undefined
        : (): void => {
            const [next = state, ...rest] = history.future
            setHistory({ past: [...history.past, state], future: rest })
            show(next)
          },
  }
}
