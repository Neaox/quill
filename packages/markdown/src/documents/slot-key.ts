/**
 * A document list slot's key, the options it names, and the reader's own
 * choices on top of them (ADR-058): apart from the directive so the reading
 * bundle can read a slot without the Markdown pipeline. This module imports
 * nothing, and is what `@quill/markdown/document-list-slot` gives the web app.
 *
 * Two things decide what a list shows, and they are kept apart:
 *
 * - **The block's options** are the author's: which documents (`type`, `tag`),
 *   which columns, the starting order, how many to a page. They are in the
 *   body, so they are in the slot's key and the cached body never changes with
 *   a reader.
 * - **The reader's choices** are in the page's address (`?state=current&q=pdf`),
 *   so a filtered list is a link, works with no script, and is what the browser
 *   keeps on a reload. Only a block that asks for `filters` reads them.
 */

/** The live-block type the slot carries in `data-live-block`. */
export const DOCUMENT_LIST_BLOCK = 'documents'

/** The directive's name. */
export const DOCUMENT_LIST_DIRECTIVE_NAME = 'documents'

export const DEFAULT_DOCUMENT_LIST_LIMIT = 12

/** The most rows one page of a list draws. */
export const MAX_DOCUMENT_LIST_LIMIT = 50

/** What a column that names no front-matter key reads: the document's title, or when it last changed. */
export const DOCUMENT_LIST_FIELD_COLUMNS = ['title', 'updated'] as const

/** The columns a list shows when the block names none. */
export const DEFAULT_DOCUMENT_LIST_COLUMNS: readonly string[] = ['title', 'updated']

/** An ordering: a column's key, from the lowest or, with `descending`, the highest. */
export interface DocumentListSort {
  readonly key: string
  readonly descending: boolean
}

/** What decides the list's documents and shape, the title aside. */
export interface DocumentListQuery {
  /** The front matter's `type`, folded: `decision`. */
  readonly type: string | undefined
  /** A tag, which also finds the tags beneath it. */
  readonly tag: string | undefined
  /** Column keys in order: `title`, `updated`, or a front-matter key. */
  readonly columns: readonly string[]
  readonly sort: DocumentListSort
  /** Rows to a page. */
  readonly limit: number
  /** What one row is called, singular: `decision`. Absent, the list says "document". */
  readonly noun: string | undefined
  /** Offers the filter bar, sorting links and paging, read from the page's address. */
  readonly filters: boolean
}

export const DEFAULT_DOCUMENT_LIST_QUERY: DocumentListQuery = {
  type: undefined,
  tag: undefined,
  columns: DEFAULT_DOCUMENT_LIST_COLUMNS,
  sort: { key: 'updated', descending: true },
  limit: DEFAULT_DOCUMENT_LIST_LIMIT,
  noun: undefined,
  filters: false,
}

const KEY = /^[a-z][a-z0-9_-]{0,31}$/
const WORD = /^[a-z0-9][a-z0-9/_-]{0,63}$/
const NOUN = /^[a-z]{1,24}$/

/** A front-matter key as the index folds it, or undefined when it is not one. */
export function parseDocumentListKey(value: string): string | undefined {
  const folded = value.trim().toLowerCase()
  return KEY.test(folded) ? folded : undefined
}

/** `type` or `tag`: a folded word, with `/` for a tag's hierarchy. */
export function parseDocumentListWord(value: string): string | undefined {
  const folded = value.trim().toLowerCase()
  return WORD.test(folded) ? folded : undefined
}

export function parseDocumentListNoun(value: string): string | undefined {
  const folded = value.trim().toLowerCase()
  return NOUN.test(folded) ? folded : undefined
}

/** A comma-separated list of column keys; undefined when any is not a key or the list is empty. */
export function parseDocumentListColumns(value: string): readonly string[] | undefined {
  const keys = value.split(',').map(parseDocumentListKey)
  const kept = keys.filter((key): key is string => key !== undefined)
  if (kept.length === 0 || kept.length !== keys.length) return undefined
  return [...new Set(kept)]
}

/** `-decided` is the highest first; `decided` the lowest. */
export function parseDocumentListSort(value: string): DocumentListSort | undefined {
  const descending = value.startsWith('-')
  const key = parseDocumentListKey(descending ? value.slice(1) : value)
  return key === undefined ? undefined : { key, descending }
}

export function formatDocumentListSort(sort: DocumentListSort): string {
  return `${sort.descending ? '-' : ''}${sort.key}`
}

/** A page size as a whole number from 1 to {@link MAX_DOCUMENT_LIST_LIMIT}. */
export function parseDocumentListLimit(value: string): number | undefined {
  if (!/^\d{1,3}$/.test(value)) return undefined
  const limit = Number(value)
  return limit >= 1 && limit <= MAX_DOCUMENT_LIST_LIMIT ? limit : undefined
}

/**
 * The slot's key (ADR-032): the block type and the options that decide the
 * list, in a fixed order, so two blocks asking the same question share it.
 */
export function documentListSlotKey(query: DocumentListQuery): string {
  return [
    `${DOCUMENT_LIST_BLOCK}?columns=${query.columns.join(',')}&sort=${formatDocumentListSort(query.sort)}&limit=${String(query.limit)}`,
    ...(query.type === undefined ? [] : [`type=${query.type}`]),
    ...(query.tag === undefined ? [] : [`tag=${query.tag}`]),
    ...(query.noun === undefined ? [] : [`noun=${query.noun}`]),
    ...(query.filters ? ['filters'] : []),
  ].join('&')
}

/** The options a slot key names, or undefined when it names none. */
export function parseDocumentListSlotKey(key: string): DocumentListQuery | undefined {
  const prefix = `${DOCUMENT_LIST_BLOCK}?`
  if (!key.startsWith(prefix)) return undefined
  const found = new Map<string, string>()
  let filters = false
  for (const part of key.slice(prefix.length).split('&')) {
    if (part === 'filters') filters = true
    else {
      const at = part.indexOf('=')
      if (at > 0) found.set(part.slice(0, at), part.slice(at + 1))
    }
  }
  const columns = parseDocumentListColumns(found.get('columns') ?? '')
  const sort = parseDocumentListSort(found.get('sort') ?? '')
  const limit = parseDocumentListLimit(found.get('limit') ?? '')
  if (columns === undefined || sort === undefined || limit === undefined) return undefined
  const type = optional(found.get('type'), parseDocumentListWord)
  const tag = optional(found.get('tag'), parseDocumentListWord)
  const noun = optional(found.get('noun'), parseDocumentListNoun)
  if (type === null || tag === null || noun === null) return undefined
  const query: DocumentListQuery = { type, tag, columns, sort, limit, noun, filters }
  return documentListSlotKey(query) === key ? query : undefined
}

/** Absent is undefined; present and unreadable is null. */
function optional<T>(value: string | undefined, parse: (value: string) => T | undefined) {
  if (value === undefined) return undefined
  return parse(value) ?? null
}

/** Exactly the keys a slot can carry, for the sanitiser's grant. */
export const DOCUMENT_LIST_SLOT_KEY = new RegExp(
  String.raw`^documents\?columns=[a-z][a-z0-9_-]{0,31}(?:,[a-z][a-z0-9_-]{0,31})*&sort=-?[a-z][a-z0-9_-]{0,31}&limit=\d{1,2}(?:&type=[a-z0-9][a-z0-9/_-]{0,63})?(?:&tag=[a-z0-9][a-z0-9/_-]{0,63})?(?:&noun=[a-z]{1,24})?(?:&filters)?$`,
)

// ---------------------------------------------------------------------------
// The reader's choices
// ---------------------------------------------------------------------------

/** How far back a "decided" filter reaches; `year` is the calendar year so far. */
export const DOCUMENT_LIST_PERIODS = ['7d', '30d', '90d', 'year'] as const

export type DocumentListPeriod = (typeof DOCUMENT_LIST_PERIODS)[number]

/** The words a period is offered in. */
export const DOCUMENT_LIST_PERIOD_LABELS: Readonly<Record<DocumentListPeriod, string>> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  year: 'This year',
}

/** What the reader chose in the page's address: every field optional, none trusted. */
export interface DocumentListViewer {
  /** A word of the title, or of the number. */
  readonly text: string | undefined
  readonly state: string | undefined
  readonly area: string | undefined
  readonly decided: DocumentListPeriod | undefined
  readonly sort: DocumentListSort | undefined
  /** Opaque: what a page said comes next, or before. */
  readonly after: string | undefined
  readonly before: string | undefined
}

export const NO_VIEWER: DocumentListViewer = {
  text: undefined,
  state: undefined,
  area: undefined,
  decided: undefined,
  sort: undefined,
  after: undefined,
  before: undefined,
}

export const MAX_DOCUMENT_LIST_TEXT = 100

const CURSOR = /^[A-Za-z0-9_-]{1,512}$/

function isPeriod(value: string | null): value is DocumentListPeriod {
  return value !== null && (DOCUMENT_LIST_PERIODS as readonly string[]).includes(value)
}

/**
 * The choices in a page's address, read the way a server and the browser both
 * must: a value that is not what it should be is a choice not made. A
 * parameter that is there but empty (`?area=`, which is what "Any area" sends)
 * is no choice either.
 */
export function parseDocumentListViewer(params: {
  get(name: string): string | null
}): DocumentListViewer {
  const text = (params.get('q') ?? '').trim().slice(0, MAX_DOCUMENT_LIST_TEXT)
  const decided = params.get('decided')
  const cursor = (name: string) => {
    const value = params.get(name)
    return value !== null && CURSOR.test(value) ? value : undefined
  }
  const sort = params.get('sort')
  const after = cursor('after')
  return {
    text: text === '' ? undefined : text,
    state: parseDocumentListWord(params.get('state') ?? ''),
    area: parseDocumentListWord(params.get('area') ?? ''),
    decided: isPeriod(decided) ? decided : undefined,
    sort: sort === null ? undefined : parseDocumentListSort(sort),
    after,
    // One direction at a time: a link never carries both.
    before: after === undefined ? cursor('before') : undefined,
  }
}

/**
 * The page's address as the reader's choices, for a link: only what is set,
 * in a fixed order, so the same choices are the same link. A change to any
 * choice but the cursor goes back to the first page.
 */
export function documentListViewerQuery(viewer: DocumentListViewer): string {
  const params = new URLSearchParams()
  if (viewer.text !== undefined) params.set('q', viewer.text)
  if (viewer.state !== undefined) params.set('state', viewer.state)
  if (viewer.area !== undefined) params.set('area', viewer.area)
  if (viewer.decided !== undefined) params.set('decided', viewer.decided)
  if (viewer.sort !== undefined) params.set('sort', formatDocumentListSort(viewer.sort))
  if (viewer.after !== undefined) params.set('after', viewer.after)
  if (viewer.before !== undefined) params.set('before', viewer.before)
  const written = params.toString()
  return written === '' ? '' : `?${written}`
}

/** True when the reader has narrowed the list. */
export function isFiltered(viewer: DocumentListViewer): boolean {
  return (
    viewer.text !== undefined ||
    viewer.state !== undefined ||
    viewer.area !== undefined ||
    viewer.decided !== undefined
  )
}
