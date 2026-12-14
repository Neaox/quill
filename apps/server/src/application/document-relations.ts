import { readPublished } from '@quill/application'
import type { Authorizer, DocumentRow, Replacement } from '@quill/application'
import { documentFacts } from '@quill/domain'
import type { DocumentId } from '@quill/domain'
import {
  expandTagPaths,
  filter,
  normaliseTag,
  serializeQuery,
  shareVisibility,
  visibilityFilter,
} from '@quill/search'

import type { AppDependencies } from '../dependencies.ts'
import { readableDocuments } from './references.ts'

/**
 * What a reader is offered beside a page, for the reader asking (ADR-031,
 * "Backlinks and related documents"; `docs/design/chrome.md`).
 *
 * Both lists are per request and per reader, because both depend on what the
 * reader may open (ADR-012): a page they may not open is neither named, nor
 * counted, nor hinted at by a gap (ADR-046).
 */
export interface DocumentRelations {
  /** The pages whose published bodies link here, by title, at most {@link MAX_REFERENCED_BY}. */
  readonly referencedBy: readonly RelatedPage[]
  /** The pages sharing the most tags, at most {@link RELATED_LIMIT}. */
  readonly related: readonly RelatedPage[]
}

export interface RelatedPage extends Replacement {
  readonly documentId: DocumentId
}

/** More references than a page is read with; the rest are a search away. */
export const MAX_REFERENCED_BY = 200
/** How many related pages a page offers. */
export const RELATED_LIMIT = 5
/** A page tagged with more than this is related by its first few, as the ones it lists first. */
const MAX_TAGS_ASKED = 8
/** Pages read per tag: enough to rank by shared tags, bounded however common the tag is. */
const PER_TAG = 50

export async function documentRelations(
  deps: AppDependencies,
  authorizer: Authorizer,
  document: DocumentRow,
): Promise<DocumentRelations> {
  const [referencedBy, related] = await Promise.all([
    referencingPages(deps, authorizer, document),
    relatedPages(deps, authorizer, document),
  ])
  return { referencedBy, related }
}

/**
 * The pages that link here, from the link index: published heads only, which
 * is what a reader can follow. The page itself and archived pages are left
 * out, because neither is somewhere to go from here. The reader's permission is
 * asked of every source before its title is read, so the count is of what they
 * may open.
 */
async function referencingPages(
  deps: AppDependencies,
  authorizer: Authorizer,
  document: DocumentRow,
): Promise<readonly RelatedPage[]> {
  const sources = (await deps.uow.repos.documentLinks.listSourcesTargeting(document.id)).filter(
    (id) => id !== document.id,
  )
  if (sources.length === 0) return []
  const rows = await deps.uow.repos.documents.listByIds(sources)
  const live = rows.filter((row) => row.status !== 'archived')
  const readable = await readableDocuments(
    deps,
    authorizer,
    live.map((row) => row.id),
  )
  return live
    .flatMap((row) => {
      const found = readable.get(row.id)
      return found === undefined ? [] : [{ documentId: row.id, ...found }]
    })
    .toSorted((left, right) => left.title.localeCompare(right.title, 'en'))
    .slice(0, MAX_REFERENCED_BY)
}

/**
 * The pages in this workspace that share the most tags with this one: each
 * tag is one search through the same permission-filtered path a search page
 * takes, and a page is ranked by how many of this page's tags it carries (a
 * tag counts when the other page carries it or one beneath it). Archived pages
 * are left out by the search, and deprecated ones here: neither is a page to
 * recommend.
 */
async function relatedPages(
  deps: AppDependencies,
  authorizer: Authorizer,
  document: DocumentRow,
): Promise<readonly RelatedPage[]> {
  const published = await readPublished(deps, { documentId: document.id })
  if (published.kind !== 'found') return []
  const tags = [
    ...new Set(documentFacts(published.frontMatter).tags.flatMap((tag) => normaliseTag(tag) ?? [])),
  ].slice(0, MAX_TAGS_ASKED)
  if (tags.length === 0) return []

  const searchFilter = visibilityFilter([document.workspaceId], await authorizer.identities())
  const visibility = shareVisibility(searchFilter)
  const answers = await Promise.all(
    tags.map((tag) =>
      deps.search.search({
        queryText: serializeQuery({ clauses: [filter('tag', tag)] }),
        filter: searchFilter,
        visibility,
        currentWorkspaceId: document.workspaceId,
        limit: PER_TAG,
      }),
    ),
  )

  const wanted = new Set(tags)
  const shared = new Map<DocumentId, { title: string; count: number }>()
  for (const answer of answers) {
    /* v8 ignore next -- the query is built from a normalised tag, which always parses. */
    if (!answer.ok) continue
    for (const hit of answer.value.current) {
      if (hit.documentId === document.id || hit.lifecycle === 'deprecated') continue
      if (shared.has(hit.documentId)) continue
      const count = expandTagPaths(hit.tags).filter((tag) => wanted.has(tag)).length
      shared.set(hit.documentId, { title: hit.title, count })
    }
  }

  const ranked = [...shared]
    .toSorted(
      ([, left], [, right]) =>
        right.count - left.count || left.title.localeCompare(right.title, 'en'),
    )
    .slice(0, RELATED_LIMIT)
  const readable = await readableDocuments(
    deps,
    authorizer,
    ranked.map(([id]) => id),
  )
  return ranked.flatMap(([id]) => {
    const found = readable.get(id)
    /* v8 ignore next -- the search already left out every page this reader may not open, and the
       authorizer answers the same question from the same grants, so the two cannot disagree. */
    return found === undefined ? [] : [{ documentId: id, ...found }]
  })
}
