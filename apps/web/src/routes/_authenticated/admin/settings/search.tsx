import { createFileRoute } from '@tanstack/react-router'

import { SearchSettingsPage } from '../../../../features/settings/search-settings-page.tsx'
import { SettingsRouteError } from '../../../../features/settings/settings-route-error.tsx'
import { organisationSettingsQueryOptions } from '../../../../lib/api/index.ts'

/** The organisation's declared search properties (ADR-010, amendment of 2026-12-14). */
export const Route = createFileRoute('/_authenticated/admin/settings/search')({
  head: () => ({ meta: [{ title: 'Search settings' }] }),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData(organisationSettingsQueryOptions(context.apiClient))
  },
  errorComponent: ({ error }) => <SettingsRouteError error={error} />,
  component: SearchSettingsPage,
})
