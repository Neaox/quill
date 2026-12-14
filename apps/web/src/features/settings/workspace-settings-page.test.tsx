import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import type { LayoutSettings } from '../../lib/api/index.ts'
import { renderApp } from '../../lib/api/render-app.tsx'
import { errorResponse, jsonResponse, type FakeRoutes } from '../../lib/api/testing.ts'
import type { SearchPropertyDeclaration } from './search-properties-model.ts'
import {
  admin,
  member,
  NEXT_REVISION,
  organisationSettings,
  readOrganisation,
  REVISION,
} from './settings-fixtures.ts'

const PATH = '/w/acme/settings'

const INHERITED: LayoutSettings = {
  comments: 'panel',
  history: 'timeline',
  navigation: 'tree',
  header: 'readout',
  rules: 'hairline',
}

const STATE: SearchPropertyDeclaration = { name: 'state', label: 'State', facet: true }

const workspace = () =>
  jsonResponse(200, {
    id: 'ws-1',
    unitId: 'unit-1',
    name: 'Acme',
    slug: 'acme',
    createdAt: '2026-01-01T00:00:00.000Z',
  })

interface SettingsOptions {
  readonly layout?: LayoutSettings
  readonly locked?: boolean
  readonly effective?: LayoutSettings
  readonly searchProperties?: SearchPropertyDeclaration[]
}

function workspaceSettings(options: SettingsOptions = {}) {
  const {
    layout,
    locked = false,
    effective = options.layout ?? INHERITED,
    searchProperties,
  } = options
  return () =>
    jsonResponse(200, {
      revision: REVISION,
      settings: {
        version: 1,
        workspaceId: 'ws-1',
        ...(layout === undefined ? {} : { layout }),
        ...(searchProperties === undefined ? {} : { searchProperties }),
      },
      effective: {
        layout: effective,
        layoutSource: layout === undefined ? 'organisation' : 'workspace',
        layoutLocked: locked,
      },
    })
}

function routes(extra: FakeRoutes = {}): FakeRoutes {
  return {
    'GET /api/me': admin,
    'GET /api/workspaces': () => jsonResponse(200, []),
    'GET /api/workspaces/{id}': workspace,
    'GET /api/workspaces/{id}/tree': () => jsonResponse(200, { collections: [] }),
    'GET /api/workspaces/{id}/settings': workspaceSettings(),
    'GET /api/settings/organisation': readOrganisation(
      organisationSettings({ searchProperties: [STATE] }),
    ),
    ...extra,
  }
}

function recordingPut(bodies: Array<Record<string, unknown>>) {
  return async (request: Request) => {
    const body = (await request.json()) as Record<string, unknown>
    bodies.push(body)
    return jsonResponse(200, { revision: NEXT_REVISION, settings: body['settings'] })
  }
}

const propertiesSection = () => screen.getByRole('region', { name: 'Search properties' })

describe('a workspace’s settings', () => {
  it('renders inside the workspace shell', async () => {
    renderApp(PATH, routes())

    expect(await screen.findByRole('heading', { level: 1, name: 'Acme settings' })).toBeVisible()
    // The shell is still there to go somewhere else with.
    expect(screen.getByRole('navigation', { name: 'Documents' })).toBeInTheDocument()
  })

  it('offers no identity: that belongs to the organisation', async () => {
    renderApp(PATH, routes())

    await screen.findByRole('heading', { level: 1, name: 'Acme settings' })
    expect(screen.queryByRole('group', { name: 'Accent' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Reading face')).not.toBeInTheDocument()
  })

  it('inherits by default, and says what that is today', async () => {
    renderApp(PATH, routes())

    expect(
      await screen.findByRole('radio', { name: 'Follow the organisation’s default' }),
    ).toBeChecked()
    expect(screen.getByText(/Today that is Navigation: Tree/)).toBeVisible()
    // The axes only appear once this workspace is choosing for itself.
    expect(screen.queryByRole('group', { name: 'Navigation' })).not.toBeInTheDocument()
  })

  it('overrides the organisation’s default, writing a layout of its own', async () => {
    const bodies: Array<Record<string, unknown>> = []
    renderApp(PATH, routes({ 'PUT /api/workspaces/{id}/settings': recordingPut(bodies) }))

    await userEvent.click(await screen.findByRole('radio', { name: 'Choose for this workspace' }))
    await userEvent.click(screen.getByRole('radio', { name: /Sidenotes/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(bodies).toHaveLength(1)
    })
    expect(bodies[0]).toMatchObject({ expectedRevision: REVISION })
    const saved = bodies[0]?.['settings'] as { layout: LayoutSettings; workspaceId: string }
    expect(saved.workspaceId).toBe('ws-1')
    expect(saved.layout.comments).toBe('sidenotes')
    expect(bodies[0]).toMatchObject({ changeNote: 'Workspace layout' })
  })

  it('goes back to inheriting by dropping the layout, not by copying the default', async () => {
    const bodies: Array<Record<string, unknown>> = []
    renderApp(
      PATH,
      routes({
        'GET /api/workspaces/{id}/settings': workspaceSettings({
          layout: { ...INHERITED, navigation: 'tabs' },
        }),
        'PUT /api/workspaces/{id}/settings': recordingPut(bodies),
      }),
    )

    await userEvent.click(
      await screen.findByRole('radio', { name: 'Follow the organisation’s default' }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(bodies).toHaveLength(1)
    })
    // Absence is what inheriting means: a copy would stop following the
    // organisation the next time it changed its default.
    expect(bodies[0]?.['settings']).toEqual({ version: 1, workspaceId: 'ws-1' })
  })

  it('shows the locked arrangement, refused rather than hidden', async () => {
    renderApp(
      PATH,
      routes({
        'GET /api/workspaces/{id}/settings': workspaceSettings({
          locked: true,
          effective: { ...INHERITED, rules: 'cards' },
        }),
      }),
    )

    expect(await screen.findByText('The organisation decides the layout')).toBeVisible()
    // Once in the notice that names who decided, once in the "today that is" line.
    expect(screen.getAllByText(/Dividers: Cards/).length).toBeGreaterThan(0)
    expect(screen.getByRole('radio', { name: 'Choose for this workspace' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('says so when the lock is turned on while the page is open', async () => {
    renderApp(
      PATH,
      routes({
        'PUT /api/workspaces/{id}/settings': () =>
          errorResponse(
            409,
            'workspace_layout_locked',
            'This organisation decides the layout for every workspace',
          ),
      }),
    )

    await userEvent.click(await screen.findByRole('radio', { name: 'Choose for this workspace' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('This layout was refused')).toBeVisible()
    expect(screen.getByText(/locked layout while this page was open/)).toBeVisible()
  })

  it('shows what somebody else saved when the write conflicts', async () => {
    let read = workspaceSettings()
    renderApp(
      PATH,
      routes({
        'GET /api/workspaces/{id}/settings': () => read(),
        'PUT /api/workspaces/{id}/settings': () => {
          read = workspaceSettings({ layout: { ...INHERITED, header: 'breadcrumb' } })
          return errorResponse(409, 'settings_conflict', 'Somebody else changed these settings', {
            revision: NEXT_REVISION,
          })
        },
      }),
    )

    await userEvent.click(await screen.findByRole('radio', { name: 'Choose for this workspace' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText(/Somebody else changed these workspace settings/)).toBeVisible()
    expect(await screen.findByText(/Header: Breadcrumb bar/)).toBeVisible()

    await userEvent.click(screen.getByRole('button', { name: 'Load their version' }))

    expect(screen.getByRole('radio', { name: /Breadcrumb bar/ })).toBeChecked()
  })

  it('is not a page somebody who cannot manage the workspace reaches', async () => {
    renderApp(PATH, routes({ 'GET /api/me': member }))

    expect(await screen.findByText('This page is not available')).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Acme settings' })).not.toBeInTheDocument()
  })

  it('is offered from the workspace overflow, and only to somebody who can open it', async () => {
    renderApp('/w/acme', routes())

    await screen.findByRole('navigation', { name: 'Documents' })
    await userEvent.click(
      screen.getByRole('button', { name: 'More actions for the Acme workspace' }),
    )

    expect(await screen.findByRole('menuitem', { name: 'Workspace settings' })).toBeVisible()
  })

  it('is absent from the overflow for somebody who cannot open it', async () => {
    renderApp('/w/acme', {
      ...routes({ 'GET /api/me': member }),
      'GET /api/workspaces/{workspaceId}/documents': () => jsonResponse(200, []),
    })

    await screen.findByRole('navigation', { name: 'Documents' })
    // A menu with nothing in it is not a menu (docs/design/feedback.md).
    expect(
      screen.queryByRole('button', { name: 'More actions for the Acme workspace' }),
    ).not.toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = renderApp(PATH, routes())

    await screen.findByRole('heading', { level: 1, name: 'Acme settings' })
    await expectNoAccessibilityViolations(container)
  })

  describe('search properties', () => {
    it('shows the organisation’s declarations, read-only, above the workspace’s own', async () => {
      renderApp(PATH, routes())

      const table = await screen.findByRole('table', { name: 'Declared by the organisation' })
      expect(within(table).getByRole('rowheader', { name: 'state' })).toBeVisible()
      expect(within(table).getByRole('cell', { name: 'State' })).toBeVisible()
      expect(within(table).getByRole('cell', { name: 'Counted' })).toBeVisible()
      expect(within(table).queryByRole('textbox')).not.toBeInTheDocument()
      expect(within(propertiesSection()).getByText(/None declared yet/u)).toBeVisible()
    })

    it('says when the organisation declares none', async () => {
      renderApp(
        PATH,
        routes({ 'GET /api/settings/organisation': readOrganisation(organisationSettings()) }),
      )

      expect(await screen.findByText(/The organisation declares none/u)).toBeVisible()
      expect(
        screen.queryByRole('table', { name: 'Declared by the organisation' }),
      ).not.toBeInTheDocument()
    })

    it('says so when the organisation’s declarations cannot be read, and still edits its own', async () => {
      renderApp(
        PATH,
        routes({
          'GET /api/settings/organisation': () => errorResponse(500, 'internal', 'Broken'),
        }),
      )

      expect(
        await screen.findByText(/organisation’s declarations could not be read/u),
      ).toBeVisible()
      expect(screen.getByRole('button', { name: 'Add property' })).toBeEnabled()
    })

    it('saves the workspace’s own, leaving the layout as it was', async () => {
      const bodies: Array<Record<string, unknown>> = []
      renderApp(PATH, routes({ 'PUT /api/workspaces/{id}/settings': recordingPut(bodies) }))
      const user = userEvent.setup()

      await user.click(await screen.findByRole('button', { name: 'Add property' }))
      await user.type(screen.getByLabelText('Name'), 'kind')
      await user.type(screen.getByLabelText('Label'), ' Kind ')
      await user.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => {
        expect(bodies).toHaveLength(1)
      })
      expect(bodies[0]).toMatchObject({
        expectedRevision: REVISION,
        changeNote: 'Workspace search properties',
        settings: {
          version: 1,
          workspaceId: 'ws-1',
          searchProperties: [{ name: 'kind', label: 'Kind', facet: false }],
        },
      })
      expect(bodies[0]?.['settings']).not.toHaveProperty('layout')
    })

    it('names both in the change note when both changed', async () => {
      const bodies: Array<Record<string, unknown>> = []
      renderApp(PATH, routes({ 'PUT /api/workspaces/{id}/settings': recordingPut(bodies) }))
      const user = userEvent.setup()

      await user.click(await screen.findByRole('radio', { name: 'Choose for this workspace' }))
      await user.click(screen.getByRole('button', { name: 'Add property' }))
      await user.type(screen.getByLabelText('Name'), 'kind')
      await user.type(screen.getByLabelText('Label'), 'Kind')
      await user.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => {
        expect(bodies).toHaveLength(1)
      })
      expect(bodies[0]).toMatchObject({ changeNote: 'Workspace layout and search properties' })
    })

    it('removes one, dropping the list once it is empty', async () => {
      const bodies: Array<Record<string, unknown>> = []
      renderApp(
        PATH,
        routes({
          'GET /api/workspaces/{id}/settings': workspaceSettings({
            searchProperties: [{ name: 'kind', label: 'Kind', facet: true }],
          }),
          'PUT /api/workspaces/{id}/settings': recordingPut(bodies),
        }),
      )
      const user = userEvent.setup()

      await user.click(await screen.findByRole('button', { name: 'Remove the property kind' }))
      await user.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => {
        expect(bodies).toHaveLength(1)
      })
      expect(bodies[0]?.['settings']).toEqual({ version: 1, workspaceId: 'ws-1' })
    })

    it('says when the organisation already declares a name, and that its declaration applies', async () => {
      renderApp(PATH, routes())
      const user = userEvent.setup()

      await user.click(await screen.findByRole('button', { name: 'Add property' }))
      const name = screen.getByLabelText('Name')
      await user.type(name, 'state')

      expect(name).toBeValid()
      expect(name).toHaveAccessibleDescription(/organisation declares “state”/u)
    })

    it('counts the organisation’s first when more than four are counted', async () => {
      renderApp(
        PATH,
        routes({
          'GET /api/settings/organisation': readOrganisation(
            organisationSettings({
              searchProperties: ['a', 'b', 'c', 'd'].map((name) => ({
                name,
                label: name,
                facet: true,
              })),
            }),
          ),
          'GET /api/workspaces/{id}/settings': workspaceSettings({
            searchProperties: [{ name: 'kind', label: 'Kind', facet: true }],
          }),
        }),
      )

      const note = await screen.findByText(/counts at most 4 properties/u)
      expect(note).toHaveTextContent('the organisation’s first')
      expect(note).toHaveTextContent('kind')
    })

    it('will not save a property with a problem', async () => {
      renderApp(PATH, routes())
      const user = userEvent.setup()

      await user.click(await screen.findByRole('button', { name: 'Add property' }))
      await user.type(screen.getByLabelText('Name'), 'owner')

      expect(screen.getByLabelText('Name')).toBeInvalid()
      expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')
      expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription(
        'Fix the marked fields to save',
      )
    })

    it('saves them while the organisation locks the layout, without the layout it cannot take', async () => {
      const bodies: Array<Record<string, unknown>> = []
      renderApp(
        PATH,
        routes({
          'GET /api/workspaces/{id}/settings': workspaceSettings({
            locked: true,
            layout: { ...INHERITED, navigation: 'tabs' },
            effective: INHERITED,
          }),
          'PUT /api/workspaces/{id}/settings': recordingPut(bodies),
        }),
      )
      const user = userEvent.setup()

      expect(await screen.findByText(/saving this page drops it/u)).toBeVisible()
      // The lock still holds the layout.
      expect(screen.getByRole('radio', { name: 'Choose for this workspace' })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')

      await user.click(screen.getByRole('button', { name: 'Add property' }))
      await user.type(screen.getByLabelText('Name'), 'kind')
      await user.type(screen.getByLabelText('Label'), 'Kind')
      await user.click(screen.getByRole('button', { name: 'Save' }))

      await waitFor(() => {
        expect(bodies).toHaveLength(1)
      })
      // The server refuses a layout while the lock is on.
      expect(bodies[0]?.['settings']).toEqual({
        version: 1,
        workspaceId: 'ws-1',
        searchProperties: [{ name: 'kind', label: 'Kind', facet: false }],
      })
      expect(bodies[0]).toMatchObject({ changeNote: 'Workspace search properties' })
    })

    it('has no accessibility violations with declarations on both sides', async () => {
      const { container } = renderApp(
        PATH,
        routes({
          'GET /api/workspaces/{id}/settings': workspaceSettings({
            searchProperties: [{ name: 'kind', label: 'Kind', facet: false }],
          }),
        }),
      )

      await screen.findByRole('table', { name: 'Declared by the organisation' })
      await expectNoAccessibilityViolations(container)
    })
  })
})
