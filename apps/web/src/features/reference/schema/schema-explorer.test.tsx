import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { renderApp } from '../../../lib/api/render-app.tsx'
import { jsonResponse } from '../../../lib/api/testing.ts'
import { ARTIFACT, column, table } from './testing/fixtures.ts'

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

const WIDE = {
  database: 'main',
  tables: Array.from({ length: 40 }, (_, index) =>
    table(`widget_${index}`, {
      columns: [column('id', { primaryKey: true }), column('shared_ref', { comment: 'Shared.' })],
    }),
  ),
}

const keyed = (name: string, ...targets: string[]) =>
  table(name, {
    columns: [column('id'), ...targets.map((target) => column(`${target}_id`))],
    foreignKeys: targets.map((target) => ({
      columns: [`${target.split('#')[0]}_id`],
      references: { table: target, columns: ['id'] },
    })),
  })
describe('SchemaExplorer', () => {
  it('opens on an overview of domains and the most referenced tables', async () => {
    open()
    const section = await explorer()

    expect(screen.getByRole('heading', { name: 'Start here' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'How domains connect' })).toBeInTheDocument()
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
    await screen.findByRole('option', { name: /public\.guest\.email/ })
    await user.keyboard('{Enter}')

    expect(
      await screen.findByRole('table', { name: 'Columns of public.guest' }),
    ).toBeInTheDocument()
    expect(router.state.location.search).toEqual({
      db: 'main',
      view: 'table',
      table: 'public.guest',
      col: 'email',
    })
    expect(screen.getByRole('row', { name: /email/ })).toHaveAttribute('data-selected', 'true')
    await waitFor(() => expect(document.title).toBe('public.guest - Reference'))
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

  it('lists every result when there are more than the popup offers', async () => {
    const user = userEvent.setup()
    open('', WIDE)
    const section = await explorer()

    await user.type(screen.getByRole('combobox', { name: 'Find a table or column' }), 'shared_ref')
    expect(
      await screen.findByText('30 of 40 results', { selector: '[role=status]' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: 'Show all 40 results' }))

    expect(await screen.findByRole('heading', { name: /40 results for/ })).toHaveFocus()
    expect(screen.getAllByRole('link', { name: 'shared_ref' })).toHaveLength(40)
    await expectNoAccessibilityViolations(section)
  })

  it('follows a column to where it points, and says what uses a column', async () => {
    const user = userEvent.setup()
    open('?view=table&table=public.booking')
    await explorer()
    const columns = await screen.findByRole('table', { name: 'Columns of public.booking' })

    await user.click(within(columns).getByRole('link', { name: 'id' }))
    expect(await screen.findByRole('button', { name: 'Copy link to column' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'public.booking_line' }).length).toBeGreaterThan(1)

    await user.click(within(columns).getByRole('link', { name: 'public.guest' }))
    expect(
      await screen.findByRole('table', { name: 'Columns of public.guest' }),
    ).toBeInTheDocument()
    await user.click(
      within(screen.getByRole('navigation', { name: 'Sections of this table' })).getByRole(
        'button',
        { name: 'Referenced by' },
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Copy Mermaid' }))
    await expect(navigator.clipboard.readText()).resolves.toContain('public_guest ||--o{')
    await user.click(screen.getByRole('button', { name: 'Copy Markdown' }))
    await expect(navigator.clipboard.readText()).resolves.toContain('## public.guest')
  })

  it('maps how domains connect, and opens a domain row for its tables', async () => {
    const user = userEvent.setup()
    open()
    const section = await explorer()

    expect(screen.getByRole('table', { name: 'Foreign keys between domains' })).toBeInTheDocument()
    const domains = screen.getByRole('region', { name: 'Domains' })
    const row = within(domains).getByText('finance', { selector: 'summary span' })
    await user.click(row.closest('summary') as HTMLElement)
    expect(await screen.findByRole('link', { name: 'Graph of finance' })).toBeInTheDocument()
    expect(screen.getByText(/Missing descriptions/)).toBeInTheDocument()
    await expectNoAccessibilityViolations(section)
  })

  it('opens the graph full screen', async () => {
    const user = userEvent.setup()
    open('?view=graph&table=public.booking')
    await explorer()

    await user.click(await screen.findByRole('button', { name: 'Full screen' }))

    const dialog = await screen.findByRole('dialog', { name: 'Graph of public.booking' })
    expect(await within(dialog).findByRole('group', { name: 'Graph of tables' })).toHaveAttribute(
      'data-expanded',
      'true',
    )
    await user.keyboard('{Escape}')
    await user.click(await screen.findByRole('button', { name: 'Links between neighbours' }))
  })

  it('offers each route and key, and warns when a route fans out', async () => {
    const user = userEvent.setup()
    const { router } = open('?view=path&from=public.a&to=public.b', {
      tables: [
        keyed('a', 'lookup', 'm1'),
        keyed('b', 'lookup'),
        keyed('m1', 'm2'),
        keyed('m2', 'b'),
        table('lookup'),
        table('two', {
          columns: [column('id'), column('x_id'), column('y_id')],
          foreignKeys: ['x_id', 'y_id'].map((name) => ({
            columns: [name],
            references: { table: 'lookup', columns: ['id'] },
          })),
        }),
      ],
    })
    await explorer()

    const routes = await screen.findByRole('group', { name: 'Route' })
    await user.click(within(routes).getByRole('link', { name: /2 joins/ }))
    expect(await screen.findByText('This path fans out')).toBeInTheDocument()

    await router.navigate({
      to: '.',
      search: { view: 'path', from: 'public.two', to: 'public.lookup' },
    } as never)
    await user.selectOptions(
      await screen.findByLabelText('Key for public.two to public.lookup'),
      '1',
    )
    await waitFor(() => expect(router.state.location.search).toMatchObject({ keys: '0.1' }))
    expect(screen.getByRole('group', { name: 'Join SQL' })).toHaveTextContent('two.y_id')
  })
})
