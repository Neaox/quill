import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import type { SearchHit } from '../../lib/api/index.ts'
import { searchHitFixture } from '../../lib/api/search-fixtures.ts'
import { SearchHitDetail, contributorsPhrase } from './search-hit.tsx'

const NOW = new Date('2026-10-17T12:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
})

const UPDATED = '2026-10-17T10:00:00.000Z'

describe('contributorsPhrase', () => {
  it('says nothing when nobody is to be credited', () => {
    expect(contributorsPhrase([], 0)).toBeUndefined()
  })

  it('lists the names it was given', () => {
    expect(contributorsPhrase([{ name: 'Ada Lovelace' }, { name: 'Sam Taylor' }], 2)).toBe(
      'by Ada Lovelace, Sam Taylor',
    )
  })

  it('counts the people it left out', () => {
    expect(contributorsPhrase([{ name: 'Ada Lovelace' }, { name: 'Sam Taylor' }], 4)).toBe(
      'by Ada Lovelace, Sam Taylor +2',
    )
  })
})

const deprecated = (overrides: Partial<NonNullable<SearchHit['deprecated']>> = {}) =>
  searchHitFixture('Takeovers are entered on the form', {
    deprecated: { supersededOn: null, replacement: null, ...overrides },
  })

describe('SearchHitDetail', () => {
  it('shows the matched words, where the document lives, and when it last changed', () => {
    render(<SearchHitDetail hit={searchHitFixture('Regional failover', { updatedAt: UPDATED })} />)

    expect(screen.getByText('failover').tagName).toBe('MARK')
    expect(screen.getByText('Engineering')).toBeInTheDocument()
    const time = screen.getByText('2 hours ago')
    expect(time.tagName).toBe('TIME')
    expect(time).toHaveAttribute('datetime', UPDATED)
    expect(screen.getByText(/^Updated/)).toBeInTheDocument()
  })

  it('says which other name a document was found by, so a title that does not match makes sense', async () => {
    const { container } = render(
      <SearchHitDetail
        hit={searchHitFixture('Peers and adapters', { alsoCalled: 'Channel manager' })}
      />,
    )

    expect(screen.getByText(/Also called/)).toHaveTextContent('Also called Channel manager')
    await expectNoAccessibilityViolations(container)
  })

  it('says nothing about other names when the title explains the match', () => {
    render(<SearchHitDetail hit={searchHitFixture('Regional failover')} />)

    expect(screen.queryByText(/Also called/)).not.toBeInTheDocument()
  })

  it('shows no status for a published document, which is the ordinary case', () => {
    render(<SearchHitDetail hit={searchHitFixture('Regional failover')} />)

    expect(screen.queryByText('published')).not.toBeInTheDocument()
  })

  it('names any other status in words', () => {
    render(<SearchHitDetail hit={searchHitFixture('Regional failover', { status: 'draft' })} />)

    expect(screen.getByText('draft')).toBeInTheDocument()
  })

  describe('a page that no longer applies', () => {
    it('carries a chip and one line saying so, with the day and what replaced it', () => {
      render(
        <SearchHitDetail
          hit={deprecated({
            supersededOn: '2026-12-02',
            replacement: { title: 'Takeovers come in through the move', href: '/w/e/d/x' },
          })}
        />,
      )

      expect(screen.getByText('Deprecated')).toBeInTheDocument()
      const line = screen.getByText(/^No longer applies/)
      expect(line).toHaveTextContent(
        'No longer applies. Superseded on Wed 2 Dec 2026 by “Takeovers come in through the move”.',
      )
      expect(within(line).getByText('Wed 2 Dec 2026').tagName).toBe('TIME')
      expect(within(line).getByText('Wed 2 Dec 2026')).toHaveAttribute('datetime', '2026-12-02')
    })

    it('leaves out the day when the page gives none, and the replacement when there is none to name', () => {
      const { rerender } = render(
        <SearchHitDetail
          hit={deprecated({ replacement: { title: 'The move', href: '/w/e/d/x' } })}
        />,
      )
      expect(screen.getByText(/^No longer applies/)).toHaveTextContent(
        'No longer applies. Superseded by “The move”.',
      )

      rerender(<SearchHitDetail hit={deprecated({ supersededOn: '2026-12-02' })} />)
      expect(screen.getByText(/^No longer applies/)).toHaveTextContent(
        'No longer applies. Superseded on Wed 2 Dec 2026.',
      )

      rerender(<SearchHitDetail hit={deprecated()} />)
      expect(screen.getByText(/^No longer applies/)).toHaveTextContent('No longer applies.')
    })

    it('names the replacement as text unless it is asked to link it', () => {
      render(
        <SearchHitDetail
          hit={deprecated({ replacement: { title: 'The move', href: '/w/e/d/x' } })}
        />,
      )
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
    })

    it('is not said of a page that applies', () => {
      render(<SearchHitDetail hit={searchHitFixture('Regional failover')} />)
      expect(screen.queryByText('Deprecated')).not.toBeInTheDocument()
      expect(screen.queryByText(/No longer applies/)).not.toBeInTheDocument()
    })

    it.each(['compact', 'comfortable'] as const)(
      'has no accessibility violations (%s)',
      async (density) => {
        const { container } = render(
          <SearchHitDetail
            density={density}
            hit={deprecated({
              supersededOn: '2026-12-02',
              replacement: { title: 'The move', href: '/w/e/d/x' },
            })}
          />,
        )
        await expectNoAccessibilityViolations(container)
      },
    )
  })

  it('credits the people who wrote it, and how many more there were', () => {
    render(
      <SearchHitDetail
        hit={searchHitFixture('Regional failover', {
          contributors: [{ name: 'Ada Lovelace' }, { name: 'Sam Taylor' }],
          contributorCount: 4,
        })}
      />,
    )

    expect(screen.getByText('by Ada Lovelace, Sam Taylor +2')).toBeInTheDocument()
  })

  it('leaves out the credit altogether when there is nobody to credit', () => {
    render(<SearchHitDetail hit={searchHitFixture('Regional failover')} />)

    expect(screen.queryByText(/^by /)).not.toBeInTheDocument()
  })

  it('shows up to three tags in the comfortable density, under a name for screen readers', () => {
    render(
      <SearchHitDetail
        hit={searchHitFixture('Regional failover', {
          tags: ['incident', 'postmortem', 'dr', 'ignored'],
        })}
      />,
    )

    expect(screen.getByText('Tags:')).toBeInTheDocument()
    for (const tag of ['incident', 'postmortem', 'dr']) {
      expect(screen.getByText(tag)).toBeInTheDocument()
    }
    expect(screen.queryByText('ignored')).not.toBeInTheDocument()
  })

  it('shows no tags row for a document with none', () => {
    render(<SearchHitDetail hit={searchHitFixture('Regional failover')} />)

    expect(screen.queryByText('Tags:')).not.toBeInTheDocument()
  })

  it('keeps the compact density to one line: no tags', () => {
    render(
      <SearchHitDetail
        density="compact"
        hit={searchHitFixture('Regional failover', { tags: ['incident'], status: 'draft' })}
      />,
    )

    expect(screen.queryByText('incident')).not.toBeInTheDocument()
    expect(screen.getByText('draft')).toBeInTheDocument()
    expect(screen.getByText(/^Updated/)).toBeInTheDocument()
  })

  it.each(['compact', 'comfortable'] as const)(
    'has no accessibility violations (%s)',
    async (density) => {
      const { container } = render(
        <SearchHitDetail
          density={density}
          hit={searchHitFixture('Regional failover', {
            status: 'draft',
            tags: ['incident'],
            contributors: [{ name: 'Ada Lovelace' }],
            contributorCount: 3,
          })}
        />,
      )

      await expectNoAccessibilityViolations(container)
    },
  )
})
