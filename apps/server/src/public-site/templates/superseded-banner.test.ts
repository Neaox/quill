import { describe, expect, it } from 'vitest'

import { renderSupersededBanner } from './superseded-banner.ts'

const REPLACEMENT = { href: '/s/docs/guide/setup', title: 'Setting up' }

/** The banner's words with the markup taken out and the spaces made single. */
function words(html: string): string {
  return html
    .replace(/<[^>]+>/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

describe('the superseded banner', () => {
  it('is a note named for what it says, never an alert', () => {
    const html = renderSupersededBanner({
      supersededOn: '2026-12-02',
      replacement: REPLACEMENT,
    }).value
    expect(html).toMatch(
      /<div\s+role="note"\s+class="superseded-banner"\s+data-lifecycle="deprecated"\s+aria-label="No longer applies"/u,
    )
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('role="status"')
  })

  it('says when the page was superseded, by what, and links to it', () => {
    const html = renderSupersededBanner({
      supersededOn: '2026-12-02',
      replacement: REPLACEMENT,
    }).value
    expect(words(html)).toBe(
      'This page no longer applies. It was superseded on Wed 2 Dec 2026 by “Setting up”. Open Setting up',
    )
    expect(html).toContain('<time datetime="2026-12-02">Wed 2 Dec 2026</time>')
    expect(html).toMatch(/<a class="superseded-banner-action" href="\/s\/docs\/guide\/setup"/u)
  })

  it('leaves out the day when the page does not give one', () => {
    const html = renderSupersededBanner({ supersededOn: undefined, replacement: REPLACEMENT }).value
    expect(words(html)).toContain('It was superseded by “Setting up”.')
    expect(html).not.toContain('<time')
  })

  it('says it is kept for reference when there is no replacement this reader may follow', () => {
    const html = renderSupersededBanner({ supersededOn: undefined, replacement: undefined }).value
    expect(words(html)).toBe('This page no longer applies. It is kept for reference.')
    expect(html).not.toContain('<a ')
  })

  it('still gives the day when there is no replacement', () => {
    const html = renderSupersededBanner({
      supersededOn: '2026-12-02',
      replacement: undefined,
    }).value
    expect(words(html)).toBe(
      'This page no longer applies. It was superseded on Wed 2 Dec 2026. It is kept for reference.',
    )
  })

  it('escapes the replacement’s title, because it is an author’s', () => {
    const html = renderSupersededBanner({
      supersededOn: undefined,
      replacement: { href: '/s/x', title: '<img src=x onerror=alert(1)>' },
    }).value
    expect(html).not.toContain('<img')
  })
})
