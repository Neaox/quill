import type { DocumentId, DocumentStatus, LifecycleState, WorkspaceId } from '@quill/domain'

import type { Snippet } from '../snippet/snippet.ts'

/** One matching document, with its snippet built and ready to render. */
export interface SearchServiceHit {
  readonly documentId: DocumentId
  readonly workspaceId: WorkspaceId
  readonly title: string
  readonly snippet: Snippet
  /** The tags the document was indexed with, folded to lower case, in the order they were written. */
  readonly tags: readonly string[]
  /**
   * The other name the query found this document by, when its title holds
   * none of the words searched for (`also-called.ts`); null otherwise.
   */
  readonly alsoCalled: string | null
  /** The status the index holds (`archived` is what a search leaves out). */
  readonly status?: DocumentStatus | undefined
  /** The author's lifecycle, when the page says one. */
  readonly lifecycle?: LifecycleState | undefined
  /** For a deprecated page, the reference to what replaced it and the day, `YYYY-MM-DD`: each when it says. */
  readonly supersededBy?: string | undefined
  readonly supersededOn?: string | undefined
  readonly score: number
}

/** One other workspace's matches, offered as a group of suggestions. */
export interface WorkspaceHits {
  readonly workspaceId: WorkspaceId
  readonly hits: readonly SearchServiceHit[]
}

/**
 * The shape `SearchService.search` returns (quill-plan.md §15): matches in
 * the request's current workspace first, then every other matching
 * workspace as its own grouped, relevance-ordered suggestion list — never
 * one flat list a reader has to sort out by workspace themselves. `current`
 * is empty when the request carries no `currentWorkspaceId`.
 */
export interface SearchServiceResults {
  readonly current: readonly SearchServiceHit[]
  readonly elsewhere: readonly WorkspaceHits[]
  readonly nextCursor?: string
}
