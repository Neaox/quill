import { createFileRoute } from '@tanstack/react-router'

import { ReferencePage } from '../../../../features/reference/reference-page.tsx'
import {
  readSchemaSearch,
  type SchemaSearch,
} from '../../../../features/reference/schema/view-state.ts'
import { RouteNotice } from '../../../../features/workspaces/route-notice.tsx'
import { referenceQueryOptions, workspaceQueryOptions } from '../../../../lib/api/index.ts'

/** The kind, search and view on display, as URL state so a view is linkable (ADR-013). */
export interface ReferenceRouteSearch extends SchemaSearch {
  kind?: 'code' | 'schema'
  q?: string
}

function titleOf({ view, table, domain, find, from, to }: ReferenceRouteSearch): string {
  const subject =
    view === 'table'
      ? table
      : view === 'graph'
        ? `Graph${(table ?? domain) === undefined ? '' : ` of ${table ?? domain}`}`
        : view === 'path'
          ? `Join path${from === undefined || to === undefined ? '' : ` from ${from} to ${to}`}`
          : view === 'search'
            ? `Search for ${find ?? ''}`
            : undefined
  return subject === undefined ? 'Reference' : `${subject} - Reference`
}

/**
 * The workspace's reference index, inside the shell the layout route draws.
 *
 * The loader resolves the workspace and prefetches only the snapshot's
 * metadata: the artifact itself is fetched when a reader presses Load, because
 * a code index is tens of megabytes and most visits only read the provenance.
 */
export const Route = createFileRoute('/_authenticated/w/$workspaceSlug/reference')({
  validateSearch: (search: Record<string, unknown>): ReferenceRouteSearch => {
    const kind = search['kind']
    const q = search['q']
    return {
      ...(kind === 'code'
        ? { kind: 'code' as const }
        : kind === 'schema'
          ? { kind: 'schema' as const }
          : {}),
      ...(typeof q === 'string' && q.trim() !== '' ? { q } : {}),
      ...(kind === 'code' ? {} : readSchemaSearch(search)),
    }
  },
  loaderDeps: ({ search }) => ({ kind: search.kind ?? ('schema' as const) }),
  loader: async ({ context, params, deps }) => {
    const workspace = await context.queryClient.ensureQueryData(
      workspaceQueryOptions(context.apiClient, params.workspaceSlug),
    )
    void context.queryClient.prefetchQuery(
      referenceQueryOptions(context.apiClient, workspace.id, deps.kind),
    )
  },
  // Each view of a schema is its own history entry, so each says which it is.
  head: ({ match }) => ({ meta: [{ title: titleOf(match.search) }] }),
  errorComponent: () => (
    <RouteNotice
      title="Couldn't load the reference"
      body="Something went wrong reading the last snapshot. Reload the page to try again."
    />
  ),
  component: ReferencePage,
})
