import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { ArchivedNotice } from './archived-notice.tsx'

describe('ArchivedNotice', () => {
  it('says how many archived pages the results leave out, and offers them', async () => {
    const onShow = vi.fn<() => void>()
    render(<ArchivedNotice count={3} onShow={onShow} />)

    expect(screen.getByText(/3 archived pages not shown\./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Show them' }))
    expect(onShow).toHaveBeenCalledOnce()
  })

  it('says it in the singular for one', () => {
    render(<ArchivedNotice count={1} onShow={vi.fn<() => void>()} />)

    expect(screen.getByText(/1 archived page not shown\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Show it' })).toBeInTheDocument()
  })

  it('formats a large count for the reader', () => {
    render(<ArchivedNotice count={1234} onShow={vi.fn<() => void>()} />)

    expect(screen.getByText(/1,234 archived pages not shown\./)).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = render(<ArchivedNotice count={3} onShow={vi.fn<() => void>()} />)

    await expectNoAccessibilityViolations(container)
  })
})
