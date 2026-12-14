import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  documentListSlotKey,
  documentsDirective,
  NO_VIEWER,
  parseDocumentListSlotKey,
} from '@quill/markdown'
import { parseDocument } from '@quill/markdown'
import type { DocumentId } from '@quill/domain'

import { fillDocumentLists } from '../document-lists/fill.ts'
import { visibilityFilter } from '@quill/search'
import { createServerHarness } from '../test-support/harness.ts'
import type { ServerHarness } from '../test-support/harness.ts'
import { seedTenancy } from '../test-support/tenancy-fixture.ts'
import type { TenancyFixture } from '../test-support/tenancy-fixture.ts'

/**
 * `GET /api/documents/:id/document-list` over a real database (ADR-058): the
 * table a `::documents` slot is filled with in the app, for this reader,
 * permission-filtered inside the query.
 */

let harness: ServerHarness
let tenancy: TenancyFixture
let editor: Record<string, string>
let viewer: Record<string, string>
let outsider: Record<string, string>
let host: DocumentId
let secret: DocumentId

const BLOCK =
  '::documents[Decisions]{type=decision columns=number,title,area,state,decided sort=-decided limit=2 noun=decision filters}\n'
const SLOT = documentListSlotKey(
  parseDocumentListSlotKey(
    documentListSlotKey(
      documentsDirective.parse({
        type: 'leafDirective',
        name: 'documents',
        attributes: {
          type: 'decision',
          columns: 'number,title,area,state,decided',
          sort: '-decided',
          limit: '2',
          noun: 'decision',
          filters: '',
        },
        children: [],
      }),
    ),
  ) ??
    (() => {
      throw new Error('no key')
    })(),
)

async function create(title: string): Promise<DocumentId> {
  const response = await harness.app.inject({
    method: 'POST',
    url: `/api/workspaces/${tenancy.workspaceId}/documents`,
    cookies: editor,
    payload: { collectionId: tenancy.collectionId, title },
  })
  expect(response.statusCode).toBe(201)
  return response.json().document.id as DocumentId
}

async function publish(id: DocumentId, markdown: string): Promise<void> {
  const { frontMatter, ast } = parseDocument(markdown)
  await harness.app.inject({
    method: 'POST',
    url: `/api/documents/${id}/lock/acquire`,
    cookies: editor,
  })
  const write = await harness.app.inject({
    method: 'PUT',
    url: `/api/documents/${id}/draft`,
    cookies: editor,
    payload: { ast: { version: 1, frontMatter, ast }, expectedVersion: 0 },
  })
  expect(write.statusCode).toBe(200)
  const published = await harness.app.inject({
    method: 'POST',
    url: `/api/documents/${id}/publish`,
    cookies: editor,
    payload: { base: null },
  })
  expect(published.statusCode).toBe(200)
  await harness.app.inject({ method: 'DELETE', url: `/api/documents/${id}/lock`, cookies: editor })
}

const decision = (n: string, state: string, decided: string, extra = '') =>
  `---\ntype: decision\nnumber: "${n}"\narea: Docs\nstate: ${state}\ndecided: ${decided}\n${extra}---\n\n# D${n}\n\nText.\n`

async function listed(query = '', cookies = viewer, id = host) {
  return await harness.app.inject({
    method: 'GET',
    url: `/api/documents/${id}/document-list?slot=${encodeURIComponent(SLOT)}${query}`,
    cookies,
  })
}

beforeAll(async () => {
  harness = await createServerHarness()
  tenancy = await seedTenancy(harness)
  editor = await harness.cookiesFor(tenancy.editor)
  viewer = await harness.cookiesFor(tenancy.viewer)
  outsider = await harness.cookiesFor(tenancy.outsider)

  host = await create('Decisions')
  await publish(host, `# Decisions\n\n${BLOCK}`)
  const first = await create('Feeds are polled')
  const second = await create('Webhook retries')
  secret = await create('A private decision')
  const third = await create('Pause a channel')
  await publish(first, decision('0168', 'superseded', '2026-11-20', 'replacedBy: "0175"\n'))
  await publish(second, decision('0175', 'current', '2026-12-04'))
  await publish(secret, decision('0176', 'current', '2026-12-05'))
  await publish(third, decision('0177', 'proposed', '2026-12-06'))
  await harness.drainOutbox()
  const { repos } = harness.deps.uow
  await repos.grants.create({
    id: harness.deps.ids.uuid(),
    principalKind: 'user',
    principalId: tenancy.viewer,
    scopeKind: 'document',
    scopeId: secret,
    role: 'viewer',
    effect: 'deny',
    createdBy: null,
    now: harness.clock.now(),
  })
}, 60_000)

afterAll(async () => {
  await harness.close()
})

describe('the documents a block lists', () => {
  it('answers the table for this reader, newest decided first, as private HTML', async () => {
    const response = await listed()
    expect(response.statusCode).toBe(200)
    expect(response.headers['cache-control']).toBe('private, no-cache')
    const { html, count } = response.json<{ html: string; count: number }>()
    expect(count).toBe(2)
    expect(html).toContain('D0177')
    expect(html).toContain('D0175')
    expect(html).toMatch(/href="\/w\/engineering\/d\/[0-9a-f-]{36}"/)
    expect(html).toContain(
      '3 decisions: 1 current, 1 proposed and 1 superseded. Newest decided first.',
    )
    expect(html).toContain('Showing 1 to 2 of 3')
  })

  it('never names a title, a number or a count the reader may not open', async () => {
    const { html } = (await listed('')).json<{ html: string }>()
    expect(html).not.toContain('D0176')
    expect(html).not.toContain('0176')
    const asEditor = (await listed('', editor)).json<{ html: string }>().html
    expect(asEditor).toContain('4 decisions')
    expect(asEditor).toContain('D0176')
  })

  it('narrows by what the reader chose and pages on', async () => {
    const proposed = (await listed('&state=proposed')).json<{ html: string; count: number }>()
    expect(proposed.count).toBe(1)
    expect(proposed.html).toContain('1 of 3 decisions match.')
    const first = (await listed('')).json<{ html: string }>().html
    const cursor = /href="\?after=([A-Za-z0-9_-]+)"/.exec(first)?.[1]
    expect(cursor).toBeDefined()
    const next = (await listed(`&after=${cursor}`)).json<{ html: string; count: number }>()
    expect(next.count).toBe(1)
    expect(next.html).toContain('D0168')
    expect(next.html).toContain('Replaced by')
  })

  it('refuses a reader without access, and a key that is not a slot', async () => {
    expect((await listed('', outsider)).statusCode).toBeGreaterThanOrEqual(403)
    const bad = await harness.app.inject({
      method: 'GET',
      url: `/api/documents/${host}/document-list?slot=documents%3Fcolumns%3DBad`,
      cookies: viewer,
    })
    expect(bad.statusCode).toBe(422)
  })
})

describe('on the public site', () => {
  beforeAll(async () => {
    const admin = await harness.cookiesFor(tenancy.admin)
    const current = await harness.app.inject({
      method: 'GET',
      url: '/api/settings/organisation',
      cookies: admin,
    })
    const body = current.json<{ settings: Record<string, unknown>; revision: string | null }>()
    const policies = body.settings['policies'] as Record<string, unknown>
    const saved = await harness.app.inject({
      method: 'PUT',
      url: '/api/settings/organisation',
      cookies: admin,
      payload: {
        settings: { ...body.settings, policies: { ...policies, publicPublishingAllowed: true } },
        expectedRevision: body.revision,
      },
    })
    if (saved.statusCode !== 200) throw new Error(`settings: ${saved.statusCode} ${saved.body}`)
    const site = await harness.app.inject({
      method: 'POST',
      url: `/api/collections/${tenancy.collectionId}/public`,
      cookies: admin,
      payload: { siteSlug: 'log' },
    })
    if (site.statusCode !== 200) throw new Error(`publish site: ${site.statusCode} ${site.body}`)
    await harness.drainOutbox()
  }, 60_000)

  const page = (query = '') =>
    harness.app.inject({ method: 'GET', url: `/s/log/architecture/decisions${query}` })

  it('draws the table at the site’s own addresses, with no script needed to filter it', async () => {
    const response = await page()
    expect(response.statusCode).toBe(200)
    expect(response.body).toContain('<form method="get" class="document-list-filters"')
    expect(response.body).toMatch(/href="\/s\/log\/architecture\/[a-z0-9-]+"/)
    expect(response.body).not.toContain('document-list-fallback')
    expect(response.body).toContain('Showing 1 to 2 of 4')
  })

  it('answers each address on its own: the reader’s choices are never cached for another', async () => {
    const proposed = await page('?state=proposed')
    expect(proposed.body).toContain('1 of 4 decisions match.')
    expect((await page()).body).toContain('Showing 1 to 2 of 4')
    expect((await page('?state=nonsense&after=%00')).statusCode).toBe(200)
  })
})

describe('a page assembled on the server', () => {
  const asked = async (pathById: ReadonlyMap<DocumentId, string>, html?: string) => {
    const rendered = await harness.app.inject({
      method: 'GET',
      url: `/api/documents/${host}/rendered`,
      cookies: editor,
    })
    return await fillDocumentLists(harness.deps, {
      html: html ?? rendered.json<{ html: string }>().html,
      viewer: NO_VIEWER,
      workspaceId: tenancy.workspaceId,
      filter: visibilityFilter([tenancy.workspaceId], [{ kind: 'user', userId: tenancy.editor }]),
      pathById,
      hrefOfPath: (path) => `/site/${path}`,
    })
  }

  it('links each listed page at the address the surface gives it', async () => {
    const named = await harness.deps.uow.repos.documents.listByCollection(tenancy.collectionId)
    const paths = new Map(named.map((row) => [row.id, `page-${row.id}`] as const))
    expect(await asked(paths)).toContain('/site/page-')
  })

  it('leaves out a page the surface has no address for, rather than guessing one', async () => {
    const named = await harness.deps.uow.repos.documents.listByCollection(tenancy.collectionId)
    const paths = new Map(named.map((row) => [row.id, `page-${row.id}`] as const))
    const withheld = named.find((row) => row.title === 'D0177')
    if (withheld === undefined) throw new Error('fixture page missing')
    paths.delete(withheld.id)
    const html = await asked(paths)
    expect(html).toContain('D0176')
    expect(html).not.toContain('D0177')
  })

  it('hands a body with no list back as it came', async () => {
    expect(await asked(new Map(), '<p>No lists here.</p>')).toBe('<p>No lists here.</p>')
  })
})
