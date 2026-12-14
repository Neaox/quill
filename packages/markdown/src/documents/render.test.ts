import { describe, expect, it } from 'vitest'

import type { DocumentListBlock } from './documents.ts'
import {
  capitalise,
  describeSort,
  documentListFill,
  documentListQueries,
  documentListSlotElement,
  fillDocumentListSlots,
  formatListDate,
  pluralise,
  relativeDays,
  renderDocumentList,
} from './render.ts'
import type { DocumentListing } from './render.ts'
import { DEFAULT_DOCUMENT_LIST_QUERY, documentListSlotKey, NO_VIEWER } from './slot-key.ts'
import type { DocumentListQuery, DocumentListViewer } from './slot-key.ts'

const EMPTY: DocumentListing = {
  rows: [],
  matched: 0,
  total: 0,
  first: 0,
  next: undefined,
  previous: undefined,
  states: [],
  areas: [],
  today: '2026-12-13',
}

const row = (
  title: string,
  properties: Record<string, readonly string[]> = {},
  updated = '2026-12-09T10:00:00Z',
) => ({ id: title, title, href: `/d/${title}`, properties, updated })

const query = (overrides: Partial<DocumentListQuery> = {}): DocumentListQuery => ({
  ...DEFAULT_DOCUMENT_LIST_QUERY,
  ...overrides,
})

const viewer = (overrides: Partial<DocumentListViewer> = {}): DocumentListViewer => ({
  ...NO_VIEWER,
  ...overrides,
})

const html = (
  listing: DocumentListing,
  asked = query(),
  chosen = NO_VIEWER,
  title?: string,
): string => renderDocumentList(listing, asked, chosen, title)

describe('the words of a list', () => {
  it('capitalises a key as a heading', () => {
    expect(capitalise('replaced-by')).toBe('Replaced by')
    expect(capitalise('big_area')).toBe('Big area')
  })

  it('pluralises a noun, including one ending in a consonant and y', () => {
    expect(pluralise('decision', 1)).toBe('decision')
    expect(pluralise('decision', 2)).toBe('decisions')
    expect(pluralise('policy', 0)).toBe('policies')
    expect(pluralise('survey', 3)).toBe('surveys')
  })

  it('says how far a day is, in the unit that fits', () => {
    expect(relativeDays(1)).toBe('yesterday')
    expect(relativeDays(-1)).toBe('tomorrow')
    expect(relativeDays(9)).toBe('9 days ago')
    expect(relativeDays(-9)).toBe('in 9 days')
    expect(relativeDays(14)).toBe('2 weeks ago')
    expect(relativeDays(60)).toBe('1 month ago')
    expect(relativeDays(-120)).toBe('in 3 months')
    expect(relativeDays(800)).toBe('2 years ago')
    expect(relativeDays(366)).toBe('1 year ago')
  })

  it('writes no date for a day or a today that is not one', () => {
    expect(formatListDate('2026-12-09', 'today')).toBeUndefined()
    expect(formatListDate('2026-12-09T10:00:00Z', '2026-12-13')).toBe('Wed 9 Dec 2026 · 4 days ago')
  })

  it('says what each order means', () => {
    expect(describeSort({ key: 'decided', descending: false })).toBe('Oldest decided first.')
    expect(describeSort({ key: 'updated', descending: true })).toBe('Most recently updated first.')
    expect(describeSort({ key: 'updated', descending: false })).toBe(
      'Least recently updated first.',
    )
    expect(describeSort({ key: 'title', descending: true })).toBe('Sorted by title, Z to A.')
    expect(describeSort({ key: 'title', descending: false })).toBe('Sorted by title, A to Z.')
    expect(describeSort({ key: 'number', descending: true })).toBe('Highest number first.')
    expect(describeSort({ key: 'number', descending: false })).toBe('Lowest number first.')
    expect(describeSort({ key: 'severity', descending: true })).toBe(
      'Sorted by severity, highest first.',
    )
    expect(describeSort({ key: 'replaced-by', descending: false })).toBe(
      'Sorted by replaced by, lowest first.',
    )
  })
})

describe('the summary above a list', () => {
  it('counts what there is, with the states that hold something', () => {
    const drawn = html({
      ...EMPTY,
      total: 7,
      states: [
        { value: 'current', count: 7 },
        { value: 'archived', count: 0 },
      ],
    })
    expect(drawn).toContain('7 documents: 7 current. Most recently updated first.')
  })

  it('names a single state and puts an unknown state after the known ones, alphabetically', () => {
    const drawn = html({
      ...EMPTY,
      total: 6,
      states: [
        { value: 'zebra', count: 1 },
        { value: 'alpha', count: 2 },
        { value: 'current', count: 3 },
      ],
    })
    expect(drawn).toContain('6 documents: 3 current, 2 alpha and 1 zebra.')
  })

  it('says only the total when no state is counted', () => {
    expect(html({ ...EMPTY, total: 1 })).toContain('1 document. Most recently updated first.')
  })

  it('says how many match once the reader has narrowed it', () => {
    const drawn = html(
      { ...EMPTY, matched: 0, total: 5 },
      query({ noun: 'policy' }),
      viewer({ text: 'x' }),
    )
    expect(drawn).toContain('0 of 5 policies match.')
  })
})

describe('the slot a list is drawn into', () => {
  const block: DocumentListBlock = {
    title: 'Decisions',
    type: undefined,
    tag: undefined,
    columns: ['title'],
    sort: { key: 'title', descending: false },
    limit: 5,
    noun: undefined,
    filters: false,
  }

  it('is named by its title when it has one', () => {
    const slot = documentListSlotElement(block, 2)
    expect(slot.properties['ariaLabelledBy']).toEqual(['documents.2'])
    expect(slot.properties['aria-label']).toBeUndefined()
    expect(slot.children).toHaveLength(2)
  })

  it('is labelled "Documents" when it has none', () => {
    const slot = documentListSlotElement({ ...block, title: undefined }, 1)
    expect(slot.properties['aria-label']).toBe('Documents')
    expect(slot.children).toHaveLength(1)
  })
})

describe('the table', () => {
  const columns = ['title', 'number', 'updated', 'decided', 'state', 'area', 'severity']

  it('draws each kind of cell', () => {
    const drawn = html(
      {
        ...EMPTY,
        rows: [
          row('First', {
            number: ['0001'],
            decided: ['2026-12-09'],
            state: ['mystery'],
            area: ['docs', 'finance'],
            severity: ['high', 'low'],
            replacedby: ['0002'],
          }),
        ],
        matched: 1,
        total: 1,
        first: 1,
      },
      query({ columns, filters: false }),
    )
    expect(drawn).toContain('<td class="document-list-number">0001</td>')
    expect(drawn).toContain('<time datetime="2026-12-09">Wed 9 Dec 2026 · 4 days ago</time>')
    expect(drawn).toContain('<span class="document-list-chip">Mystery</span>')
    expect(drawn).toContain('<span class="document-list-chip">Docs</span>')
    expect(drawn).toContain('<td>high, low</td>')
    expect(drawn).not.toContain('Replaced by')
    expect(drawn).not.toContain('document-list-pager')
  })

  it('leaves a missing value empty and a value that is no date as written', () => {
    const drawn = html(
      {
        ...EMPTY,
        rows: [row('Bare', { decided: ['soon'] }, 'unknown'), row('Blank')],
        matched: 2,
        total: 2,
        first: 1,
      },
      query({ columns: ['title', 'number', 'decided', 'updated', 'state', 'severity'] }),
    )
    expect(drawn).toContain('<td class="document-list-date">soon</td>')
    expect(drawn).toContain('<td class="document-list-date">unknown</td>')
    expect(drawn).toContain('<td class="document-list-number"></td>')
    expect(drawn).toContain('<td></td>')
  })

  it('writes a date-looking value in a plain column as a date', () => {
    const drawn = html(
      {
        ...EMPTY,
        rows: [row('Dated', { reviewed: ['2026-11-20'] })],
        matched: 1,
        total: 1,
        first: 1,
      },
      query({ columns: ['title', 'reviewed'] }),
    )
    expect(drawn).toContain('Fri 20 Nov 2026 · 3 weeks ago')
  })

  it('names the replacement only under a superseded title that has one', () => {
    const drawn = html(
      {
        ...EMPTY,
        rows: [
          row('Old', { state: ['superseded'], replacedby: ['0042'] }),
          row('Old without', { state: ['superseded'] }),
          row('Current', { state: ['current'], replacedby: ['0007'] }),
        ],
        matched: 3,
        total: 3,
        first: 1,
      },
      query({ columns: ['title', 'state'] }),
    )
    expect(drawn.match(/Replaced by/g)).toHaveLength(1)
    expect(drawn).toContain('href="?q=0042"')
  })

  it('names the column after the noun, and a state in its own tone', () => {
    const drawn = html(
      { ...EMPTY, rows: [row('A', { state: ['proposed'] })], matched: 1, total: 1, first: 1 },
      query({ columns: ['title', 'state'], noun: 'decision' }),
    )
    expect(drawn).toContain('>Decision</th>')
    expect(drawn).toContain('data-tone="accent"')
  })
})

describe('the headers a reader can sort by', () => {
  const listing = { ...EMPTY, rows: [row('A')], matched: 1, total: 1, first: 1 }
  const asked = query({ columns: ['title', 'decided', 'updated', 'severity'], filters: true })

  it('offers each sortable column as a link that orders by it, newest first for a date', () => {
    const drawn = html(listing, asked, NO_VIEWER)
    expect(drawn).toContain('href="?sort=title"')
    expect(drawn).toContain('href="?sort=-decided"')
    expect(drawn).not.toContain('href="?sort=severity"')
    expect(drawn).toContain('<th scope="col">Severity</th>')
  })

  it('reverses the column the list is ordered by, and says which way it runs', () => {
    const descending = html(listing, asked, viewer({ sort: { key: 'decided', descending: true } }))
    expect(descending).toContain('aria-sort="descending"')
    expect(descending).toContain('href="?sort=decided"')
    expect(descending).toContain(', lowest first')
    const ascending = html(listing, asked, viewer({ sort: { key: 'title', descending: false } }))
    expect(ascending).toContain('aria-sort="ascending"')
    expect(ascending).toContain('href="?sort=-title"')
    expect(ascending).toContain(', highest first')
  })
})

describe('the filter bar', () => {
  const rows = [row('A')]
  const listing: DocumentListing = {
    ...EMPTY,
    rows,
    matched: 1,
    total: 1,
    first: 1,
    states: [{ value: 'current', count: 1 }],
    areas: [{ value: 'docs', count: 1 }],
  }
  const wide = query({ columns: ['title', 'state', 'area', 'decided'], filters: true })

  it('offers tabs, an area, a period and the search box when the columns are there', () => {
    const drawn = html(listing, wide)
    expect(drawn).toContain('class="document-list-tabs"')
    expect(drawn).toContain('name="area"')
    expect(drawn).toContain('name="decided"')
    expect(drawn).toContain('name="q"')
    expect(drawn).not.toContain('Clear filters')
  })

  it('offers only the search box when the columns have nothing to filter by', () => {
    const drawn = html(listing, query({ columns: ['title'], filters: true }))
    expect(drawn).toContain('name="q"')
    expect(drawn).not.toContain('document-list-tabs')
    expect(drawn).not.toContain('name="area"')
    expect(drawn).not.toContain('name="decided"')
  })

  it('keeps what the reader chose, marks the current tab and offers to clear', () => {
    const drawn = html(
      listing,
      wide,
      viewer({
        text: 'pdf',
        state: 'current',
        area: 'docs',
        decided: '7d',
        sort: { key: 'title', descending: true },
      }),
    )
    expect(drawn).toContain('value="pdf"')
    expect(drawn).toContain('<input type="hidden" name="state" value="current">')
    expect(drawn).toContain('<input type="hidden" name="sort" value="-title">')
    expect(drawn).toContain('<option value="docs" selected>Docs</option>')
    expect(drawn).toContain('<option value="7d" selected>Last 7 days</option>')
    expect(drawn).toContain('aria-current="true"')
    expect(drawn).toContain('class="document-list-clear"')
    expect(drawn).toContain('href="?sort=-title"')
  })
})

describe('the pager and the empty list', () => {
  it('says which rows are shown and how many come next', () => {
    const drawn = html(
      {
        ...EMPTY,
        rows: [row('A'), row('B')],
        matched: 30,
        total: 30,
        first: 11,
        next: 'n',
        previous: 'p',
      },
      query({ limit: 12, filters: true }),
      viewer({ text: 'a', sort: { key: 'title', descending: false } }),
    )
    expect(drawn).toContain('Showing 11 to 12 of 30')
    expect(drawn).toContain('Next 12')
    expect(drawn).toContain('href="?q=a&#x26;sort=title&#x26;after=n"')
    expect(drawn).toContain('href="?q=a&#x26;sort=title&#x26;before=p"')
  })

  it('counts only what is left when the last page is short', () => {
    const drawn = html(
      { ...EMPTY, rows: [row('A')], matched: 3, total: 3, first: 1, next: 'n' },
      query({ limit: 12, filters: true }),
    )
    expect(drawn).toContain('Next 2')
    expect(drawn).toContain('aria-disabled="true">Previous')
  })

  it('has no link where there is no page to go to', () => {
    const drawn = html(
      { ...EMPTY, rows: [row('A')], matched: 1, total: 1, first: 1 },
      query({ filters: true }),
    )
    expect(drawn).toContain('aria-disabled="true">Next')
  })

  it('says there are none, and when the filters are why', () => {
    expect(html(EMPTY, query({ noun: 'decision' }))).toContain('No decisions yet.')
    expect(
      html(EMPTY, query({ noun: 'decision', filters: true }), viewer({ state: 'x' })),
    ).toContain('No decisions match these filters.')
    expect(html(EMPTY)).toContain('No documents yet.')
  })

  it('captions the table with its title, or the plural noun', () => {
    const listing = { ...EMPTY, rows: [row('A')], matched: 1, total: 1, first: 1 }
    expect(html(listing, query(), NO_VIEWER, 'Decisions')).toContain(
      '<caption class="sr-only">Decisions</caption>',
    )
    expect(html(listing, query({ noun: 'decision' }))).toContain(
      '<caption class="sr-only">Decisions</caption>',
    )
  })

  it('draws the same parts as the fill it is made from', () => {
    expect(documentListFill(EMPTY, query(), NO_VIEWER, undefined)).toHaveLength(2)
  })
})

const slot = (dataKey: string, title?: string) =>
  `<section class="live-block document-list" data-live-block="documents" data-live-key="${dataKey}">${
    title === undefined ? '' : `<p class="document-list-title" id="documents.1">${title}</p>`
  }<p class="document-list-fallback">x</p></section>`

describe('slots in a body', () => {
  const key = documentListSlotKey(query({ columns: ['title'], filters: true }))
  const plainKey = documentListSlotKey(query({ columns: ['title'] }))
  const one: DocumentListing = { ...EMPTY, rows: [row('A')], matched: 1, total: 1, first: 1 }

  it('lists each distinct slot once, and none in a body without one', () => {
    const body = slot(key) + slot(key) + slot(plainKey)
    expect(documentListQueries(body)).toHaveLength(2)
    expect(documentListQueries('<p>none</p>')).toEqual([])
  })

  it('skips a slot that has no key, or that is not a section of the right block', () => {
    const keyless =
      '<section class="live-block document-list" data-live-block="documents"><p>x</p></section>'
    const foreign = `<div data-live-block="documents" data-live-key="${key}"></div>`
    expect(documentListQueries(keyless + foreign)).toEqual([])
  })

  it('leaves a slot whose key names no query as its fallback', () => {
    const body = slot('documents?columns=nope')
    expect(fillDocumentListSlots(body, NO_VIEWER, () => one)).toContain('document-list-fallback')
  })

  it('keeps the title and captions the table with it', () => {
    const filled = fillDocumentListSlots(slot(key, 'Decisions'), NO_VIEWER, () => one)
    expect(filled).toContain('<p class="document-list-title" id="documents.1">Decisions</p>')
    expect(filled).toContain('<caption class="sr-only">Decisions</caption>')
  })

  it('draws a slot with a title that holds no text, and one with no title', () => {
    const odd = slot(key).replace(
      '<p class="document-list-fallback">',
      '<p class="document-list-title"><b>x</b></p><p class="document-list-fallback">',
    )
    expect(fillDocumentListSlots(odd, NO_VIEWER, () => one)).toContain('<table>')
    expect(fillDocumentListSlots(slot(key), NO_VIEWER, () => one)).toContain('<table>')
  })

  it('gives a list without filters none of the reader’s choices', () => {
    const chosen = viewer({
      text: 'zzz',
      state: 'current',
      sort: { key: 'title', descending: true },
    })
    const filled = fillDocumentListSlots(slot(plainKey), chosen, () => one)
    expect(filled).not.toContain('Clear filters')
    expect(filled).not.toContain('document-list-filters')
    const withFilters = fillDocumentListSlots(slot(key), chosen, () => one)
    expect(withFilters).toContain('Clear filters')
  })
})
