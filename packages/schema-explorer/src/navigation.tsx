/**
 * How the explorer moves between views without knowing the host's router: the
 * host says what a view's address is and takes the change.
 */
import { createContext, useContext, type MouseEvent, type ReactNode } from 'react'

import { cx } from '@quill/ui'

import type { ExplorerState } from './view-state.ts'

export interface Navigation {
  readonly state: ExplorerState
  /** The address that shows a view, for a link that can be opened or copied. */
  readonly hrefFor: (state: ExplorerState) => string
  readonly onStateChange: (state: ExplorerState, options?: { readonly replace?: boolean }) => void
}

const NavigationContext = createContext<Navigation | undefined>(undefined)

export function NavigationProvider({
  value,
  children,
}: {
  readonly value: Navigation
  readonly children: ReactNode
}) {
  return <NavigationContext value={value}>{children}</NavigationContext>
}

export function useNavigation(): Navigation {
  const value = useContext(NavigationContext)
  if (value === undefined) throw new Error('the explorer is not mounted')
  return value
}

/** A view's state, staying in the database on display. */
function inDatabase(db: string | undefined, to: ExplorerState): ExplorerState {
  return db === undefined || to.db !== undefined ? to : { db, ...to }
}

export const linkClass =
  'rounded-sm text-accent-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring'

/** A link to another view of the explorer. */
export function ViewLink({
  to,
  children,
  className = linkClass,
  ...rest
}: {
  readonly to: ExplorerState
  readonly children: ReactNode
  readonly className?: string | undefined
  readonly title?: string | undefined
  readonly 'aria-current'?: 'page' | undefined
  readonly 'aria-label'?: string | undefined
}) {
  const { state, hrefFor, onStateChange } = useNavigation()
  const target = inDatabase(state.db, to)
  const follow = (event: MouseEvent) => {
    // A modified or middle click is the browser's: a new tab or window.
    if (event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    onStateChange(target)
  }
  return (
    <a href={hrefFor(target)} onClick={follow} className={cx(className)} {...rest}>
      {children}
    </a>
  )
}

/**
 * Moves to a view from code. `replace` is for a setting of the view on
 * display, which should not add a step to go back through.
 */
export function useGoToView() {
  const { state, onStateChange } = useNavigation()
  return (to: ExplorerState, options: { readonly replace?: boolean } = {}): void => {
    onStateChange(inDatabase(state.db, to), options)
  }
}
