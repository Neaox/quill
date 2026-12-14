import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '../../testing/axe.ts'
import { SupersededBanner } from './superseded-banner.tsx'

const REPLACEMENT = {
  target: {
    to: '/w/$workspaceSlug/d/$documentId',
    params: { workspaceSlug: 'eng', documentId: 'setup-k7m3q9v2rt' },
  },
  title: 'Setting up',
} as const

describe('SupersededBanner', () => {
  it('says the page no longer applies, when it was superseded and by what', async () => {
    const { container } = render(
      <SupersededBanner supersededOn="2026-12-02" replacement={REPLACEMENT} />,
    )
    const banner = screen.getByRole('note', { name: 'No longer applies' })
    expect(banner).toHaveTextContent(
      'This page no longer applies. It was superseded on Wed 2 Dec 2026 by “Setting up”.',
    )
    expect(banner.querySelector('time')).toHaveAttribute('datetime', '2026-12-02')
    await expectNoAccessibilityViolations(container)
  })

  it('leads to the replacement with a button-sized link named for it', () => {
    render(<SupersededBanner supersededOn="2026-12-02" replacement={REPLACEMENT} />)
    const action = screen.getByRole('link', { name: 'Open Setting up' })
    expect(action).toHaveAttribute('href', '/w/eng/d/setup-k7m3q9v2rt')
    expect(action).toHaveClass('superseded-banner-action')
  })

  it('is a note, never an alert, because nothing has gone wrong', () => {
    render(<SupersededBanner replacement={REPLACEMENT} />)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('leaves out the day when the page does not give one', () => {
    const { container } = render(<SupersededBanner replacement={REPLACEMENT} />)
    expect(screen.getByRole('note')).toHaveTextContent(
      'This page no longer applies. It was superseded by “Setting up”.',
    )
    expect(container.querySelector('time')).toBeNull()
  })

  it('says it is kept for reference when there is no replacement to follow', async () => {
    const { container } = render(<SupersededBanner />)
    expect(screen.getByRole('note')).toHaveTextContent(
      'This page no longer applies. It is kept for reference.',
    )
    expect(screen.queryByRole('link')).toBeNull()
    await expectNoAccessibilityViolations(container)
  })

  it('still gives the day when there is no replacement', () => {
    render(<SupersededBanner supersededOn="2026-12-02" />)
    expect(screen.getByRole('note')).toHaveTextContent(
      'This page no longer applies. It was superseded on Wed 2 Dec 2026. It is kept for reference.',
    )
  })
})
