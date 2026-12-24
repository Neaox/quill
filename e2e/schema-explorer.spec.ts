import { expect, test, type Locator, type Page } from '@playwright/test'

import { signInAsAdmin } from './support/admin.ts'

/**
 * A developer new to a codebase finds a table, sees what it is joined to and
 * follows a column (ADR-065). The snapshot is invented and served in place of
 * an ingested one: the journey is about the pages, and ingestion has its own
 * tests.
 */
const column = (name: string, comment?: string) => ({
  name,
  type: 'uuid',
  nullable: false,
  primaryKey: name === 'id',
  unique: false,
  ...(comment === undefined ? {} : { comment }),
})

const table = (name: string, extra: readonly ReturnType<typeof column>[], target?: string) => ({
  schema: 'public',
  name,
  kind: 'table',
  columns: [column('id'), ...extra],
  primaryKey: ['id'],
  unique: [],
  foreignKeys:
    target === undefined
      ? []
      : [{ columns: ['parcel_id'], references: { table: target, columns: ['id'] } }],
})

const ARTIFACT = {
  formatVersion: 1,
  dialect: 'postgres',
  database: 'depot',
  source: 'catalog',
  capturedAt: '2026-01-01T00:00:00.000Z',
  tables: [
    table('parcel', [column('weighed_by', 'Who put it on the scales.')]),
    ...Array.from({ length: 40 }, (_, index) =>
      table(`parcel_scan_${String(index)}`, [column('parcel_id')], 'parcel'),
    ),
  ],
}

const SNAPSHOT = {
  id: 'snapshot-1',
  kind: 'schema',
  sourceCommit: 'abc1234',
  capturedAt: ARTIFACT.capturedAt,
  artifactVersion: 1,
  artifactSize: 2048,
  symbolCount: 0,
  tableCount: ARTIFACT.tables.length,
}

async function openSchema(page: Page, search: string): Promise<void> {
  await signInAsAdmin(page.context().request)
  await page.route('**/api/workspaces/*/reference/schema**', (route) =>
    route.fulfill({
      json: new URL(route.request().url()).pathname.endsWith('/artifact')
        ? ARTIFACT
        : { latest: SNAPSHOT, history: [SNAPSHOT] },
    }),
  )
  await page.goto(`/w/engineering/reference${search}`)
}

/** Whether all of one box's width, and its top, are inside another. */
async function isInside(inner: Locator, outer: Locator): Promise<boolean> {
  const [a, b] = await Promise.all([inner.boundingBox(), outer.boundingBox()])
  if (a === null || b === null) return false
  return a.x >= b.x && a.x + a.width <= b.x + b.width && a.y >= b.y && a.y < b.y + b.height
}

const canvasOf = (page: Page) => page.getByRole('group', { name: 'Graph of tables' })

/** At phone width the graph reads as cards until the canvas is opened. */
async function openCanvas(page: Page): Promise<void> {
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.getByRole('button', { name: 'Open canvas' }).click()
  }
}

test.describe('schema explorer', () => {
  test('keeps the table asked about in view among forty neighbours', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openSchema(page, '?view=graph&table=public.parcel')
    const canvas = canvasOf(page)
    const focus = canvas.locator('.schema-node[data-focus=true]')
    await expect.poll(() => isInside(focus, canvas)).toBe(true)
  })

  test('draws full screen on a phone, around the table asked about', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await openSchema(page, '?view=graph&table=public.parcel')
    await page.getByRole('button', { name: 'Open canvas' }).click()
    const canvas = page.getByRole('dialog').getByRole('group', { name: 'Graph of tables' })
    const focus = canvas.locator('.schema-node[data-focus=true]')
    await expect.poll(() => isInside(focus, canvas)).toBe(true)
  })

  test('lays the graph out in a worker, its lines at right angles under no table', async ({
    page,
  }) => {
    await openSchema(page, '?view=graph&table=public.parcel&hubs=show')
    await openCanvas(page)
    const lines = canvasOf(page).locator('.react-flow__edge-path')
    await expect(lines).toHaveCount(40)
    // Rows, the fallback when the worker cannot run, would put the tables side by side.
    const place = await canvasOf(page)
      .locator('.react-flow__node')
      .evaluateAll((nodes) => new Set(nodes.map((node) => node.getBoundingClientRect().x)).size)
    expect(place).toBeLessThan(5)
    const paths = await lines.evaluateAll((all) => all.map((line) => line.getAttribute('d') ?? ''))
    expect(paths.filter((path) => path.includes('C'))).toEqual([])
  })

  test('expands a table, moves it and keeps the canvas in the address', async ({ page }) => {
    await openSchema(page, '?view=graph&table=public.parcel_scan_0')
    await openCanvas(page)
    const canvas = canvasOf(page)
    // The table it joins is a hub, so its line is left out until asked for.
    await expect(canvas.locator('.schema-node')).toHaveCount(1)
    await page.getByRole('button', { name: 'Show 1 hidden hub link' }).click()
    await expect(canvas.locator('.schema-node')).toHaveCount(2)
    await canvas.getByRole('button', { name: /^Expand public\.parcel:/ }).click()
    await expect(canvas.locator('.schema-node')).toHaveCount(41)
    await expect(page).toHaveURL(/canvas=/)

    await page.reload()
    await openCanvas(page)
    await expect(canvas.locator('.schema-node')).toHaveCount(41)
  })

  test('finds a column by its description and lands on it', async ({ page }) => {
    await openSchema(page, '')
    const search = page.getByRole('combobox', { name: 'Find a table or column' })
    await search.fill('scales')
    await page.getByRole('option', { name: /parcel\.weighed_by/ }).click()

    await expect(page.getByRole('row', { name: /weighed_by/ })).toHaveAttribute(
      'data-selected',
      'true',
    )
    await expect(page.getByRole('heading', { name: 'public.parcel' })).toBeFocused()
    await expect(page).toHaveTitle('public.parcel - Reference')
  })
})
