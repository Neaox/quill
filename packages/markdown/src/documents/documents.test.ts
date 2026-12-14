import { describe, expect, it } from 'vitest'
import type { LeafDirective } from 'mdast-util-directive'

import { findDirective, validateDirectives } from '../directives/registry.ts'
import { parseMarkdown, stringifyMdast } from '../pipeline/processor.ts'
import {
  documentListAttributes,
  documentListFrom,
  documentListSlots,
  documentsDirective,
  DEFAULT_DOCUMENT_LIST,
} from './documents.ts'
import {
  formatListDate,
  renderDocumentList,
  fillDocumentListSlots,
  relativeDays,
  documentListQueries,
} from './render.ts'
import type { DocumentListing } from './render.ts'
import {
  DOCUMENT_LIST_SLOT_KEY,
  documentListSlotKey,
  NO_VIEWER,
  parseDocumentListSlotKey,
  parseDocumentListViewer,
  documentListViewerQuery,
} from './slot-key.ts'

function leaf(source: string): LeafDirective {
  const found = parseMarkdown(source).children.find(
    (node): node is LeafDirective => node.type === 'leafDirective',
  )
  if (found === undefined) throw new Error('no leaf directive')
  return found
}

const SOURCE =
  '::documents[Decisions]{type=decision columns=number,title,area,state,decided sort=-decided limit=12 noun=decision filters}\n'

describe('the document list directive', () => {
  it('is registered and reads its defaults', () => {
    expect(findDirective(leaf('::documents\n'))).toBe(documentsDirective)
    expect(documentsDirective.parse(leaf('::documents\n'))).toEqual(DEFAULT_DOCUMENT_LIST)
  })

  it('reads every option and round-trips it', () => {
    const model = documentsDirective.parse(leaf(SOURCE))
    expect(model).toMatchObject({
      title: 'Decisions',
      type: 'decision',
      columns: ['number', 'title', 'area', 'state', 'decided'],
      sort: { key: 'decided', descending: true },
      limit: 12,
      noun: 'decision',
      filters: true,
    })
    const written = stringifyMdast({
      type: 'root',
      children: [documentsDirective.serialize(model)],
    })
    expect(documentsDirective.parse(leaf(written))).toEqual(model)
  })

  it('writes only the options that differ from the defaults, and keeps the attributes it does not own', () => {
    expect(documentListAttributes(undefined, DEFAULT_DOCUMENT_LIST)).toEqual({})
    expect(documentListAttributes(null, DEFAULT_DOCUMENT_LIST)).toEqual({})
    const written = documentListAttributes(
      { type: 'old', columns: 'old', id: 'decisions', hidden: null },
      {
        ...DEFAULT_DOCUMENT_LIST,
        type: 'decision',
        tag: 'area/docs',
        columns: ['number', 'title'],
        sort: { key: 'number', descending: false },
        limit: 5,
        noun: 'decision',
        filters: true,
      },
    )
    expect(written).toEqual({
      id: 'decisions',
      hidden: '',
      type: 'decision',
      tag: 'area/docs',
      columns: 'number,title',
      sort: 'number',
      limit: '5',
      noun: 'decision',
      filters: '',
    })
  })

  it('reads a block from the parts the editor holds, with or without words', () => {
    expect(documentListFrom({ type: 'decision', filters: '' }, 'Decisions')).toMatchObject({
      title: 'Decisions',
      type: 'decision',
      filters: true,
    })
    expect(documentListFrom(undefined, '')).toEqual(DEFAULT_DOCUMENT_LIST)
  })

  it('writes the title as the directive’s label only when it has one', () => {
    expect(
      documentsDirective.serialize({ ...DEFAULT_DOCUMENT_LIST, title: 'Decisions' }).children,
    ).not.toEqual([])
    expect(documentsDirective.serialize(DEFAULT_DOCUMENT_LIST).children).toEqual([])
  })

  it('warns about what it cannot read', () => {
    const issues = validateDirectives(parseMarkdown('::documents{limit=900}\n'))
    expect(issues.map((found) => found.path)).toContain('documents[0].limit')
  })

  it('lists its slot key once, and the key round-trips and matches the sanitiser grant', () => {
    const tree = parseMarkdown(`${SOURCE}\n${SOURCE}`)
    const keys = documentListSlots(tree)
    expect(keys).toHaveLength(1)
    const [key] = keys
    expect(DOCUMENT_LIST_SLOT_KEY.test(key ?? '')).toBe(true)
    const query = parseDocumentListSlotKey(key ?? '')
    expect(query && documentListSlotKey(query)).toBe(key)
    expect(parseDocumentListSlotKey('documents?columns=Bad Key')).toBeUndefined()
  })
})

describe('the reader’s choices', () => {
  it('reads only what is well formed', () => {
    const viewer = parseDocumentListViewer(
      new URLSearchParams('q=pdf&state=current&area=&decided=30d&sort=-number&after=abc_1'),
    )
    expect(viewer).toMatchObject({
      text: 'pdf',
      state: 'current',
      area: undefined,
      decided: '30d',
      after: 'abc_1',
    })
    expect(parseDocumentListViewer(new URLSearchParams('decided=never&after=a b'))).toEqual(
      NO_VIEWER,
    )
    expect(documentListViewerQuery({ ...NO_VIEWER, state: 'current' })).toBe('?state=current')
  })
})

describe('dates', () => {
  it('says the day and how long ago', () => {
    expect(formatListDate('2026-12-09', '2026-12-13')).toBe('Wed 9 Dec 2026 · 4 days ago')
    expect(formatListDate('2026-11-27', '2026-12-13')).toBe('Fri 27 Nov 2026 · 2 weeks ago')
    expect(formatListDate('nope', '2026-12-13')).toBeUndefined()
    expect(relativeDays(-3)).toBe('in 3 days')
    expect(relativeDays(0)).toBe('today')
  })
})

const listing: DocumentListing = {
  rows: [
    {
      id: 'a',
      title: 'Feeds are polled every 15 minutes',
      href: '/d/a',
      updated: '2026-11-20T10:00:00Z',
      properties: {
        number: ['0168'],
        area: ['channels'],
        state: ['superseded'],
        decided: ['2026-11-20'],
        replacedby: ['0174'],
      },
    },
    {
      id: 'b',
      title: 'Pdf <b>',
      href: '/d/b',
      updated: '2026-12-09T10:00:00Z',
      properties: {
        number: ['0178'],
        area: ['finance'],
        state: ['current'],
        decided: ['2026-12-09'],
      },
    },
  ],
  matched: 163,
  total: 163,
  first: 1,
  next: 'cur1',
  previous: undefined,
  states: [
    { value: 'superseded', count: 31 },
    { value: 'current', count: 118 },
    { value: 'proposed', count: 9 },
    { value: 'archived', count: 5 },
  ],
  areas: [{ value: 'channels', count: 4 }],
  today: '2026-12-13',
}

describe('the drawn list', () => {
  const query = parseDocumentListSlotKey(
    documentListSlotKey(documentsDirective.parse(leaf(SOURCE))),
  )
  if (query === undefined) throw new Error('no query')
  const html = renderDocumentList(listing, query, NO_VIEWER, 'Decisions')

  it('says the totals and the order', () => {
    expect(html).toContain(
      '163 decisions: 118 current, 9 proposed, 31 superseded and 5 archived. Newest decided first.',
    )
  })
  it('is a table with a caption and scoped headers, sortable by link', () => {
    expect(html).toContain('<caption class="sr-only">Decisions</caption>')
    expect(html).toContain('scope="col"')
    expect(html).toContain('scope="row"')
    expect(html).toContain('aria-sort="descending"')
    expect(html).toContain('href="?sort=number"')
  })
  it('names the state in words and the replacement under the title', () => {
    expect(html).toContain('Superseded')
    expect(html).toContain('Replaced by')
    expect(html).toContain('Wed 9 Dec 2026 · 4 days ago')
  })
  it('escapes titles', () => {
    expect(html).toContain('Pdf &#x3C;b>')
    expect(html).not.toContain('<b>')
  })
  it('has tabs with counts, the pager and a filter form that works without script', () => {
    expect(html).toContain('<form method="get"')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('Showing 1 to 2 of 163')
    expect(html).toContain('href="?after=cur1"')
    expect(html).toContain('aria-disabled="true">Previous')
  })
  it('narrows the summary and offers to clear when filtered', () => {
    const filtered = renderDocumentList(
      { ...listing, matched: 9 },
      query,
      { ...NO_VIEWER, state: 'proposed' },
      'Decisions',
    )
    expect(filtered).toContain('9 of 163 decisions match.')
    expect(filtered).toContain('Clear filters')
  })
  it('fills a slot in a body and leaves other bodies alone', () => {
    const body =
      '<section class="live-block document-list" data-live-block="documents" data-live-key="documents?columns=title&#x26;sort=-updated&#x26;limit=12"><p class="document-list-fallback">x</p></section>'
    const filled = fillDocumentListSlots(body, NO_VIEWER, () => listing)
    expect(filled).toContain('<table>')
    expect(filled).not.toContain('document-list-fallback')
    expect(documentListQueries(body)).toHaveLength(1)
    expect(fillDocumentListSlots('<p>x</p>', NO_VIEWER, () => listing)).toBe('<p>x</p>')
  })
})
