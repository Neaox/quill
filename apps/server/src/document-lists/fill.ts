import { listDocuments } from '@quill/application'
import type { DocumentListDependencies, VisibilityFilter } from '@quill/application'
import type { CollectionId, DocumentId, WorkspaceId } from '@quill/domain'
import { documentListQueries, documentListSlotKey, fillDocumentListSlots } from '@quill/markdown'
import type { DocumentListing, DocumentListViewer } from '@quill/markdown'

export interface DocumentListScope {
  readonly workspaceId: WorkspaceId
  /** A public site lists only its own collection. */
  readonly collectionId?: CollectionId | undefined
  /** Who the lists are for; the index applies it inside its query (ADR-012). */
  readonly filter: VisibilityFilter
  /** Where this surface reads a document; none for one it cannot link to. */
  readonly hrefOf: (id: DocumentId) => string | undefined
}

export interface FillDocumentListsInput extends Omit<DocumentListScope, 'hrefOf'> {
  /**
   * Where each page of the surface lives, as read when the request began. A
   * document that arrived since is not in it, and is left out of the list
   * rather than linked to an address the page was not drawn with.
   */
  readonly pathById: ReadonlyMap<DocumentId, string>
  /** The address a path has on this surface. */
  readonly hrefOfPath: (path: string) => string
  /** The cached body (ADR-031), with its slots. */
  readonly html: string
  readonly viewer: DocumentListViewer
}

/** One block's list for this reader, in the template's terms (ADR-058). */
export async function documentListing(
  deps: DocumentListDependencies,
  scope: DocumentListScope,
  query: ReturnType<typeof documentListQueries>[number],
  viewer: DocumentListViewer,
): Promise<DocumentListing> {
  const answer = await listDocuments(deps, {
    workspaceId: scope.workspaceId,
    collectionId: scope.collectionId,
    filter: scope.filter,
    options: {
      type: query.type,
      tag: query.tag,
      columns: query.columns,
      sort: query.sort,
      limit: query.limit,
      filters: query.filters,
    },
    choices: viewer,
  })
  return {
    rows: answer.rows.flatMap((row) => {
      const href = scope.hrefOf(row.documentId)
      return href === undefined
        ? []
        : [
            {
              id: row.documentId,
              title: row.title,
              href,
              properties: row.properties,
              updated: row.updatedAt.toISOString(),
            },
          ]
    }),
    matched: answer.matched,
    total: answer.total,
    first: answer.first,
    next: answer.next,
    previous: answer.previous,
    states: answer.states,
    areas: answer.areas,
    today: answer.today,
  }
}

/**
 * A body with its document list slots filled, for a page assembled on the
 * server (ADR-032, ADR-058): the public site. Each distinct block is asked
 * once and a body with no slot costs nothing. A page that holds a list depends
 * on the reader's address, so the caller does not cache it.
 */
export async function fillDocumentLists(
  deps: DocumentListDependencies,
  input: FillDocumentListsInput,
): Promise<string> {
  const queries = documentListQueries(input.html)
  if (queries.length === 0) return input.html
  const scope: DocumentListScope = {
    ...input,
    hrefOf: (id) => {
      const path = input.pathById.get(id)
      return path === undefined ? undefined : input.hrefOfPath(path)
    },
  }
  const listed = await Promise.all(
    queries.map((query) => documentListing(deps, scope, query, input.viewer)),
  )
  const answers = new Map(queries.map((query, at) => [documentListSlotKey(query), listed[at]]))
  return fillDocumentListSlots(
    input.html,
    input.viewer,
    /* v8 ignore next -- every query was answered above. */
    (query) =>
      answers.get(documentListSlotKey(query)) ?? {
        rows: [],
        matched: 0,
        total: 0,
        first: 0,
        next: undefined,
        previous: undefined,
        states: [],
        areas: [],
        today: '',
      },
  )
}
