import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { cx } from '@quill/ui'

import type { SchemaSearch } from './view-state.ts'

const routeApi = getRouteApi('/_authenticated/w/$workspaceSlug/reference')

/** A view's search params, staying in the database on display. */
function inDatabase(db: string | undefined, to: SchemaSearch): SchemaSearch {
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
  readonly to: SchemaSearch
  readonly children: ReactNode
  readonly className?: string | undefined
  readonly title?: string | undefined
  readonly 'aria-current'?: 'page' | undefined
  readonly 'aria-label'?: string | undefined
}) {
  const { workspaceSlug } = routeApi.useParams()
  const db = routeApi.useSearch({ select: (search) => search.db })
  return (
    <Link
      to="/w/$workspaceSlug/reference"
      params={{ workspaceSlug }}
      search={inDatabase(db, to)}
      activeOptions={{ exact: true }}
      activeProps={{}}
      className={cx(className)}
      {...rest}
    >
      {children}
    </Link>
  )
}

/**
 * Moves to a view from code. `replace` is for a setting of the view on
 * display, which should not add a step to go back through.
 */
export function useGoToView() {
  const { workspaceSlug } = routeApi.useParams()
  const db = routeApi.useSearch({ select: (search) => search.db })
  const navigate = useNavigate()
  return (to: SchemaSearch, { replace = false }: { readonly replace?: boolean } = {}): void => {
    void navigate({
      to: '/w/$workspaceSlug/reference',
      params: { workspaceSlug },
      search: inDatabase(db, to),
      replace,
      resetScroll: !replace,
    })
  }
}
