import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { COPIED_PAGE_MS } from '@quill/design-css/copy-markdown-markup'
import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { CopyMarkdownButton } from './copy-markdown-button.tsx'

const original = Object.getOwnPropertyDescriptor(window.navigator, 'clipboard')

function clipboardThat(refuse: boolean): string[] {
  const written: string[] = []
  Object.defineProperty(window.navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => {
        if (refuse) throw new Error('denied')
        written.push(text)
      },
    },
  })
  return written
}

describe('CopyMarkdownButton', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run()
      return 0
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    if (original === undefined) Reflect.deleteProperty(window.navigator, 'clipboard')
    else Object.defineProperty(window.navigator, 'clipboard', original)
  })

  it('is a button named Copy as Markdown, with no accessibility violations', async () => {
    const { container } = render(<CopyMarkdownButton loadMarkdown={async () => '# A\n'} />)
    expect(screen.getByRole('button', { name: 'Copy as Markdown' })).toBeInTheDocument()
    await expectNoAccessibilityViolations(container)
  })

  it('copies what it was given and says Copied, then offers itself again', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const written = clipboardThat(false)
    render(<CopyMarkdownButton loadMarkdown={async () => '# A\n\nBody.\n'} />)
    vi.useFakeTimers({ shouldAdvanceTime: true })

    await user.click(screen.getByRole('button', { name: 'Copy as Markdown' }))
    expect(written).toEqual(['# A\n\nBody.\n'])
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Copied')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(COPIED_PAGE_MS)
    })
    expect(screen.getByRole('button', { name: 'Copy as Markdown' })).toBeInTheDocument()
  })

  it('says in words that it could not copy when the browser refuses, with no violations', async () => {
    const user = userEvent.setup()
    clipboardThat(true)
    const { container } = render(<CopyMarkdownButton loadMarkdown={async () => '# A'} />)
    await user.click(screen.getByRole('button', { name: 'Copy as Markdown' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t copy. Try again.')
    expect(screen.getByRole('button', { name: 'Copy as Markdown' })).toBeInTheDocument()
    await expectNoAccessibilityViolations(container)
  })

  it('says it could not copy when the Markdown cannot be loaded', async () => {
    const user = userEvent.setup()
    clipboardThat(false)
    render(
      <CopyMarkdownButton
        loadMarkdown={async () => {
          throw new Error('offline')
        }}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Copy as Markdown' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Couldn’t copy.')
  })
})
