import { createGrant } from '@quill/application'
import type { CollectionId, DocumentId } from '@quill/domain'
import { parseDocument } from '@quill/markdown'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createServerHarness } from '../test-support/harness.ts'
import type { ServerHarness } from '../test-support/harness.ts'
import { seedTenancy } from '../test-support/tenancy-fixture.ts'
import type { TenancyFixture } from '../test-support/tenancy-fixture.ts'

/**
 * "Referenced by" and "Related" (ADR-031, "Backlinks and related documents";
 * docs/design/chrome.md): the pages that link to this one and the pages that
 * share its tags, for the reader asking. A page the reader may not open is
 * never named, counted or hinted at (ADR-012, ADR-046).
 */

let harness: ServerHarness
let tenancy: TenancyFixture
let editor: Record<string, string>
let viewer: Record<string, string>
let outsider: Record<string, string>

interface Page {
  readonly documentId: string
  readonly title: string
  readonly href: string
}
interface Relations {
  readonly referencedBy: readonly Page[]
  readonly related: readonly Page[]
}

beforeAll(async () => {
  harness = await createServerHarness()
  tenancy = await seedTenancy(harness)
  editor = await harness.cookiesFor(tenancy.editor)
  viewer = await harness.cookiesFor(tenancy.viewer)
  outsider = await harness.cookiesFor(tenancy.outsider)
}, 60_000)

afterAll(async () => {
  await harness.close()
})

async function publish(
  title: string,
  body: string,
  tags: readonly string[] = [],
  extraFrontMatter: readonly string[] = [],
  collectionId: CollectionId = tenancy.collectionId,
): Promise<DocumentId> {
  const created = await harness.app.inject({
    method: 'POST',
    url: `/api/workspaces/${tenancy.workspaceId}/documents`,
    cookies: editor,
    payload: { collectionId, title },
  })
  expect(created.statusCode).toBe(201)
  const id = created.json().document.id as DocumentId
  const markdown = [
    '---',
    ...(tags.length === 0 ? [] : ['tags:', ...tags.map((tag) => `  - ${tag}`)]),
    ...extraFrontMatter,
    '---',
    '',
    `# ${title}`,
    '',
    body,
  ].join('\n')
  await harness.app.inject({
    method: 'POST',
    url: `/api/documents/${id}/lock/acquire`,
    cookies: editor,
  })
  const { frontMatter, ast } = parseDocument(markdown)
  await harness.app.inject({
    method: 'PUT',
    url: `/api/documents/${id}/draft`,
    cookies: editor,
    payload: { ast: { version: 1, frontMatter, ast }, expectedVersion: 0 },
  })
  await harness.app.inject({ method: 'DELETE', url: `/api/documents/${id}/lock`, cookies: editor })
  const published = await harness.app.inject({
    method: 'POST',
    url: `/api/documents/${id}/publish`,
    cookies: editor,
    payload: { base: null },
  })
  expect(published.statusCode).toBe(200)
  await harness.drainOutbox()
  return id
}

const relations = (id: DocumentId, cookies = viewer) =>
  harness.app.inject({ method: 'GET', url: `/api/documents/${id}/relations`, cookies })

const titles = (pages: readonly Page[]) => pages.map((page) => page.title)

let target: DocumentId
let hidden: DocumentId

describe('the pages that link to a page', () => {
  beforeAll(async () => {
    target = await publish(
      'Feeds are read on each channel schedule',
      'The reconciler reads each feed.',
      ['feeds'],
    )
    await publish('Add a channel adapter', `Start from [the feed decision](/d/${target}).`)
    await publish('Channel capabilities', `See [feeds](/d/${target}) and [again](/d/${target}).`)
    hidden = await publish('Unreleased pricing plan', `Builds on [feeds](/d/${target}).`)
    const retired = await publish('Retired adapter notes', `Old notes: [feeds](/d/${target}).`)
    await harness.deps.uow.repos.documents.update(
      retired,
      { status: 'archived' },
      harness.clock.now(),
    )
    await publish('Unrelated page', 'Nothing links here.')
    const denied = await createGrant(harness.deps, {
      principalKind: 'user',
      principalId: tenancy.viewer,
      scopeKind: 'document',
      scopeId: hidden,
      role: 'viewer',
      effect: 'deny',
      createdBy: tenancy.admin,
    })
    /* v8 ignore next -- the fixture's grants are valid by construction. */
    if (denied.kind !== 'created') throw new Error(`fixture grant rejected: ${denied.kind}`)
  }, 60_000)

  it('names each once, by title and reading address, in title order', async () => {
    const response = await relations(target, editor)
    expect(response.statusCode).toBe(200)
    const body = response.json() as Relations
    expect(titles(body.referencedBy)).toEqual([
      'Add a channel adapter',
      'Channel capabilities',
      'Unreleased pricing plan',
    ])
    expect(body.referencedBy[0]?.href).toMatch(/^\/w\/engineering\/d\/add-a-channel-adapter-/u)
    expect(response.headers['cache-control']).toBe('private, no-cache')
  })

  it('leaves out archived pages and the page itself', async () => {
    const body = (await relations(target, editor)).json() as Relations
    expect(titles(body.referencedBy)).not.toContain('Retired adapter notes')
    expect(titles(body.referencedBy)).not.toContain('Feeds are read on each channel schedule')
  })

  it('never names, or counts, a page the reader may not open', async () => {
    const response = await relations(target, viewer)
    const body = response.json() as Relations
    expect(titles(body.referencedBy)).toEqual(['Add a channel adapter', 'Channel capabilities'])
    expect(response.body).not.toContain('Unreleased pricing plan')
  })

  it('answers a page nobody links to with nothing', async () => {
    const lonely = await publish('A page nobody links to', 'Alone.')
    expect(((await relations(lonely)).json() as Relations).referencedBy).toEqual([])
  })

  it('refuses somebody who may not read the page, as every route on a document does', async () => {
    expect((await relations(target, outsider)).statusCode).toBe(403)
    expect(
      (await relations('00000000-0000-4000-8000-000000000000' as DocumentId, viewer)).statusCode,
    ).toBe(404)
  })

  it('needs a session', async () => {
    const response = await harness.app.inject({
      method: 'GET',
      url: `/api/documents/${target}/relations`,
    })
    expect(response.statusCode).toBe(401)
  })
})

describe('the pages that share its tags', () => {
  let base: DocumentId
  let two: DocumentId
  let one: DocumentId
  let deprecated: DocumentId
  let hiddenRelated: DocumentId

  beforeAll(async () => {
    harness.clock.advance(2 * 60 * 1000)
    base = await publish('Pause a channel connection', 'Body.', [
      'channels',
      'Area/Operations',
      'runbook',
    ])
    two = await publish('Resume a channel connection', 'Body.', ['channels', 'area/operations'])
    one = await publish('Channel calendar links', 'Body.', ['channels'])
    await publish('Pricing rules', 'Body.', ['pricing'])
    deprecated = await publish(
      'Old pause procedure',
      'Body.',
      ['channels', 'runbook'],
      ['status: deprecated'],
    )
    await publish('Archived pause procedure', 'Body.', ['channels'], ['status: archived'])
    hiddenRelated = await publish('Private pause notes', 'Body.', [
      'channels',
      'runbook',
      'area/operations',
    ])
    const denied = await createGrant(harness.deps, {
      principalKind: 'user',
      principalId: tenancy.viewer,
      scopeKind: 'document',
      scopeId: hiddenRelated,
      role: 'viewer',
      effect: 'deny',
      createdBy: tenancy.admin,
    })
    /* v8 ignore next -- the fixture's grants are valid by construction. */
    if (denied.kind !== 'created') throw new Error(`fixture grant rejected: ${denied.kind}`)
    void deprecated
  }, 60_000)

  it('lists the pages sharing the most tags first, then by title, never the page itself', async () => {
    const body = (await relations(base, editor)).json() as Relations
    expect(titles(body.related)).toEqual([
      'Private pause notes',
      'Resume a channel connection',
      'Channel calendar links',
    ])
    expect(body.related.map((page) => page.documentId)).not.toContain(base)
    void two
    void one
  })

  it('leaves out archived and deprecated pages', async () => {
    const body = (await relations(base, editor)).json() as Relations
    expect(titles(body.related)).not.toContain('Old pause procedure')
    expect(titles(body.related)).not.toContain('Archived pause procedure')
  })

  it('never names a page the reader may not open', async () => {
    const response = await relations(base, viewer)
    expect(titles((response.json() as Relations).related)).toEqual([
      'Resume a channel connection',
      'Channel calendar links',
    ])
    expect(response.body).not.toContain('Private pause notes')
  })

  it('offers at most five', async () => {
    harness.clock.advance(2 * 60 * 1000)
    const hub = await publish('Hub with many neighbours', 'Body.', ['crowd'])
    for (let n = 1; n <= 6; n += 1) await publish(`Neighbour ${n}`, 'Body.', ['crowd'])
    expect(((await relations(hub, editor)).json() as Relations).related).toHaveLength(5)
  })

  it('leaves out a tag that names nothing, and offers what the others share', async () => {
    const odd = await publish('Page with an empty tag', 'Body.', ['/', 'oddities'])
    await publish('Page sharing the real tag', 'Body.', ['oddities'])
    const body = (await relations(odd, editor)).json() as Relations
    expect(titles(body.related)).toEqual(['Page sharing the real tag'])
  })

  it('has nothing to offer a page that only has an empty tag', async () => {
    const empty = await publish('Page with only an empty tag', 'Body.', ['/'])
    expect(((await relations(empty, editor)).json() as Relations).related).toEqual([])
  })

  it('has nothing to offer a page that was never published', async () => {
    const created = await harness.app.inject({
      method: 'POST',
      url: `/api/workspaces/${tenancy.workspaceId}/documents`,
      cookies: editor,
      payload: { collectionId: tenancy.collectionId, title: 'Draft only' },
    })
    const draftOnly = created.json().document.id as DocumentId
    const response = await relations(draftOnly, editor)
    expect(response.statusCode).toBe(200)
    expect((response.json() as Relations).related).toEqual([])
  })

  it('has nothing to offer a page with no tags', async () => {
    const untagged = await publish('Untagged page', 'Body.')
    expect(((await relations(untagged, editor)).json() as Relations).related).toEqual([])
  })
})
