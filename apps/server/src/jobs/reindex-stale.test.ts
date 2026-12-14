import type { DocumentId } from '@quill/domain'
import { describe, expect, it } from 'vitest'

import type { StaleDocuments } from '../infrastructure/search/stale-documents.ts'
import {
  REINDEX_STALE_CHUNK,
  REINDEX_STALE_INTERVAL_MS,
  createReindexStaleJob,
  reindexStale,
} from './reindex-stale.ts'

const id = (n: number) => `doc-${String(n).padStart(3, '0')}` as DocumentId

/** An index of `{ id, version }` rows that `reindexOne` raises to `to`, read by keyset like the real one. */
function index(versions: readonly number[], to = 5) {
  const rows = new Map(versions.map((version, n) => [id(n), version]))
  const pages: { after: DocumentId | null; limit: number }[] = []
  const stale: StaleDocuments = {
    page({ version, after, limit }) {
      pages.push({ after, limit })
      return Promise.resolve(
        [...rows]
          .filter(([key, value]) => value < version && (after === null || key > after))
          .map(([key]) => key)
          .slice(0, limit),
      )
    },
  }
  const reindexed: DocumentId[] = []
  return {
    rows,
    pages,
    reindexed,
    stale,
    reindexOne(documentId: DocumentId) {
      reindexed.push(documentId)
      rows.set(documentId, to)
      return Promise.resolve()
    },
  }
}

describe('reindexStale', () => {
  it('rebuilds a row below the version and leaves a current one alone', async () => {
    const fake = index([4, 5, 1, 5], 5)

    const outcome = await reindexStale({ ...fake, version: 5 })

    expect(fake.reindexed).toEqual([id(0), id(2)])
    expect(outcome).toEqual({ rebuilt: 2, failed: 0 })
    expect([...fake.rows.values()]).toEqual([5, 5, 5, 5])
  })

  it('reads a page at a time, from where the last one ended', async () => {
    const fake = index([1, 1, 1, 1, 1], 5)

    const outcome = await reindexStale({ ...fake, version: 5, chunk: 2 })

    expect(outcome.rebuilt).toBe(5)
    expect(fake.pages).toEqual([
      { after: null, limit: 2 },
      { after: id(1), limit: 2 },
      { after: id(3), limit: 2 },
      { after: id(4), limit: 2 },
    ])
  })

  it('pages by the default chunk and this build’s version when told neither', async () => {
    const fake = index([5])

    await reindexStale(fake)

    expect(fake.pages).toEqual([{ after: null, limit: REINDEX_STALE_CHUNK }])
    expect(fake.reindexed).toEqual([])
  })

  it('moves past a document that fails, reports it, and rebuilds the rest', async () => {
    const fake = index([1, 1, 1], 5)
    const failures: [DocumentId, unknown][] = []
    const swept: unknown[] = []
    const boom = new Error('content store unreadable')

    const outcome = await reindexStale({
      ...fake,
      version: 5,
      chunk: 1,
      async reindexOne(documentId) {
        if (documentId === id(1)) throw boom
        await fake.reindexOne(documentId)
      },
      onFailure: (documentId, error) => failures.push([documentId, error]),
      onSwept: (result) => swept.push(result),
    })

    expect(outcome).toEqual({ rebuilt: 2, failed: 1 })
    expect(failures).toEqual([[id(1), boom]])
    expect(swept).toEqual([{ rebuilt: 2, failed: 1 }])
    expect(fake.rows.get(id(1))).toBe(1)
  })

  it('says nothing when nothing was behind', async () => {
    const swept: unknown[] = []

    await reindexStale({ ...index([5, 5]), version: 5, onSwept: (result) => swept.push(result) })

    expect(swept).toEqual([])
  })

  it('works without being told of outcomes or failures', async () => {
    const fake = index([1], 5)

    const outcome = await reindexStale({
      ...fake,
      version: 5,
      reindexOne: () => Promise.reject(new Error('no')),
    })

    expect(outcome).toEqual({ rebuilt: 0, failed: 1 })
  })
})

describe('createReindexStaleJob', () => {
  it('is named, and runs the sweep', async () => {
    const fake = index([1], 5)
    const job = createReindexStaleJob({ ...fake, version: 5 })

    await job.run(new Date())

    expect(job.name).toBe('reindex-stale')
    expect(job.intervalMs).toBe(REINDEX_STALE_INTERVAL_MS)
    expect(fake.reindexed).toEqual([id(0)])
  })

  it('skips a run that arrives while one is walking, and runs again after it', async () => {
    const fake = index([1], 5)
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const job = createReindexStaleJob({
      ...fake,
      version: 5,
      async reindexOne(documentId) {
        await gate
        await fake.reindexOne(documentId)
      },
    })

    const first = job.run(new Date())
    await job.run(new Date())
    expect(fake.pages).toHaveLength(1)
    release()
    await first
    await job.run(new Date())

    expect(fake.reindexed).toEqual([id(0)])
    expect(fake.pages.length).toBeGreaterThan(1)
  })

  it('can run again after a sweep that threw', async () => {
    const calls: number[] = []
    const job = createReindexStaleJob({
      stale: {
        page() {
          calls.push(calls.length)
          return calls.length === 1 ? Promise.reject(new Error('db down')) : Promise.resolve([])
        },
      },
      reindexOne: () => Promise.resolve(),
    })

    await expect(job.run(new Date())).rejects.toThrow('db down')
    await job.run(new Date())

    expect(calls).toHaveLength(2)
  })
})
