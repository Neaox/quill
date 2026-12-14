import { INDEXABLE_DOCUMENT_VERSION } from '@quill/search'
import type { DocumentId } from '@quill/domain'

import type { StaleDocuments } from '../infrastructure/search/stale-documents.ts'
import type { ScheduledJob } from './job-runner.ts'

/**
 * Rebuilding the index rows an older projection wrote, without anyone
 * running `quill reindex` (ADR-010, amendment of 2026-12-14).
 *
 * A build that raises `INDEXABLE_DOCUMENT_VERSION` adds something to a row
 * (a column, a property, a filter's input), and a document published before
 * it has none of it until it is published again. This finds those rows by
 * their `index_version` and runs each through the `indexDocument` that
 * `quill reindex` and the publish consumer run, so the rebuilt row is the one
 * a publish would have written.
 *
 * - **Level-triggered.** The question each run asks is "which rows are below
 *   this build's version?", so it needs no event and no record of what was
 *   done: a run that is stopped halfway, or a deploy in the middle, is
 *   finished by the next.
 * - **O(chunk).** The ids are read a page at a time by keyset, and each page
 *   is finished before the next is read.
 * - **One at a time.** Like `quill reindex`, so a sweep never crowds the
 *   pool a reader's request needs.
 * - **One failure is one failure.** A document that cannot be indexed is
 *   counted and left for the next run; the walk moves past it, which is also
 *   why it cannot loop on it.
 * - **Nothing to do is one query.** Once every row is current a run reads one
 *   empty page.
 */

export const REINDEX_STALE_CHUNK = 100

/** Every ten minutes: cheap when current, and a failed document is retried at that pace. */
export const REINDEX_STALE_INTERVAL_MS = 10 * 60 * 1000

export interface ReindexStaleDependencies {
  readonly stale: StaleDocuments
  /** Rebuilds one document's row: `indexDocument` bound to the stores. */
  readonly reindexOne: (documentId: DocumentId) => Promise<unknown>
  /** The projection version a row must be at; this build's unless a test says otherwise. */
  readonly version?: number | undefined
  readonly chunk?: number | undefined
  /** Told the outcome of a run that found something to do; never of one that did not. */
  readonly onSwept?: ((outcome: ReindexStaleOutcome) => void) | undefined
  /** Told of a document that could not be rebuilt. */
  readonly onFailure?: ((documentId: DocumentId, error: unknown) => void) | undefined
}

export interface ReindexStaleOutcome {
  readonly rebuilt: number
  readonly failed: number
}

export async function reindexStale(deps: ReindexStaleDependencies): Promise<ReindexStaleOutcome> {
  const version = deps.version ?? INDEXABLE_DOCUMENT_VERSION
  const limit = deps.chunk ?? REINDEX_STALE_CHUNK
  let after: DocumentId | null = null
  let rebuilt = 0
  let failed = 0

  for (;;) {
    // oxlint-disable-next-line quill/no-independent-await-in-loop -- the next page starts after the last id of this one
    const ids = await deps.stale.page({ version, after, limit })
    if (ids.length === 0) break

    for (const documentId of ids) {
      try {
        // oxlint-disable-next-line quill/no-independent-await-in-loop -- one at a time, so a sweep never crowds the pool
        await deps.reindexOne(documentId)
        rebuilt += 1
      } catch (error) {
        failed += 1
        deps.onFailure?.(documentId, error)
      }
      after = documentId
    }
  }

  const outcome = { rebuilt, failed }
  if (rebuilt + failed > 0) deps.onSwept?.(outcome)
  return outcome
}

/**
 * The sweep as a scheduled job, which also runs at boot (`main.ts`) so a
 * deploy that raised the version starts catching up at once. A run that
 * arrives while another is walking is skipped: the walk in progress covers it.
 */
export function createReindexStaleJob(deps: ReindexStaleDependencies): ScheduledJob {
  let running = false
  return {
    name: 'reindex-stale',
    intervalMs: REINDEX_STALE_INTERVAL_MS,
    async run(): Promise<void> {
      if (running) return
      running = true
      try {
        await reindexStale(deps)
      } finally {
        running = false
      }
    },
  }
}
