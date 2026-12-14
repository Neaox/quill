import { describe, expect, it } from 'vitest'

import { readerMarkdown } from './reader-markdown.ts'

describe('readerMarkdown', () => {
  it('drops the front matter and keeps the body', () => {
    const out = readerMarkdown({
      title: 'Feeds',
      markdown: '---\nid: abc\n---\n\n# Feeds\n\nBody.\n',
    })
    expect(out).toBe('# Feeds\n\nBody.\n')
  })

  it('puts the title first as an H1 when the body does not open with one', () => {
    const out = readerMarkdown({ title: 'Feeds', markdown: '## Context\n\nText.\n' })
    expect(out).toBe('# Feeds\n\n## Context\n\nText.\n')
  })

  it('does not repeat a title the body already opens with', () => {
    const out = readerMarkdown({ title: 'Feeds', markdown: '# Feeds\n\nText.\n' })
    expect(out.match(/^# /gmu)).toHaveLength(1)
  })

  it('moves the title ahead of an authored eyebrow paragraph', () => {
    const out = readerMarkdown({ title: 'Feeds', markdown: 'Decisions\n\n# Feeds\n\nText.\n' })
    expect(out.startsWith('# Feeds\n')).toBe(true)
    expect(out).toContain('Decisions')
  })

  it('never includes presenter notes, including nested ones', () => {
    const out = readerMarkdown({
      title: 'T',
      markdown:
        '# T\n\nShown.\n\n:::notes\nSay this aloud.\n:::\n\n:::details\n:::notes\nNested.\n:::\n:::\n',
    })
    expect(out).toContain('Shown.')
    expect(out).not.toContain('Say this aloud')
    expect(out).not.toContain('Nested')
  })

  it('never includes template-only directives', () => {
    const out = readerMarkdown({
      title: 'T',
      markdown: '# T\n\n:::guidance\nAuthor hint.\n:::\n\nKept.\n',
    })
    expect(out).not.toContain('Author hint')
    expect(out).toContain('Kept.')
  })

  it('leaves a child pages directive as its directive text', () => {
    const out = readerMarkdown({ title: 'T', markdown: '# T\n\n::child-pages\n' })
    expect(out).toContain('::child-pages')
  })

  it('ends with exactly one newline', () => {
    expect(readerMarkdown({ title: 'T', markdown: '# T\n\nx\n\n\n' }).endsWith('x\n')).toBe(true)
  })
})
