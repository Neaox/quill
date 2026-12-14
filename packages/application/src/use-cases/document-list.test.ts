import { describe, expect, it, vi } from 'vitest'
import { collectionId as toCollectionId, workspaceId } from '@quill/domain'

import type { DocumentListPage, SearchIndex } from '../ports/search-index.ts'
import { listDocuments, periodStart } from './document-list.ts'
import type { DocumentListOptions } from './document-list.ts'

const WORKSPACE = workspaceId('11111111-1111-4111-8111-111111111111')
const FILTER = { workspaceIds: [WORKSPACE], principalKeys: ['user:u1'] }
const CLOCK = { now: () => new Date('2026-12-13T22:00:00.000Z') }

const OPTIONS: DocumentListOptions = {
  type: 'decision',
  tag: undefined,
  columns: ['number', 'title', 'area', 'state', 'decided'],
  sort: { key: 'decided', descending: true },
  limit: 12,
  filters: true,
}

const PAGE: DocumentListPage = {
  rows: [],
  matched: 0,
  total: 0,
  first: 0,
  facets: { state: [{ value: 'current', count: 2 }], area: [{ value: 'docs', count: 1 }] },
}

function ask(choices = {}, options = OPTIONS) {
  const list = vi.fn<SearchIndex['list']>().mockResolvedValue(PAGE)
  const answer = listDocuments(
    { searchIndex: { list } as unknown as SearchIndex, clock: CLOCK },
    { workspaceId: WORKSPACE, filter: FILTER, options, choices },
  )
  return { list, answer }
}

describe('listing documents for a block', () => {
  it('hands the index the block, the reader’s choices and the reader’s own filter', async () => {
    const { list, answer } = ask({
      text: '017',
      state: 'proposed',
      area: 'docs',
      decided: '30d',
      after: 'c',
    })
    await answer
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: WORKSPACE,
        type: 'decision',
        text: '017',
        textProperties: ['number'],
        where: { state: 'proposed', area: 'docs' },
        since: { key: 'decided', from: '2026-11-13' },
        sort: { key: 'decided', descending: true },
        columns: ['number', 'area', 'state', 'decided', 'replacedby'],
        facets: ['state', 'area'],
        after: 'c',
      }),
      FILTER,
    )
  })

  it('ignores the reader’s choices unless the block offers filters', async () => {
    const { list, answer } = ask({ state: 'proposed', after: 'c' }, { ...OPTIONS, filters: false })
    await answer
    const [request] = list.mock.calls[0] ?? []
    expect(request?.where).toEqual({})
    expect(request?.after).toBeUndefined()
  })

  it('takes the reader’s sort only for a column the list has', async () => {
    const own = ask({ sort: { key: 'number', descending: false } })
    await own.answer
    expect(own.list.mock.calls[0]?.[0].sort).toEqual({ key: 'number', descending: false })
    const foreign = ask({ sort: { key: 'secret', descending: false } })
    await foreign.answer
    expect(foreign.list.mock.calls[0]?.[0].sort).toEqual(OPTIONS.sort)
  })

  it('asks for only what a list without those columns shows, within a collection and a tag', async () => {
    const list = vi.fn<SearchIndex['list']>().mockResolvedValue({ ...PAGE, facets: {} })
    const answer = await listDocuments(
      { searchIndex: { list } as unknown as SearchIndex, clock: CLOCK },
      {
        workspaceId: WORKSPACE,
        collectionId: toCollectionId('22222222-2222-4222-8222-222222222222'),
        filter: FILTER,
        options: { ...OPTIONS, type: undefined, tag: 'area/docs', columns: ['title', 'owner'] },
        choices: { text: 'feeds', state: 'proposed', area: 'docs', decided: '7d', before: 'b' },
      },
    )
    const [request] = list.mock.calls[0] ?? []
    expect(request).toMatchObject({
      collectionId: '22222222-2222-4222-8222-222222222222',
      tag: 'area/docs',
      text: 'feeds',
      textProperties: [],
      where: {},
      columns: ['owner'],
      facets: [],
      before: 'b',
    })
    expect(request?.since).toBeUndefined()
    expect(request?.type).toBeUndefined()
    expect(answer.states).toEqual([])
    expect(answer.areas).toEqual([])
  })

  it('pages forwards when the reader names both directions', async () => {
    const { list, answer } = ask({ after: 'a', before: 'b' })
    await answer
    const [request] = list.mock.calls[0] ?? []
    expect(request?.after).toBe('a')
    expect(request?.before).toBeUndefined()
  })

  it('answers the counts and today', async () => {
    const answer = await ask().answer
    expect(answer.states).toEqual([{ value: 'current', count: 2 }])
    expect(answer.areas).toEqual([{ value: 'docs', count: 1 }])
    expect(answer.today).toBe('2026-12-13')
  })

  it('counts a period back from today', () => {
    expect(periodStart('7d', '2026-12-13')).toBe('2026-12-06')
    expect(periodStart('year', '2026-12-13')).toBe('2026-01-01')
  })
})
