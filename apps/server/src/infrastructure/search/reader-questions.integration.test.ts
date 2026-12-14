import { createFakeClock, createFakeIdGenerator } from '@quill/application/test-support'
import type {
  IndexableDocument,
  SearchIndex,
  SearchProperty,
  VisibilityFilter,
} from '@quill/application'
import {
  collectionId as toCollectionId,
  documentId as toDocumentId,
  revisionId as toRevisionId,
  userId as toUserId,
  workspaceId as toWorkspaceId,
} from '@quill/domain'
import type { CollectionId, DocumentId, ShortId, WorkspaceId } from '@quill/domain'
import type { GrantId } from '@quill/application'
import { DEFAULT_RANKING_PROFILE, parseQuery, visibilityFilter } from '@quill/search'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createTestDatabase } from '../db/test-database.ts'
import type { TestDatabase } from '../db/test-database.ts'
import { createUnitOfWork } from '../repositories/unit-of-work.ts'
import { createPostgresSearchIndex } from './postgres-search-index.ts'
import { PAGES, QUESTIONS } from './reader-questions.fixture.ts'
import { createVisibleDocumentResolver } from './visible-documents.ts'

/**
 * A documentation set's reader questions put to the PostgreSQL engine
 * (ADR-010, amendment of 2026-12-14). Each question is a sentence somebody
 * types; the page that answers it has to be among the first results. A miss is
 * a defect in the page's title, its `aliases` or its words, never in the
 * question. The set is the one a sourced documentation repository of about 440
 * pages holds search to (its `docs/search-questions.md`), with one page per
 * answer and the metadata the pages carry: `kind`, `area`, `state` and
 * `audience`, declared as searchable properties.
 */

const NOW = new Date('2026-02-01T00:00:00.000Z')
const REVISION = toRevisionId('a'.repeat(40))
const READER = toUserId('00000000-0000-4000-8000-0000000000a1')

/** How far down the results the answering page may be. */
const FIRST_RESULTS = 3

const DECLARED: readonly SearchProperty[] = [
  { name: 'kind', label: 'Kind', facet: true },
  { name: 'area', label: 'Area', facet: true },
  { name: 'state', label: 'State', facet: true },
  { name: 'audience', label: 'Audience', facet: true },
]

let database: TestDatabase
let index: SearchIndex
let workspace: WorkspaceId
let filter: VisibilityFilter
const pageIds = new Map<string, DocumentId>()

beforeAll(async () => {
  database = await createTestDatabase()
  const ids = createFakeIdGenerator()
  const uow = createUnitOfWork(database.db, database.pool, ids)
  const { repos } = uow
  await repos.users.create({
    id: READER,
    email: 'reader@example.com',
    displayName: 'Reader',
    now: NOW,
  })
  const unit = await repos.units.create({
    id: ids.uuid(),
    parentId: null,
    name: 'Acme',
    slug: 'acme',
    label: 'company',
    now: NOW,
  })
  const created = await repos.workspaces.create({
    id: toWorkspaceId(ids.uuid()),
    unitId: unit.id,
    name: 'Docs',
    slug: 'docs',
    now: NOW,
  })
  workspace = created.id as WorkspaceId
  const collection = await repos.collections.create({
    id: toCollectionId(ids.uuid()),
    workspaceId: workspace,
    name: 'Docs',
    slug: 'docs',
    now: NOW,
  })
  await repos.grants.create({
    id: ids.uuid() as GrantId,
    principalKind: 'user',
    principalId: READER,
    scopeKind: 'workspace',
    scopeId: workspace,
    role: 'viewer',
    effect: 'allow',
    createdBy: null,
    now: NOW,
  })
  index = createPostgresSearchIndex({
    db: database.db,
    visibility: createVisibleDocumentResolver({ uow }),
    clock: createFakeClock(NOW),
  })
  for (const [at, page] of PAGES.entries()) {
    const id = toDocumentId(`00000000-0000-4000-8000-${(at + 1).toString(16).padStart(12, '0')}`)
    pageIds.set(page.title, id)
    await repos.documents.create({
      id,
      shortId: id.slice(-10) as ShortId,
      workspaceId: workspace,
      collectionId: collection.id as CollectionId,
      parentId: null,
      slug: page.title.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-'),
      path: `docs/${id.slice(-4)}.md`,
      title: page.title,
      status: 'published',
      templateId: null,
      templateVersion: null,
      now: NOW,
    })
    await index.index(toIndexable(id, collection.id as CollectionId, page))
  }
  filter = visibilityFilter([workspace], [{ kind: 'user', userId: READER }, { kind: 'public' }])
}, 60_000)

afterAll(async () => {
  await database.drop()
})

function toIndexable(
  id: DocumentId,
  collection: CollectionId,
  page: (typeof PAGES)[number],
): IndexableDocument {
  return {
    version: 5,
    documentId: id,
    revision: REVISION,
    workspaceId: workspace,
    collectionId: collection,
    path: `docs/${id.slice(-4)}.md`,
    title: page.title,
    headings: page.headings.map((text) => ({ text, depth: 2, weight: 5 })),
    body: page.body,
    tags: [],
    owners: [],
    contributors: [],
    properties: page.properties,
    aliases: page.aliases ?? [],
    status: 'published',
    updatedAt: NOW,
  }
}

async function search(text: string) {
  const parsed = parseQuery(text, { properties: DECLARED })
  if (!parsed.ok) throw new Error(`the test's own query did not parse: ${parsed.error.message}`)
  const found = await index.search(parsed.value, filter, DEFAULT_RANKING_PROFILE, { limit: 10 })
  return found.hits.map((hit) => hit.title)
}

describe('reader questions', () => {
  it.each(QUESTIONS)('finds "$question" in the first results', async ({ question, answer }) => {
    const titles = await search(question)
    expect(titles.slice(0, FIRST_RESULTS)).toContain(answer)
  })
})

describe('declared properties as filters and facets', () => {
  it('finds a page by the state it is in', async () => {
    const titles = await search('state:superseded')
    expect(titles).toEqual(['Pricing rules live in the tenant database'])
  })

  it('narrows a question to one kind of page', async () => {
    const titles = await search('kind:decision channel')
    expect(titles.length).toBeGreaterThan(0)
    for (const title of titles) {
      const page = PAGES.find((candidate) => candidate.title === title)
      expect(page?.properties['kind']).toContain('decision')
    }
  })

  it('narrows by the audience a page is written for', async () => {
    const titles = await search('audience:support area:channels')
    expect(titles).toContain('Channels stories')
    expect(titles).not.toContain('Add a channel')
  })

  it('counts the matching pages by every declared property in one request', async () => {
    const parsed = parseQuery('channel', { properties: DECLARED })
    if (!parsed.ok) throw new Error('did not parse')
    const counts = await index.facets(parsed.value, filter, {
      facets: [],
      properties: ['kind', 'area', 'state'],
      limit: 8,
    })
    const values = (key: string) => (counts.properties?.[key] ?? []).map((count) => count.value)
    expect(values('kind')).toEqual(expect.arrayContaining(['guide', 'decision', 'story']))
    expect(values('area')).toContain('channels')
    expect(values('state')).toContain('current')
  })
})
