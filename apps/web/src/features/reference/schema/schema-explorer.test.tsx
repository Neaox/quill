import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { renderApp } from '../../../lib/api/render-app.tsx'
import { jsonResponse } from '../../../lib/api/testing.ts'
import { ARTIFACT, table } from './testing/fixtures.ts'

const SNAPSHOT = {
  id: 'snapshot-1',
  kind: 'schema',
  sourceCommit: 'abc1234',
  capturedAt: '2026-01-01T00:00:00.000Z',
  artifactVersion: 1,
  artifactSize: 2048,
  symbolCount: 0,
  tableCount: 9,
  artifactUrl: '/api/workspaces/acme/reference/schema/artifact?snapshot=snapshot-1',
}

function open(params = '', artifact: unknown = ARTIFACT) {
  return renderApp(`/w/acme/reference${params}`, {
    'GET /api/me': () =>
      jsonResponse(200, {
        id: 'user-1',
        email: 'reader@example.com',
        displayName: 'Reader',
        emailVerified: true,
        isInstanceAdmin: false,
      }),
    'GET /api/workspaces/{id}': () =>
      jsonResponse(200, {
        id: 'acme',
        unitId: 'unit-1',
        name: 'Acme',
        slug: 'acme',
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    'GET /api/workspaces/{id}/tree': () => jsonResponse(200, { collections: [] }),
    'GET /api/workspaces/{id}/reference/{kind}': () =>
      jsonResponse(200, { latest: SNAPSHOT, history: [SNAPSHOT] }),
    'GET /api/workspaces/{id}/reference/{kind}/artifact': () => jsonResponse(200, artifact),
  })
}

const explorer = async () => {
  const heading = await screen.findByRole('heading', { name: /^Schema of/ })
  const section = heading.parentElement
  if (section === null) throw new Error('no explorer')
  return section
}

describe('SchemaExplorer', () => {
  it('opens on an overview of domains and the most referenced tables', async () => {
    open()
    const section = await explorer()

    expect(screen.getByRole('heading', { name: 'Start here' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'public.booking' })).toBeInTheDocument()
    expect(screen.getByText('public.current_tenant()')).toBeInTheDocument()
    await expectNoAccessibilityViolations(section)
  })

  it('shows a table, filters its columns and follows a foreign key, with back', async () => {
    const user = userEvent.setup()
    const { router } = open('?view=table&table=public.booking')
    const section = await explorer()

    const columns = await screen.findByRole('table', { name: 'Columns of public.booking' })
    expect(screen.getByText('Row-level security')).toBeInTheDocument()
    expect(screen.getByText('tenant_isolation')).toBeInTheDocument()
    await expectNoAccessibilityViolations(section)

    await user.type(screen.getByLabelText('Filter columns'), 'status')
    expect(within(columns).getAllByRole('row')).toHaveLength(2)

    const references = screen.getByRole('region', { name: /^References/ })
    await user.click(within(references).getByRole('link', { name: 'public.guest' }))
    expect(
      await screen.findByRole('table', { name: 'Columns of public.guest' }),
    ).toBeInTheDocument()

    router.history.back()
    expect(
      await screen.findByRole('table', { name: 'Columns of public.booking' }),
    ).toBeInTheDocument()
  })

  it('copies the SELECT', async () => {
    const user = userEvent.setup()
    open('?view=table&table=public.guest')

    await user.click(await screen.findByRole('button', { name: 'Copy SELECT' }))

    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    await expect(navigator.clipboard.readText()).resolves.toContain('FROM public.guest')
  })

  it('searches from "/" and opens the result chosen', async () => {
    const user = userEvent.setup()
    const { router } = open()
    await explorer()

    await user.keyboard('/')
    const search = screen.getByRole('combobox', { name: 'Find a table or column' })
    expect(search).toHaveFocus()
    await user.type(search, 'email')
    await user.keyboard('{Enter}')

    expect(
      await screen.findByRole('table', { name: 'Columns of public.guest' }),
    ).toBeInTheDocument()
    expect(router.state.location.search).toEqual({ view: 'table', table: 'public.guest' })
  })

  it('collapses a domain and filters the tree', async () => {
    const user = userEvent.setup()
    open()
    await explorer()
    const tree = screen.getByRole('navigation', { name: 'Tables by domain' })

    await user.click(within(tree).getByRole('button', { name: /booking/ }))
    expect(within(tree).queryByRole('link', { name: 'booking_line' })).not.toBeInTheDocument()

    await user.type(within(tree).getByLabelText('Filter the list'), 'invoice')
    expect(within(tree).getAllByRole('link')).toHaveLength(2)
  })

  it('draws a neighbourhood with a list of it, and reveals hub links', async () => {
    const user = userEvent.setup()
    const { router } = open('?view=graph&table=public.booking')
    const section = await explorer()

    const canvas = await screen.findByRole('group', { name: 'Graph of tables' })
    expect(within(canvas).getByRole('link', { name: 'booking_line' })).toBeInTheDocument()
    expect(
      screen.getAllByText('booking_id references public.booking', { exact: false }),
    ).toHaveLength(3)
    await expectNoAccessibilityViolations(section)

    await user.click(screen.getByRole('button', { name: 'Show 5 hidden hub links' }))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ hubs: 'show' }))
    await user.click(screen.getByRole('link', { name: 'Two steps' }))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ depth: 2 }))
    await user.click(screen.getByRole('button', { name: 'All columns' }))
    await waitFor(() => expect(router.state.location.search).toMatchObject({ cols: 'all' }))
  })

  it('draws a domain chosen from the list, and asks for one first', async () => {
    const user = userEvent.setup()
    open('?view=graph')
    await explorer()
    expect(screen.getByText(/Choose a domain, or a table/)).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Domain'), 'finance')
    expect(await screen.findByRole('heading', { name: 'Domain finance' })).toBeInTheDocument()
  })

  it('finds a join path between two tables', async () => {
    const user = userEvent.setup()
    open('?view=path&from=public.guest')
    const section = await explorer()

    const to = screen.getByRole('combobox', { name: 'To table' })
    await user.type(to, 'invoice')
    await user.keyboard('{Enter}')

    expect(await screen.findByText('2 joins')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Join SQL' })).toHaveTextContent(
      'JOIN finance.invoice AS invoice',
    )
    await expectNoAccessibilityViolations(section)

    await user.click(screen.getByRole('button', { name: 'Swap' }))
    await waitFor(() =>
      expect(screen.getByRole('group', { name: 'Join SQL' })).toHaveTextContent(
        'FROM finance.invoice',
      ),
    )
  })

  it('switches between databases', async () => {
    const user = userEvent.setup()
    open('', {
      tables: [table('account', { database: 'billing' }), table('login', { database: 'auth' })],
    })
    await explorer()

    await user.selectOptions(screen.getByLabelText('Database'), 'billing')

    expect(await screen.findByRole('heading', { name: 'Schema of billing' })).toBeInTheDocument()
  })

  it('says when a linked table is gone', async () => {
    open('?view=table&table=public.gone')
    expect(await screen.findByText('No such table')).toBeInTheDocument()
  })
})
