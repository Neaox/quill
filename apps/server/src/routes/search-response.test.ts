import type { CollectionRow, DocumentRow, WorkspaceRow } from '@quill/application'
import type { SearchServiceHit, SearchServiceResults } from '@quill/search'
import { NATIVE_ORIGIN, collectionId, documentId, workspaceId } from '@quill/domain'
import type { CollectionId, DocumentId, ShortId, WorkspaceId } from '@quill/domain'
import { describe, expect, it } from 'vitest'

import { toSearchResponse } from './search-response.ts'
import type { SearchContext } from './search-response.ts'

const ENGINEERING = workspaceId('11111111-1111-4111-8111-111111111111')
const MARKETING = workspaceId('22222222-2222-4222-8222-222222222222')
const ARCHITECTURE = collectionId('33333333-3333-4333-8333-333333333333')
const RUNBOOK = documentId('44444444-4444-4444-8444-444444444444')
const CAMPAIGN = documentId('55555555-5555-4555-8555-555555555555')
const NOW = new Date('2026-01-01T00:00:00.000Z')

function hit(
  id: DocumentId,
  inWorkspace: WorkspaceId,
  title: string,
  tags: readonly string[] = [],
): SearchServiceHit {
  return {
    documentId: id,
    workspaceId: inWorkspace,
    title,
    snippet: { text: 'a body', ranges: [{ start: 0, end: 1 }] },
    tags,
    alsoCalled: null,
    score: 1,
  }
}

function document(
  id: DocumentId,
  inWorkspace: WorkspaceId,
  inCollection: CollectionId | null,
): DocumentRow {
  return {
    id,
    shortId: 'abcdefghjk' as ShortId,
    workspaceId: inWorkspace,
    collectionId: inCollection,
    parentId: null,
    slug: 'a-document',
    path: 'runbooks/a-document.md',
    title: 'A document',
    status: 'published',
    templateId: null,
    templateVersion: null,
    headRevision: null,
    sortKey: null,
    createdBy: null,
    updatedBy: null,
    createdAt: NOW,
    updatedAt: NOW,
  }
}

function workspace(id: WorkspaceId, name: string, slug: string): WorkspaceRow {
  return { id, unitId: 'unit', name, slug, createdAt: NOW, origin: NATIVE_ORIGIN }
}

function collection(id: CollectionId, inWorkspace: WorkspaceId, name: string): CollectionRow {
  return {
    id,
    workspaceId: inWorkspace,
    name,
    slug: name.toLowerCase(),
    createdAt: NOW,
    publicSite: null,
  }
}

function context(overrides: Partial<SearchContext> = {}): SearchContext {
  return {
    documentsById: new Map([
      [RUNBOOK, document(RUNBOOK, ENGINEERING, ARCHITECTURE)],
      [CAMPAIGN, document(CAMPAIGN, MARKETING, null)],
    ]),
    workspacesById: new Map([
      [ENGINEERING, workspace(ENGINEERING, 'Engineering', 'engineering')],
      [MARKETING, workspace(MARKETING, 'Marketing', 'marketing')],
    ]),
    collectionsById: new Map([
      [ARCHITECTURE, collection(ARCHITECTURE, ENGINEERING, 'Architecture')],
    ]),
    contributorsById: new Map(),
    replacements: new Map(),
    ...overrides,
  }
}

const RESULTS: SearchServiceResults = {
  current: [hit(RUNBOOK, ENGINEERING, 'Database failover runbook')],
  elsewhere: [{ workspaceId: MARKETING, hits: [hit(CAMPAIGN, MARKETING, 'Launch campaign')] }],
}

const person = (name: string, email = `${name.toLowerCase()}@example.com`) => ({ name, email })

describe('a search response', () => {
  it('carries everything a link and a result row need', () => {
    const response = toSearchResponse('failover', RESULTS, context())

    expect(response.query).toBe('failover')
    expect(response.current).toEqual([
      {
        documentId: RUNBOOK,
        shortId: 'abcdefghjk',
        slug: 'a-document',
        title: 'Database failover runbook',
        path: 'runbooks/a-document.md',
        workspaceId: ENGINEERING,
        breadcrumb: ['Engineering', 'Architecture'],
        snippet: { text: 'a body', ranges: [{ start: 0, end: 1 }] },
        score: 1,
        status: 'published',
        updatedAt: '2026-01-01T00:00:00.000Z',
        tags: [],
        contributors: [],
        contributorCount: 0,
        alsoCalled: null,
        deprecated: null,
      },
    ])
  })

  describe('a page that no longer applies', () => {
    const found = (hitOverrides: Partial<SearchServiceHit>, replacements = new Map()) =>
      toSearchResponse(
        'x',
        {
          current: [
            { ...hit(RUNBOOK, ENGINEERING, 'Takeovers are entered on the form'), ...hitOverrides },
          ],
          elsewhere: [],
        },
        context({ replacements }),
      ).current[0]?.deprecated

    it('says so, with the day and the page to read instead when the reader may open it', () => {
      const replacements = new Map([
        [
          '0172',
          { href: '/w/engineering/d/takeovers-0172', title: 'Takeovers come in through the move' },
        ],
      ])
      expect(
        found(
          { lifecycle: 'deprecated', supersededBy: '0172', supersededOn: '2026-12-02' },
          replacements,
        ),
      ).toEqual({
        supersededOn: '2026-12-02',
        replacement: {
          href: '/w/engineering/d/takeovers-0172',
          title: 'Takeovers come in through the move',
        },
      })
    })

    it('names no replacement the reader may not open, and says nothing of the day it does not know', () => {
      expect(found({ lifecycle: 'deprecated', supersededBy: '0172' })).toEqual({
        supersededOn: null,
        replacement: null,
      })
    })

    it('points nowhere when the page was retired without a successor', () => {
      expect(found({ lifecycle: 'deprecated', supersededOn: '2026-12-02' })).toEqual({
        supersededOn: '2026-12-02',
        replacement: null,
      })
    })

    it('is said of no other lifecycle', () => {
      expect(found({ lifecycle: 'verified' })).toBeNull()
      expect(found({ lifecycle: 'in-review' })).toBeNull()
      expect(found({})).toBeNull()
    })
  })

  it('says which other name a hit was found by', () => {
    const [found] = RESULTS.current
    const results = {
      ...RESULTS,
      current: found === undefined ? [] : [{ ...found, alsoCalled: 'Promotion drill' }],
    }

    expect(toSearchResponse('promotion', results, context()).current[0]?.alsoCalled).toBe(
      'Promotion drill',
    )
  })

  describe('what a result row shows of the document', () => {
    const rowFor = (tags: readonly string[], people: readonly ReturnType<typeof person>[]) =>
      toSearchResponse(
        'failover',
        { current: [hit(RUNBOOK, ENGINEERING, 'Runbook', tags)], elsewhere: [] },
        context({ contributorsById: new Map([[RUNBOOK, people]]) }),
      ).current[0]

    it('carries the status and the last update of the document row', () => {
      const row = toSearchResponse(
        'x',
        RESULTS,
        context({
          documentsById: new Map([
            [
              RUNBOOK,
              {
                ...document(RUNBOOK, ENGINEERING, ARCHITECTURE),
                status: 'draft',
                updatedAt: new Date('2026-03-04T05:06:07.000Z'),
              },
            ],
          ]),
        }),
      ).current[0]
      expect(row?.status).toBe('draft')
      expect(row?.updatedAt).toBe('2026-03-04T05:06:07.000Z')
    })

    it('says archived when the index does, though the row has not been told', () => {
      const [found] = RESULTS.current
      const results = {
        ...RESULTS,
        current: found === undefined ? [] : [{ ...found, status: 'archived' as const }],
      }
      expect(toSearchResponse('x', results, context()).current[0]?.status).toBe('archived')
    })

    it('keeps at most five tags, in the order they are stored', () => {
      expect(rowFor(['f', 'e', 'd', 'c', 'b', 'a'], [])?.tags).toEqual(['f', 'e', 'd', 'c', 'b'])
    })

    it('names at most three people, most recent first, and counts them all', () => {
      const row = rowFor(
        [],
        [person('Ada'), person('Sam'), person('Grace'), person('Alan'), person('Edsger')],
      )
      expect(row?.contributors).toEqual([{ name: 'Ada' }, { name: 'Sam' }, { name: 'Grace' }])
      expect(row?.contributorCount).toBe(5)
    })

    it('never carries an address, even where a name is one', () => {
      const row = rowFor([], [person('Ada Lovelace'), person('sam@example.com', 'sam@example.com')])
      expect(row?.contributors).toEqual([{ name: 'Ada Lovelace' }, { name: 'sam' }])
      expect(JSON.stringify(row)).not.toContain('@')
    })
  })

  it('names the workspace of every other group', () => {
    const response = toSearchResponse('failover', RESULTS, context())
    expect(response.elsewhere).toHaveLength(1)
    expect(response.elsewhere[0]?.workspace).toEqual({
      id: MARKETING,
      slug: 'marketing',
      name: 'Marketing',
    })
  })

  it('leaves the collection out of the breadcrumb of a document that is in none', () => {
    const response = toSearchResponse('failover', RESULTS, context())
    expect(response.elsewhere[0]?.hits[0]?.breadcrumb).toEqual(['Marketing'])
  })

  it('carries the cursor when there is another page', () => {
    expect(toSearchResponse('x', { ...RESULTS, nextCursor: 'more' }, context()).nextCursor).toBe(
      'more',
    )
    expect(toSearchResponse('x', RESULTS, context()).nextCursor).toBeUndefined()
  })

  it('drops a hit whose document has gone since the query', () => {
    const response = toSearchResponse('failover', RESULTS, context({ documentsById: new Map() }))
    expect(response.current).toEqual([])
    expect(response.elsewhere).toEqual([])
  })

  it('drops a group whose workspace it cannot name', () => {
    const response = toSearchResponse(
      'failover',
      RESULTS,
      context({
        workspacesById: new Map([
          [ENGINEERING, workspace(ENGINEERING, 'Engineering', 'engineering')],
        ]),
      }),
    )
    expect(response.current).toHaveLength(1)
    expect(response.elsewhere).toEqual([])
  })
})
