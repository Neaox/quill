import { collectionId, documentId, revisionId, workspaceId } from '@quill/domain'
import { describe, expect, it } from 'vitest'

import type { IndexableDocument } from '../document/indexable-document.ts'
import type { DocumentListRequest } from '../service/search-index.ts'
import { createInMemorySearchIndex } from '../test-support/in-memory-search-index.ts'
import { listSortKey } from './list-order.ts'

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
})
