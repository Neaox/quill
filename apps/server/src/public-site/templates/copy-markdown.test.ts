import { describe, expect, it } from 'vitest'

import { renderCopyMarkdown } from './copy-markdown.ts'

describe('renderCopyMarkdown', () => {
  it('is a link to the Markdown twin that the reader script upgrades', () => {
    const { value } = renderCopyMarkdown({ href: '/s/docs/a.md' })
    expect(value).toContain('href="/s/docs/a.md"')
    expect(value).toContain('data-copy-markdown')
    expect(value).toContain('Copy as Markdown')
    expect(value).toContain('aria-hidden="true"')
  })

  it('escapes the address', () => {
    expect(renderCopyMarkdown({ href: '/s/"><x>.md' }).value).not.toContain('"><x>')
  })
})
