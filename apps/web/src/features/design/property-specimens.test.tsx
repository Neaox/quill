import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { PropertySpecimens } from './property-specimens.tsx'

describe('the property specimens', () => {
  it('show the superseded banner with a day and a replacement, without a day, and without a replacement', async () => {
    const { container } = render(<PropertySpecimens />)

    const banners = screen.getAllByRole('note', { name: 'No longer applies' })
    expect(banners).toHaveLength(3)
    expect(banners[0]).toHaveTextContent(
      'This page no longer applies. It was superseded on Wed 2 Dec 2026 by “Failover runbook, v2”.',
    )
    expect(banners[1]).toHaveTextContent(
      'This page no longer applies. It was superseded by “Failover runbook, v2”.',
    )
    expect(banners[2]).toHaveTextContent(
      'This page no longer applies. It was superseded on Wed 2 Dec 2026. It is kept for reference.',
    )
    expect(screen.getAllByRole('link', { name: 'Open Failover runbook, v2' })).toHaveLength(2)
    await expectNoAccessibilityViolations(container)
  })
})
