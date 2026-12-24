import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { open } from '../testing/harness.tsx'

const AROUND = '?view=graph&table=public.booking'

const canvas = () => screen.findByRole('group', { name: 'Graph of tables' })
const node = async (id: string) =>
  within(await canvas()).findByRole('button', { name: new RegExp(`^${id}, `) })
const drawn = async (id: string) =>
  within(await canvas()).queryByRole('button', { name: new RegExp(`^${id}, `) })
const status = () =>
  screen
    .getAllByRole('status')
    .map((each) => each.textContent)
    .join(' ')

async function choose(
  user: UserEvent,
  menu: string,
  item: RegExp,
  role: 'menuitem' | 'menuitemradio' = 'menuitem',
): Promise<void> {
  await user.click(screen.getByRole('button', { name: menu }))
  await user.click(await screen.findByRole(role, { name: item }))
  // A choice leaves its menu open, for trying another.
  if (role === 'menuitemradio') await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
}

afterEach(() => vi.restoreAllMocks())

describe('the canvas', () => {
  it('draws a table with its neighbours and lists them as text', async () => {
    open(AROUND)
    expect(await node('public.booking_line')).toBeInTheDocument()
    expect(await node('public.guest')).toBeInTheDocument()
    expect(await drawn('public.tenant')).toBeNull()
    expect(
      screen.getAllByText('booking_id references public.booking', { exact: false }),
    ).toHaveLength(3)
    await expectNoAccessibilityViolations(screen.getByRole('region', { name: /^Around/ }))
  })

  it('selects a table to show its details, then hides it, with undo and redo', async () => {
    const user = userEvent.setup()
    const host = open(AROUND)

    fireEvent.click(await node('public.guest'))
    const details = screen.getByRole('complementary', { name: 'Details of public.guest' })
    expect(within(details).getByText('Where to write to them.')).toBeInTheDocument()
    await expectNoAccessibilityViolations(details)

    await user.click(within(details).getByRole('button', { name: 'Hide' }))
    await waitFor(async () => expect(await drawn('public.guest')).toBeNull())
    expect(host.state().canvas).toContain('!guest')
    expect(host.entries()).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await node('public.guest')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Redo' }))
    await waitFor(async () => expect(await drawn('public.guest')).toBeNull())

    await choose(user, 'View options', /Show hidden tables/)
    expect(await node('public.guest')).toBeInTheDocument()
  })

  it('adds a table from the search, expands it and collapses it again', async () => {
    const user = userEvent.setup()
    open('?view=graph')
    expect(await screen.findByText('The canvas is empty')).toBeInTheDocument()

    await user.type(screen.getByRole('combobox', { name: 'Find or add a table' }), 'property_room')
    await user.keyboard('{Enter}')
    expect(await node('public.property_room')).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: 'Expand public.property_room: add 1 joined' }),
    )
    expect(await node('public.property')).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: 'Collapse public.property_room: remove 1 joined' }),
    )
    await waitFor(async () => expect(await drawn('public.property')).toBeNull())
  })

  it('shows the join between selected tables and offers what is on the way', async () => {
    const user = userEvent.setup()
    open('?view=graph')
    const finder = await screen.findByRole('combobox', { name: 'Find or add a table' })
    for (const name of ['booking_line', 'public.guest']) {
      await user.type(finder, name)
      await user.keyboard('{Enter}')
    }
    await user.click(screen.getByRole('button', { name: 'Select several' }))
    fireEvent.click(await node('public.booking_line'))

    const bar = await screen.findByRole('region', { name: 'Selected tables' })
    expect(bar).toHaveTextContent('2 tables selected · joined by 2 joins')
    await user.click(within(bar).getByRole('button', { name: 'Copy join SQL' }))
    await expect(navigator.clipboard.readText()).resolves.toContain('JOIN public.booking AS')
    await user.click(within(bar).getByRole('button', { name: 'Add 1 table on the way' }))
    expect(await node('public.booking')).toBeInTheDocument()
    await user.click(within(bar).getByRole('button', { name: 'Clear' }))
    expect(screen.queryByRole('region', { name: 'Selected tables' })).not.toBeInTheDocument()
  })

  it('is worked from the keyboard', async () => {
    const user = userEvent.setup()
    const host = open(AROUND)
    const guest = await node('public.guest')
    guest.focus()

    await user.keyboard('{ArrowRight}')
    await waitFor(() => expect(host.state().canvas).toBeDefined())
    await user.keyboard('p')
    await waitFor(() => expect(host.state().canvas).toMatch(/guest\*-?\d+\*-?\d+\*p/))
    await user.keyboard('{Control>}z{/Control}')
    await waitFor(() => expect(host.state().canvas).not.toMatch(/\*p/))
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}')
    await waitFor(() => expect(host.state().canvas).toMatch(/\*p/))

    await user.keyboard('{Control>}a{/Control}')
    expect(await screen.findByRole('region', { name: 'Selected tables' })).toHaveTextContent(
      '5 tables selected',
    )
    await user.keyboard('{Escape}')
    await user.keyboard('l0+-=')
    await user.keyboard('f')
    expect(screen.getByRole('combobox', { name: 'Find or add a table' })).toHaveFocus()

    ;(await node('public.booking_line')).focus()
    await user.keyboard('h')
    await waitFor(async () => expect(await drawn('public.booking_line')).toBeNull())
    ;(await node('public.booking')).focus()
    await user.keyboard('c')
    await user.keyboard('e')
    ;(await node('public.booking')).focus()
    await user.keyboard('i')
    ;(await node('public.booking')).focus()
    await user.keyboard('?')
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
  })

  it('offers a menu on a table and on the canvas', async () => {
    const user = userEvent.setup()
    const host = open(AROUND)

    await user.click(await screen.findByRole('button', { name: 'Actions for public.guest' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Copy SELECT' }))
    await expect(navigator.clipboard.readText()).resolves.toContain('FROM public.guest')

    fireEvent.contextMenu(await node('public.guest'))
    await user.click(await screen.findByRole('menuitemcheckbox', { name: /Pin in place/ }))
    await waitFor(() => expect(host.state().canvas).toContain('*p'))

    const pane = (await canvas()).querySelector('.react-flow__pane') as Element
    fireEvent.contextMenu(pane)
    await user.click(await screen.findByRole('menuitem', { name: /Select every table/ }))
    expect(await screen.findByRole('region', { name: 'Selected tables' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Actions for public.guest' }))
    await user.click(await screen.findByRole('menuitem', { name: /^Isolate/ }))

    await user.click(await screen.findByRole('button', { name: 'Actions for public.booking' }))
    await user.click(await screen.findByRole('menuitem', { name: /^Hide/ }))
    await waitFor(async () => expect(await drawn('public.booking')).toBeNull())
  })

  it('changes what is drawn from the view menu', async () => {
    const user = userEvent.setup()
    const host = open(AROUND)
    await canvas()

    await choose(user, 'View options', /All columns/, 'menuitemradio')
    await waitFor(() => expect(host.state().cols).toBe('all'))
    await choose(user, 'View options', /Top to bottom/, 'menuitemradio')
    await waitFor(() => expect(host.state().dir).toBe('down'))
    await choose(user, 'View options', /Show links to hub/)
    await waitFor(() => expect(host.state().hubs).toBe('show'))
    await choose(user, 'View options', /Show the legend/)
    const legend = screen.getByRole('complementary', { name: 'Legend' })
    expect(within(legend).getByText('Any number of rows')).toBeInTheDocument()
    await user.click(within(legend).getByRole('button', { name: 'Close the legend' }))
    await choose(user, 'View options', /Turn off domain colours/)
    await choose(user, 'View options', /Clear the canvas/)
    expect(await screen.findByText('The canvas is empty')).toBeInTheDocument()
  })

  it('shares the canvas as a link, as Mermaid and as a picture', async () => {
    const user = userEvent.setup()
    open(AROUND)
    await canvas()

    await choose(user, 'Export and share', /Copy link/)
    await expect(navigator.clipboard.readText()).resolves.toContain('view=graph')
    await choose(user, 'Export and share', /Mermaid/)
    await expect(navigator.clipboard.readText()).resolves.toContain('erDiagram')

    const create = vi.fn<() => string>(() => 'blob:picture')
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn<() => void>() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await choose(user, 'Export and share', /Download SVG/)
    await waitFor(() => expect(click).toHaveBeenCalled())
    // jsdom decodes no pictures, so a PNG cannot be made here and says so.
    await choose(user, 'Export and share', /Download PNG/)
    await waitFor(() => expect(status()).toContain('could not be made'))
  })

  it('opens full screen and from a domain', async () => {
    const user = userEvent.setup()
    const host = open('?view=graph')
    await user.selectOptions(await screen.findByLabelText('Start from a domain'), 'finance')
    expect(await screen.findByRole('heading', { name: 'Domain finance' })).toBeInTheDocument()
    expect(host.state().domain).toBe('finance')

    await user.click(screen.getByRole('button', { name: 'Full screen' }))
    const dialog = await screen.findByRole('dialog', { name: 'Canvas of main' })
    expect(within(dialog).getByRole('group', { name: 'Graph of tables' })).toBeInTheDocument()
  })
})
