import type { CollectionId, DocumentId, WorkspaceId } from '@quill/domain'

import type { DocumentListPage, SearchIndex, VisibilityFilter } from '../ports/search-index.ts'
import type { Clock } from '../ports/system.ts'

/**
 * A `::documents` list for one reader (ADR-058): the block's options, the
 * reader's choices from the page's address, and the day, turned into one
 * `SearchIndex.list` question.
 *
 * The block is a slot (ADR-032), filled per request, because the rows depend on
 * other documents and on who is reading. The permission filter is the caller's
 * `VisibilityFilter` handed to the index, which applies it inside its query, so
 * no title, total or count here can name a document the reader may not open.
 * Nothing is kept between requests.
 */

export interface DocumentListOptions {
  readonly type: string | undefined
  readonly tag: string | undefined
  readonly columns: readonly string[]
  readonly sort: { readonly key: string; readonly descending: boolean }
  readonly limit: number
  /** Whether the reader's choices apply: only a block that offers a filter bar reads them. */
  readonly filters: boolean
}

export type DocumentListPeriod = '7d' | '30d' | '90d' | 'year'

/** What the reader chose; every field optional and already well formed. */
export interface DocumentListChoices {
  readonly text?: string | undefined
  readonly state?: string | undefined
  readonly area?: string | undefined
  readonly decided?: DocumentListPeriod | undefined
  readonly sort?: { readonly key: string; readonly descending: boolean } | undefined
  readonly after?: string | undefined
  readonly before?: string | undefined
}

export interface DocumentListDependencies {
  readonly searchIndex: SearchIndex
  readonly clock: Clock
}

export interface ListDocumentsCommand {
  readonly workspaceId: WorkspaceId
  /** A public site lists only its own collection. */
  readonly collectionId?: CollectionId | undefined
  readonly filter: VisibilityFilter
  readonly options: DocumentListOptions
  readonly choices: DocumentListChoices
}

export interface DocumentListAnswer {
  readonly rows: readonly {
    readonly documentId: DocumentId
    readonly title: string
    readonly updatedAt: Date
    readonly properties: Readonly<Record<string, readonly string[]>>
  }[]
  readonly matched: number
  readonly total: number
  readonly first: number
  readonly next: string | undefined
  readonly previous: string | undefined
  readonly states: DocumentListPage['facets'][string]
  readonly areas: DocumentListPage['facets'][string]
  /** Today as `YYYY-MM-DD`, in UTC. */
  readonly today: string
}

/** The columns that are the document's own and not front matter. */
const FIELD_COLUMNS = new Set(['title', 'updated'])

/** The front-matter keys the list reads by name: its state, its area, its number, its date, its replacement. */
const STATE = 'state'
const AREA = 'area'
const NUMBER = 'number'
const DECIDED = 'decided'
const REPLACED_BY = 'replacedby'

function dayOf(now: Date): string {
  return now.toISOString().slice(0, 10)
}

/** The first day a period reaches back to. */
export function periodStart(period: DocumentListPeriod, today: string): string {
  if (period === 'year') return `${today.slice(0, 4)}-01-01`
  const days = Number.parseInt(period, 10)
  const from = new Date(`${today}T00:00:00.000Z`)
  from.setUTCDate(from.getUTCDate() - days)
  return dayOf(from)
}

export async function listDocuments(
  deps: DocumentListDependencies,
  command: ListDocumentsCommand,
): Promise<DocumentListAnswer> {
  const { options } = command
  const today = dayOf(deps.clock.now())
  const choices = options.filters ? command.choices : {}
  const propertyColumns = options.columns.filter((column) => !FIELD_COLUMNS.has(column))
  const has = (column: string) => options.columns.includes(column)
  const sortable = new Set([...FIELD_COLUMNS, ...propertyColumns])
  const sort =
    choices.sort !== undefined && sortable.has(choices.sort.key) ? choices.sort : options.sort

  const page = await deps.searchIndex.list(
    {
      workspaceId: command.workspaceId,
      ...(command.collectionId === undefined ? {} : { collectionId: command.collectionId }),
      ...(options.type === undefined ? {} : { type: options.type }),
      ...(options.tag === undefined ? {} : { tag: options.tag }),
      ...(choices.text === undefined ? {} : { text: choices.text }),
      textProperties: has(NUMBER) ? [NUMBER] : [],
      where: {
        ...(choices.state === undefined || !has(STATE) ? {} : { [STATE]: choices.state }),
        ...(choices.area === undefined || !has(AREA) ? {} : { [AREA]: choices.area }),
      },
      ...(choices.decided === undefined || !has(DECIDED)
        ? {}
        : { since: { key: DECIDED, from: periodStart(choices.decided, today) } }),
      sort,
      columns: has(STATE) ? [...propertyColumns, REPLACED_BY] : propertyColumns,
      facets: [...(has(STATE) ? [STATE] : []), ...(has(AREA) ? [AREA] : [])],
      limit: options.limit,
      ...(choices.after === undefined ? {} : { after: choices.after }),
      ...(choices.before === undefined || choices.after !== undefined
        ? {}
        : { before: choices.before }),
    },
    command.filter,
  )
  return {
    rows: page.rows,
    matched: page.matched,
    total: page.total,
    first: page.first,
    next: page.next,
    previous: page.previous,
    states: page.facets[STATE] ?? [],
    areas: page.facets[AREA] ?? [],
    today,
  }
}
