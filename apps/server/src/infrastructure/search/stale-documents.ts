import { and, asc, gt, lt } from 'drizzle-orm'

import type { DocumentId } from '@quill/domain'

import { documentSearch } from '../db/schema.ts'
import type { DrizzleClient } from '../db/types.ts'

/**
 * The index rows written by an older projection than this build's (ADR-010,
 * amendment of 2026-12-14): what `reindexStale` walks.
 *
 * Read by keyset on the primary key, so a page costs the same however far
 * the walk has got, and it holds at most one page of ids, never a tenant's.
 */
export interface StaleDocuments {
  /** Up to `limit` ids whose `index_version` is below `version`, in id order, after `after`. */
  page(options: {
    readonly version: number
    readonly after: DocumentId | null
    readonly limit: number
  }): Promise<readonly DocumentId[]>
}

export function createStaleDocuments(db: DrizzleClient): StaleDocuments {
  return {
    async page({ version, after, limit }) {
      const rows = await db
        .select({ documentId: documentSearch.documentId })
        .from(documentSearch)
        .where(
          and(
            lt(documentSearch.indexVersion, version),
            after === null ? undefined : gt(documentSearch.documentId, after),
          ),
        )
        .orderBy(asc(documentSearch.documentId))
        .limit(limit)
      return rows.map((row) => row.documentId as DocumentId)
    },
  }
}
