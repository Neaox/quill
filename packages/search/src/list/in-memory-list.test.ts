import { collectionId, documentId, revisionId, workspaceId } from '@quill/domain'
import { describe, expect, it } from 'vitest'

import type { IndexableDocument } from '../document/indexable-document.ts'
import type { DocumentListRequest } from '../service/search-index.ts'
import { createInMemorySearchIndex } from '../test-support/in-memory-search-index.ts'
import { encodeListCursor, listSortKey } from './list-order.ts'

const WORKSPACE = workspaceId('11111111-1111-4111-8111-111111111111')
const FILTER = { workspaceIds: [WORKSPACE], principalKeys: ['user:u1'] }

function decision(
  n: number,
  state: string,
  extra: Partial<IndexableDocument> = {},
): IndexableDocument {
  return {
    version: 5,
    documentId: documentId(`44444444-4444-4444-8444-${n.toString(16).padStart(12, '0')}`),
    revision: revisionId('a'.repeat(40)),
    workspaceId: WORKSPACE,
    collectionId: collectionId('33333333-3333-4333-8333-333333333333'),
    path: `${n}.md`,
    title: `Decision ${String(n)}`,
    headings: [],
    body: '',
    tags: [],
    owners: [],
    status: 'published',
    updatedAt: new Date(Date.UTC(2026, 0, n)),
    contributors: [],
    aliases: [],
    properties: {
      type: ['decision'],
      number: [String(n).padStart(4, '0')],
      state: [state],
      area: [n % 2 === 0 ? 'docs' : 'channels'],
      decided: [`2026-12-${String(n).padStart(2, '0')}`],
    },
    ...extra,
  }
}

const request = (overrides: Partial<DocumentListRequest> = {}): DocumentListRequest => ({
  workspaceId: WORKSPACE,
  type: 'decision',
  textProperties: ['number'],
  where: {},
  sort: { key: 'decided', descending: true },
  columns: ['number', 'state'],
  facets: ['state', 'area'],
  limit: 4,
  ...overrides,
})

const titlesOf = (rows: readonly { title: string }[]) => rows.map((row) => row.title)

const after = (cursor: string | undefined): Partial<DocumentListRequest> =>
  cursor === undefined ? {} : { after: cursor }
const before = (cursor: string | undefined): Partial<DocumentListRequest> =>
  cursor === undefined ? {} : { before: cursor }

async function seeded() {
  const index = createInMemorySearchIndex()
  for (let n = 1; n <= 10; n += 1) {
    await index.index(decision(n, n <= 6 ? 'current' : n <= 8 ? 'proposed' : 'superseded'))
  }
  await index.index(decision(11, 'current', { properties: { type: ['guide'] } }))
  return index
}

describe('listing documents', () => {
  it('lists the type, newest first, with the columns asked for', async () => {
    const page = await (await seeded()).list(request(), FILTER)
    expect(page.rows.map((row) => row.properties['number']?.[0])).toEqual([
      '0010',
      '0009',
      '0008',
      '0007',
    ])
    expect(page.rows[0]?.properties).toEqual({ number: ['0010'], state: ['superseded'] })
    expect(page).toMatchObject({ matched: 10, total: 10, first: 1 })
    expect(page.previous).toBeUndefined()
  })

  it('pages forward and back with keysets, and says where each page starts', async () => {
    const index = await seeded()
    const one = await index.list(request(), FILTER)
    const two = await index.list(request(after(one.next)), FILTER)
    expect(two.rows.map((row) => row.properties['number']?.[0])).toEqual([
      '0006',
      '0005',
      '0004',
      '0003',
    ])
    expect(two.first).toBe(5)
    const three = await index.list(request(after(two.next)), FILTER)
    expect(three.rows).toHaveLength(2)
    expect(three.next).toBeUndefined()
    const back = await index.list(request(before(three.previous)), FILTER)
    expect(back.rows.map((row) => row.properties['number']?.[0])).toEqual([
      '0006',
      '0005',
      '0004',
      '0003',
    ])
    expect(back.first).toBe(5)
  })

  it('narrows by text, state and date, and counts each state without its own filter', async () => {
    const index = await seeded()
    const byText = await index.list(request({ text: '0007' }), FILTER)
    expect(byText.rows).toHaveLength(1)
    const byTitle = await index.list(request({ text: 'decision 3' }), FILTER)
    expect(byTitle.rows).toHaveLength(1)
    const proposed = await index.list(
      request({ where: { state: 'proposed' }, since: { key: 'decided', from: '2026-12-08' } }),
      FILTER,
    )
    expect(proposed.rows.map((row) => row.title)).toEqual(['Decision 8'])
    expect(proposed.matched).toBe(1)
    expect(proposed.total).toBe(10)
    const counts = Object.fromEntries(
      proposed.facets['state']?.map((c) => [c.value, c.count]) ?? [],
    )
    expect(counts).toEqual({ proposed: 1, superseded: 2 })
    const unfiltered = await index.list(request({ where: { state: 'proposed' } }), FILTER)
    expect(unfiltered.facets['state']?.find((c) => c.value === 'current')?.count).toBe(6)
  })

  it('orders numbers as numbers', async () => {
    expect(listSortKey('9') < listSortKey('10')).toBe(true)
    expect(listSortKey(undefined)).toBe('')
  })

  it('never lists, counts or pages past a document the caller may not read', async () => {
    const index = await seeded()
    const hidden = documentId('44444444-4444-4444-8444-00000000000a')
    index.grant(hidden, ['user:someone-else'])
    const page = await index.list(request({ limit: 50 }), FILTER)
    expect(page.rows.map((row) => row.documentId)).not.toContain(hidden)
    expect(page.matched).toBe(9)
    expect(page.total).toBe(9)
    expect(page.facets['state']?.find((c) => c.value === 'superseded')?.count).toBe(1)
  })

  it('stays in the workspace and collection asked for', async () => {
    const index = await seeded()
    const other = collectionId('55555555-5555-4555-8555-555555555555')
    expect((await index.list(request({ collectionId: other }), FILTER)).rows).toEqual([])
    expect((await index.list(request(), { workspaceIds: [], principalKeys: [] })).rows).toEqual([])
  })

  describe('ordering', () => {
    async function mixed() {
      const index = createInMemorySearchIndex()
      await index.index(decision(1, 'current', { title: 'banana' }))
      await index.index(
        decision(2, 'current', { title: 'Apple', updatedAt: new Date(Date.UTC(2026, 5, 1)) }),
      )
      await index.index(
        decision(3, 'current', { title: 'cherry', updatedAt: new Date(Date.UTC(2026, 3, 1)) }),
      )
      return index
    }
    it('orders by title without regard to case', async () => {
      const page = await (
        await mixed()
      ).list(request({ sort: { key: 'title', descending: false } }), FILTER)
      expect(titlesOf(page.rows)).toEqual(['Apple', 'banana', 'cherry'])
    })

    it('orders by when a page was last changed', async () => {
      const page = await (
        await mixed()
      ).list(request({ sort: { key: 'updated', descending: true } }), FILTER)
      expect(titlesOf(page.rows)).toEqual(['Apple', 'cherry', 'banana'])
    })

    it('puts a document without the sorted property first', async () => {
      const index = await mixed()
      await index.index(
        decision(4, 'current', { title: 'bare', properties: { type: ['decision'] } }),
      )
      const page = await index.list(
        request({ sort: { key: 'decided', descending: false } }),
        FILTER,
      )
      expect(titlesOf(page.rows)).toEqual(['bare', 'banana', 'Apple', 'cherry'])
    })

    it('breaks a tie by the document id, whichever way the order runs', async () => {
      const index = createInMemorySearchIndex()
      for (const n of [3, 1, 2]) await index.index(decision(n, 'current'))
      const ids = (await index.list(request({ limit: 50 }), FILTER)).rows.map(
        (row) => row.documentId,
      )
      const up = await index.list(request({ sort: { key: 'state', descending: false } }), FILTER)
      expect(up.rows.map((row) => row.documentId)).toEqual(ids.toSorted())
      const down = await index.list(request({ sort: { key: 'state', descending: true } }), FILTER)
      expect(down.rows.map((row) => row.documentId)).toEqual(ids.toSorted().toReversed())
    })
  })

  describe('documents missing what a list asks about', () => {
    async function sparse() {
      const index = await seeded()
      await index.index(
        decision(12, 'current', { title: 'Bare', properties: { type: ['decision'] } }),
      )
      return index
    }

    it('does not match a document without the number or the state asked for', async () => {
      const index = await sparse()
      expect((await index.list(request({ text: '0003', limit: 50 }), FILTER)).rows).toHaveLength(1)
      const proposed = await index.list(
        request({ where: { state: 'proposed' }, limit: 50 }),
        FILTER,
      )
      expect(proposed.rows.map((row) => row.title)).not.toContain('Bare')
    })

    it('leaves out a document with no date when the list starts at one', async () => {
      const page = await (
        await sparse()
      ).list(request({ since: { key: 'decided', from: '2026-12-01' }, limit: 50 }), FILTER)
      expect(page.rows.map((row) => row.title)).not.toContain('Bare')
      expect(page.matched).toBe(10)
    })

    it('shows only the columns a document holds', async () => {
      const page = await (await sparse()).list(request({ text: 'bare' }), FILTER)
      expect(page.rows[0]?.properties).toEqual({})
    })
  })

  describe('tags and cursors', () => {
    it('keeps the pages under a tag, and none for a tag that names nothing', async () => {
      const index = await seeded()
      await index.index(
        decision(13, 'current', { title: 'Tagged', tags: ['Area/Billing/Invoices'] }),
      )
      const under = await index.list(request({ tag: 'area/billing' }), FILTER)
      expect(under.rows.map((row) => row.title)).toEqual(['Tagged'])
      expect((await index.list(request({ tag: '/' }), FILTER)).rows).toEqual([])
    })

    it('leaves out a document of another workspace or of no type', async () => {
      const index = await seeded()
      await index.index(
        decision(14, 'current', {
          workspaceId: workspaceId('99999999-9999-4999-8999-999999999999'),
        }),
      )
      await index.index(decision(15, 'current', { properties: {} }))
      const page = await index.list(request({ limit: 50 }), {
        workspaceIds: [WORKSPACE, workspaceId('99999999-9999-4999-8999-999999999999')],
        principalKeys: ['user:u1'],
      })
      expect(page.total).toBe(10)
    })

    it('pages back to the first page from a place past the last row', async () => {
      const index = await seeded()
      const past = encodeListCursor({
        key: '\uffff',
        id: documentId('44444444-4444-4444-8444-ffffffffffff'),
      })
      const page = await index.list(
        request({ before: past, sort: { key: 'decided', descending: false } }),
        FILTER,
      )
      expect(page.first).toBeGreaterThan(0)
    })

    it('starts at the top when a cursor is not one it issued', async () => {
      const index = await seeded()
      const garbled = await index.list(request({ after: 'not-a-cursor' }), FILTER)
      expect(garbled.first).toBe(1)
      const wrongShape = Buffer.from('[1]', 'utf8').toString('base64url')
      expect((await index.list(request({ after: wrongShape }), FILTER)).first).toBe(1)
      const wrongTypes = Buffer.from('[1,2]', 'utf8').toString('base64url')
      expect((await index.list(request({ before: wrongTypes }), FILTER)).first).toBe(1)
    })

    it('answers nothing after the last row, and the first page before the first', async () => {
      const index = await seeded()
      const last = await index.list(request({ limit: 50 }), FILTER)
      const lastRow = last.rows.at(-1)
      if (lastRow === undefined) throw new Error('the seeded list is empty')
      const beyond = await index.list(
        request({ after: encodeListCursor({ key: '', id: lastRow.documentId }) }),
        FILTER,
      )
      expect(beyond.rows).toEqual([])
      expect(beyond.first).toBe(0)
      const firstPage = await index.list(request(), FILTER)
      const earlier = await index.list(
        request(before(firstPage.previous ?? firstPage.next)),
        FILTER,
      )
      expect(earlier.first).toBe(1)
    })
  })
})
