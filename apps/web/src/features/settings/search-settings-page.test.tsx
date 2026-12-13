import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import type { OrganisationSettings } from '../../lib/api/index.ts'
import { renderApp } from '../../lib/api/render-app.tsx'
import { errorResponse, jsonResponse, type FakeRoutes } from '../../lib/api/testing.ts'
import type { SearchPropertyDeclaration } from './search-properties-model.ts'
import {
  admin,
  NEXT_REVISION,
  organisationSettings,
  readOrganisation,
  REVISION,
  themeReport,
} from './settings-fixtures.ts'

const PATH = '/admin/settings/search'

const STATE: SearchPropertyDeclaration = { name: 'state', label: 'State', facet: true }

function routes(
  extra: FakeRoutes = {},
  searchProperties?: SearchPropertyDeclaration[],
): FakeRoutes {
  return {
    'GET /api/me': admin,
    'GET /api/settings/organisation': readOrganisation(
      organisationSettings(searchProperties === undefined ? {} : { searchProperties }),
    ),
    ...extra,
  }
}

function recordingPut(bodies: Array<{ settings: OrganisationSettings }>) {
  return async (request: Request) => {
    const body = (await request.json()) as { settings: OrganisationSettings }
    bodies.push(body)
    return jsonResponse(200, {
      revision: NEXT_REVISION,
      settings: body.settings,
      report: themeReport(),
    })
  }
}

const rows = () =>
  within(screen.getByRole('list', { name: 'Declared properties' })).getAllByRole('listitem')

function row(index: number): HTMLElement {
  const found = rows()[index]
  if (found === undefined) throw new Error(`There is no row ${index}`)
  return found
}

describe('the search settings screen', () => {
  it('is its own settings section, after Labels and emoji', async () => {
    renderApp(PATH, routes())

    expect(await screen.findByRole('heading', { level: 1, name: 'Search' })).toBeVisible()
    const nav = screen.getByRole('navigation', { name: 'Settings' })
    const sections = [...nav.querySelectorAll('a')].map((link) => link.textContent)
    expect(sections.indexOf('Search')).toBe(sections.indexOf('Labels and emoji') + 1)
    expect(screen.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page')
  })

  it('explains what a declared property does, with an example', async () => {
    renderApp(PATH, routes())

    await screen.findByRole('heading', { level: 1, name: 'Search' })
    expect(screen.getByText('state:proposed')).toBeVisible()
    expect(screen.getByText('state: proposed')).toBeVisible()
    expect(screen.getByText(/None declared yet/u)).toBeVisible()
  })

  it('shows what is saved', async () => {
    renderApp(PATH, routes({}, [STATE]))

    await screen.findByRole('list', { name: 'Declared properties' })
    expect(within(row(0)).getByLabelText('Name')).toHaveValue('state')
    expect(within(row(0)).getByLabelText('Label')).toHaveValue('State')
    expect(within(row(0)).getByRole('checkbox', { name: 'Count in search results' })).toBeChecked()
  })

  it('adds a property, focusing its name, and saves it at the revision it read', async () => {
    const bodies: Array<{ settings: OrganisationSettings }> = []
    renderApp(PATH, routes({ 'PUT /api/settings/organisation': recordingPut(bodies) }))
    const user = userEvent.setup()

    expect(await screen.findByRole('button', { name: 'Save' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await user.click(screen.getByRole('button', { name: 'Add property' }))
    const name = within(row(0)).getByLabelText('Name')
    expect(name).toHaveFocus()
    await user.type(name, ' Kind ')
    await user.type(within(row(0)).getByLabelText('Label'), ' Kind of page ')
    await user.click(screen.getByRole('checkbox', { name: 'Count in search results' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(bodies).toHaveLength(1)
    })
    expect(bodies[0]).toMatchObject({ expectedRevision: REVISION })
    expect(bodies[0]?.settings.searchProperties).toEqual([
      { name: 'kind', label: 'Kind of page', facet: true },
    ])
    // The rest of the document is what was read.
    expect(bodies[0]?.settings.theme).toEqual(organisationSettings().theme)
    expect(await screen.findByRole('button', { name: 'Save' })).toHaveAccessibleDescription(
      'No changes to save',
    )
  })

  it('edits and removes a saved property, dropping the list once it is empty', async () => {
    const bodies: Array<{ settings: OrganisationSettings }> = []
    renderApp(
      PATH,
      routes({ 'PUT /api/settings/organisation': recordingPut(bodies) }, [
        STATE,
        { name: 'kind', label: 'Kind', facet: false },
      ]),
    )
    const user = userEvent.setup()

    const label = await screen.findByDisplayValue('Kind')
    await user.clear(label)
    await user.type(label, 'Page kind')
    await user.click(screen.getByRole('button', { name: 'Remove the property state' }))
    expect(rows()).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Add property' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(bodies).toHaveLength(1)
    })
    expect(bodies[0]?.settings.searchProperties).toEqual([
      { name: 'kind', label: 'Page kind', facet: false },
    ])

    await user.click(await screen.findByRole('button', { name: 'Remove the property kind' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(bodies).toHaveLength(2)
    })
    expect(bodies[1]?.settings).not.toHaveProperty('searchProperties')
  })

  it('names each problem beside its field, and will not save until they are fixed', async () => {
    const { container } = renderApp(PATH, routes({}, [STATE]))
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add property' }))
    const second = row(1)
    const name = within(second).getByLabelText('Name')
    const label = within(second).getByLabelText('Label')
    expect(name).toBeInvalid()
    expect(name).toHaveAccessibleDescription('A property needs a name.')
    expect(label).toHaveAccessibleDescription('A property needs a label.')
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('button', { name: 'Save' })).toHaveAccessibleDescription(
      'Fix the marked fields to save',
    )

    await user.type(name, 'tag')
    expect(name).toHaveAccessibleDescription(/“tag” is a built-in filter/u)
    await user.clear(name)
    await user.type(name, '9lives')
    expect(name).toHaveAccessibleDescription(/Start with a letter/u)
    await user.clear(name)
    await user.type(name, 'state')
    expect(name).toHaveAccessibleDescription('“state” is declared above already.')
    await expectNoAccessibilityViolations(container)

    await user.clear(name)
    await user.type(name, 'area')
    await user.type(label, 'Area')
    expect(name).toBeValid()
    expect(label).toBeValid()
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-disabled')
  })

  it('stops at twenty, and says why', async () => {
    const twenty = Array.from({ length: 20 }, (_, index) => ({
      name: `p${index}`,
      label: `P${index}`,
      facet: false,
    }))
    renderApp(PATH, routes({}, twenty))

    const add = await screen.findByRole('button', { name: 'Add property' })
    expect(add).toBeDisabled()
    expect(add).toHaveAccessibleDescription(/at most 20/u)
  })

  it('says which counted properties a search will not count, past four', async () => {
    renderApp(
      PATH,
      routes(
        {},
        ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, label: name.toUpperCase(), facet: true })),
      ),
    )

    expect(await screen.findByText(/counts at most 4 properties/u)).toBeVisible()
    expect(screen.getByText(/counts at most 4 properties/u)).toHaveTextContent('e')
  })

  it('shows what somebody else saved when the write conflicts', async () => {
    let read = organisationSettings()
    renderApp(PATH, {
      ...routes(),
      'GET /api/settings/organisation': () =>
        jsonResponse(200, { revision: REVISION, settings: read }),
      'PUT /api/settings/organisation': () => {
        read = organisationSettings({ searchProperties: [STATE] })
        return errorResponse(409, 'settings_conflict', 'Somebody else changed these settings', {
          revision: NEXT_REVISION,
        })
      },
    })
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Add property' }))
    await user.type(screen.getByLabelText('Name'), 'kind')
    await user.type(screen.getByLabelText('Label'), 'Kind')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText(/Somebody else changed these search settings/u)).toBeVisible()
    expect(await screen.findByText('Declared: State (state)')).toBeVisible()
  })

  it('has no accessibility violations', async () => {
    const { container } = renderApp(PATH, routes({}, [STATE]))

    await screen.findByRole('heading', { level: 1, name: 'Search' })
    await expectNoAccessibilityViolations(container)
  })
})
