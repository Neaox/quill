// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClipboardWriter } from '../code-blocks/copy.ts'
import {
  COPIED_PAGE_MS,
  COPY_MARKDOWN_LABEL,
  copyMarkdownContent,
  enhanceCopyMarkdown,
} from './copy-markdown.ts'

const LINK = `<div class="page-actions"><a class="copy-markdown" href="/s/docs/a.md" data-copy-markdown>${copyMarkdownContent(COPY_MARKDOWN_LABEL)}</a></div>`

function clipboard(refuse = false): ClipboardWriter & { readonly written: string[] } {
  const written: string[] = []
  return {
    written,
    writeText: async (text) => {
      if (refuse) throw new Error('denied')
      written.push(text)
    },
  }
}

const settled = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
  await vi.advanceTimersByTimeAsync(20)
}

describe('enhanceCopyMarkdown', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = LINK
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
      run()
      return 0
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('leaves a real link to the Markdown until it runs', () => {
    const link = document.querySelector('a[data-copy-markdown]')
    expect(link?.getAttribute('href')).toBe('/s/docs/a.md')
  })

  it('turns the link into a button that copies the Markdown and says Copied', async () => {
    const board = clipboard()
    const fetchText = vi.fn<(href: string) => Promise<string>>(async () => '# A\n')
    enhanceCopyMarkdown(document, { clipboard: board, fetchText })
    expect(document.querySelector('a[data-copy-markdown]')).toBeNull()
    const button = document.querySelector<HTMLButtonElement>('button.copy-markdown')
    button?.click()
    await settled()
    expect(fetchText).toHaveBeenCalledWith('/s/docs/a.md')
    expect(board.written).toEqual(['# A\n'])
    expect(button?.textContent).toBe('Copied')
    expect(document.querySelector('[role="status"]')?.textContent).toBe('Copied')

    await vi.advanceTimersByTimeAsync(COPIED_PAGE_MS)
    expect(button?.textContent).toBe(COPY_MARKDOWN_LABEL)
  })

  it('says so on the page, with a link to the Markdown, when the clipboard refuses', async () => {
    enhanceCopyMarkdown(document, { clipboard: clipboard(true), fetchText: async () => '# A' })
    document.querySelector<HTMLButtonElement>('button.copy-markdown')?.click()
    await settled()
    const note = document.querySelector('.copy-markdown-note')
    expect(note?.textContent).toContain('Couldn’t copy.')
    expect(note?.querySelector('a')?.getAttribute('href')).toBe('/s/docs/a.md')
    expect(document.querySelector('button.copy-markdown')?.textContent).toBe(COPY_MARKDOWN_LABEL)
  })

  it('treats a failed request like a refused clipboard', async () => {
    const board = clipboard()
    enhanceCopyMarkdown(document, {
      clipboard: board,
      fetchText: async () => {
        throw new Error('offline')
      },
    })
    document.querySelector<HTMLButtonElement>('button.copy-markdown')?.click()
    await settled()
    expect(board.written).toEqual([])
    expect(document.querySelector('.copy-markdown-note')).not.toBeNull()
  })

  it('puts the link back when disposed', () => {
    const dispose = enhanceCopyMarkdown(document, { clipboard: clipboard() })
    dispose()
    expect(document.querySelector('a[data-copy-markdown]')).not.toBeNull()
    expect(document.querySelector('button.copy-markdown')).toBeNull()
  })
})
