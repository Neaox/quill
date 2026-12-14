import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { PlainLink } from '@quill/ui'
import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { RelationsLists, type RelatedPageLink } from './document-relations-panel.tsx'

const page = (n: number): RelatedPageLink => ({
  documentId: `doc-${String(n)}`,
  title: `Page ${String(n)}`,
  href: `/w/engineering/d/page-${String(n)}-k7m3q9v2x${String(n)}`,
})
const pages = (count: number) => Array.from({ length: count }, (_, index) => page(index + 1))

describe('RelationsLists', () => {
  it('lists related pages under a heading, each a link to where it is read', () => {
    render(<RelationsLists linkComponent={PlainLink} related={pages(3)} referencedBy={[]} />)

    const nav = screen.getByRole('navigation', { name: 'Related' })
    expect(within(nav).getByRole('heading', { level: 2, name: 'Related' })).toBeInTheDocument()
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Page 1', 'Page 2', 'Page 3'])
    expect(within(nav).getByRole('link', { name: 'Page 1' })).toHaveAttribute(
      'href',
      '/w/engineering/d/page-1-k7m3q9v2x1',
    )
  })

  it('counts the pages that link here, and shows the first five before offering all', async () => {
    render(<RelationsLists linkComponent={PlainLink} related={[]} referencedBy={pages(7)} />)

    const nav = screen.getByRole('navigation', { name: 'Referenced by · 7' })
    expect(
      within(nav).getByRole('heading', { level: 2, name: 'Referenced by · 7' }),
    ).toBeInTheDocument()
    expect(within(nav).getAllByRole('link')).toHaveLength(5)

    const toggle = within(nav).getByRole('button', { name: 'Show all 7' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(toggle)

    expect(within(nav).getAllByRole('link')).toHaveLength(7)
    expect(within(nav).getByRole('button', { name: 'Show fewer' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await userEvent.click(within(nav).getByRole('button', { name: 'Show fewer' }))
    expect(within(nav).getAllByRole('link')).toHaveLength(5)
  })

  it('offers nothing to expand when five or fewer link here', () => {
    render(<RelationsLists linkComponent={PlainLink} related={[]} referencedBy={pages(5)} />)

    expect(screen.getAllByRole('link')).toHaveLength(5)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('leaves out a section that has nothing, with no heading over nothing', () => {
    const { container } = render(
      <RelationsLists linkComponent={PlainLink} related={[]} referencedBy={[]} />,
    )

    expect(container).toBeEmptyDOMElement()
    render(<RelationsLists linkComponent={PlainLink} related={pages(1)} referencedBy={[]} />)
    expect(screen.queryByRole('navigation', { name: /Referenced by/ })).not.toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(
      <RelationsLists linkComponent={PlainLink} related={pages(3)} referencedBy={pages(7)} />,
    )

    await expectNoAccessibilityViolations(container)
  })
})
