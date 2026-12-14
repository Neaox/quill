import rehypeStringify from 'rehype-stringify'
import { fromHtml } from 'hast-util-from-html'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import type { Element, ElementContent, Properties, Root as HastRoot } from 'hast'

import type { DocumentListBlock } from './documents.ts'
import type { DocumentListQuery, DocumentListSort, DocumentListViewer } from './slot-key.ts'
import {
  DOCUMENT_LIST_BLOCK,
  DOCUMENT_LIST_PERIOD_LABELS,
  DOCUMENT_LIST_PERIODS,
  documentListSlotKey,
  documentListViewerQuery,
  formatDocumentListSort,
  isFiltered,
  parseDocumentListSlotKey,
} from './slot-key.ts'

/**
 * How a document list is drawn (ADR-058): one template, shared by the app, the
 * public site and export (AGENTS.md rule 16).
 *
 * The body holds a slot, a `section` carrying the block type and its key with a
 * fallback line. The page fills it with a summary, a filter bar and a table:
 *
 * - The **filter bar** is a `GET` form, so it works with no script: the reader's
 *   choices are in the page's address. State tabs are links, not buttons, for
 *   the same reason, and the current one is `aria-current`.
 * - The **table** has a caption, `th` with `scope`, and each sortable column's
 *   header holds a link; `aria-sort` says which one orders the rows. A state is
 *   a word with an icon, never a colour alone.
 * - The **pager** says which rows are shown, and links to the page before and
 *   the page after.
 */

function element(tagName: string, properties: Properties, children: ElementContent[]): Element {
  return { type: 'element', tagName, properties, children }
}

function text(value: string): ElementContent {
  return { type: 'text', value }
}

function icon(paths: readonly string[]): Element {
  return element(
    'svg',
    {
      ariaHidden: 'true',
      width: '14',
      height: '14',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: '1.75',
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    },
    paths.map((d) => element('path', { d }, [])),
  )
}

const CIRCLE_CHECK = ['M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z', 'm16 9-5.5 5.5L8 12']
const DASHED_CIRCLE = [
  'M10.1 2.182a10 10 0 0 1 3.8 0',
  'M13.9 21.818a10 10 0 0 1-3.8 0',
  'M17.609 3.721a10 10 0 0 1 2.69 2.7',
  'M2.182 13.9a10 10 0 0 1 0-3.8',
  'M20.279 17.609a10 10 0 0 1-2.7 2.69',
  'M21.818 10.1a10 10 0 0 1 0 3.8',
  'M3.721 6.391a10 10 0 0 1 2.7-2.69',
  'M6.391 20.279a10 10 0 0 1-2.69-2.7',
]
const HISTORY = ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2']
const ARCHIVE = ['M2 4h20v5H2z', 'M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9', 'M10 13h4']
const SORT = ['m7 15 5 5 5-5', 'm7 9 5-5 5 5']
const SORT_UP = ['m7 9 5-5 5 5']
const SORT_DOWN = ['m7 15 5 5 5-5']

/** A state as the design draws it: tone and icon beside the word, so colour is never alone. */
const STATES: Readonly<
  Record<string, { readonly tone: string; readonly glyph: readonly string[] }>
> = {
  current: { tone: 'success', glyph: CIRCLE_CHECK },
  proposed: { tone: 'accent', glyph: DASHED_CIRCLE },
  superseded: { tone: 'warning', glyph: HISTORY },
  archived: { tone: 'neutral', glyph: ARCHIVE },
}

/** The states a list offers first, in this order; any other state follows alphabetically. */
export const DOCUMENT_LIST_STATE_ORDER: readonly string[] = Object.keys(STATES)

export const DOCUMENT_LIST_FALLBACK = 'The matching documents are listed here.'

export const DOCUMENT_LIST_UNAVAILABLE = 'The documents could not be loaded.'

/** One row, as the page assembling the list found it. */
export interface DocumentListRow {
  readonly id: string
  readonly title: string
  /** Where the document is read, in the surface's own addresses. */
  readonly href: string
  /** Front-matter values, folded as the index holds them. */
  readonly properties: Readonly<Record<string, readonly string[]>>
  /** When it last changed, as an ISO timestamp. */
  readonly updated: string
}

export interface DocumentListCount {
  readonly value: string
  readonly count: number
}

/** A slot's answer: this reader's page of the list, and what the filter bar offers. */
export interface DocumentListing {
  readonly rows: readonly DocumentListRow[]
  /** How many documents the reader's filters match. */
  readonly matched: number
  /** How many the block lists before the reader's filters. */
  readonly total: number
  /** The position of the first row shown, from 1; 0 when there are none. */
  readonly first: number
  readonly next: string | undefined
  readonly previous: string | undefined
  /** Each state and how many documents hold it, over the list before the state filter. */
  readonly states: readonly DocumentListCount[]
  readonly areas: readonly DocumentListCount[]
  /** Today as `YYYY-MM-DD`, in the reader's place: what "4 days ago" counts from. */
  readonly today: string
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const KNOWN_LABELS: Readonly<Record<string, string>> = {
  number: 'No.',
  title: 'Title',
  updated: 'Updated',
  decided: 'Decided',
}

const SORTABLE = new Set(['number', 'title', 'updated', 'decided'])

export function capitalise(value: string): string {
  const spaced = value.replaceAll(/[-_]/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function columnLabel(key: string, query: DocumentListQuery): string {
  if (key === 'title' && query.noun !== undefined) return capitalise(query.noun)
  return KNOWN_LABELS[key] ?? capitalise(key)
}

export function pluralise(noun: string, count: number): string {
  if (count === 1) return noun
  return /[^aeiou]y$/.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}s`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/

function dayNumber(iso: string): number | undefined {
  const match = ISO_DATE.exec(iso)
  if (match === null) return undefined
  const [, year, month, day] = match
  const value = Date.UTC(Number(year), Number(month) - 1, Number(day))
  return Number.isNaN(value) ? undefined : Math.round(value / 86_400_000)
}

/** How far a day is from today, in words. Whole days, then weeks, months and years. */
export function relativeDays(days: number): string {
  const ago = days >= 0
  const n = Math.abs(days)
  const said = (count: number, unit: string) =>
    `${ago ? '' : 'in '}${String(count)} ${count === 1 ? unit : `${unit}s`}${ago ? ' ago' : ''}`
  if (n === 0) return 'today'
  if (n === 1) return ago ? 'yesterday' : 'tomorrow'
  if (n < 14) return said(n, 'day')
  if (n < 56) return said(Math.floor(n / 7), 'week')
  if (n < 365) return said(Math.floor(n / 30.4), 'month')
  return said(Math.floor(n / 365), 'year')
}

/** `Wed 9 Dec 2026 · 4 days ago`; a value that is no date is undefined. */
export function formatListDate(iso: string, today: string): string | undefined {
  const day = dayNumber(iso)
  const now = dayNumber(today)
  if (day === undefined || now === undefined) return undefined
  const date = new Date(day * 86_400_000)
  return `${WEEKDAYS[date.getUTCDay()] ?? ''} ${String(date.getUTCDate())} ${MONTHS[date.getUTCMonth()] ?? ''} ${String(date.getUTCFullYear())} · ${relativeDays(now - day)}`
}

/** What the order says, as a sentence ending the summary. */
export function describeSort(sort: DocumentListSort): string {
  const { key, descending } = sort
  switch (key) {
    case 'decided':
      return descending ? 'Newest decided first.' : 'Oldest decided first.'
    case 'updated':
      return descending ? 'Most recently updated first.' : 'Least recently updated first.'
    case 'title':
      return descending ? 'Sorted by title, Z to A.' : 'Sorted by title, A to Z.'
    case 'number':
      return descending ? 'Highest number first.' : 'Lowest number first.'
    default:
      return `Sorted by ${key.replaceAll(/[-_]/g, ' ')}, ${descending ? 'highest' : 'lowest'} first.`
  }
}

function orList(parts: readonly string[]): string {
  if (parts.length < 2) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`
}

function orderedStates(counts: readonly DocumentListCount[]): readonly DocumentListCount[] {
  const rank = (value: string) => {
    const at = DOCUMENT_LIST_STATE_ORDER.indexOf(value)
    return at === -1 ? DOCUMENT_LIST_STATE_ORDER.length : at
  }
  return counts.toSorted((a, b) => rank(a.value) - rank(b.value) || a.value.localeCompare(b.value))
}

function summary(
  listing: DocumentListing,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
  order: DocumentListSort,
): string {
  const noun = query.noun ?? 'document'
  const sentence = describeSort(order)
  if (isFiltered(viewer)) {
    return `${String(listing.matched)} of ${String(listing.total)} ${pluralise(noun, listing.total)} match. ${sentence}`
  }
  const states = orderedStates(listing.states).filter((state) => state.count > 0)
  const breakdown =
    states.length === 0
      ? ''
      : `: ${orList(states.map((state) => `${String(state.count)} ${state.value}`))}`
  return `${String(listing.total)} ${pluralise(noun, listing.total)}${breakdown}. ${sentence}`
}

// ---------------------------------------------------------------------------
// The slot, and what fills it
// ---------------------------------------------------------------------------

/** The slot a `::documents` block is drawn as in the cached body. */
export function documentListSlotElement(model: DocumentListBlock, ordinal: number): Element {
  const id = `documents.${String(ordinal)}`
  const heading =
    model.title === undefined
      ? []
      : [element('p', { className: ['document-list-title'], id }, [text(model.title)])]
  return element(
    'section',
    {
      className: ['live-block', 'document-list'],
      'data-live-block': DOCUMENT_LIST_BLOCK,
      'data-live-key': documentListSlotKey(model),
      ...(model.title === undefined ? { 'aria-label': 'Documents' } : { ariaLabelledBy: [id] }),
    },
    [
      ...heading,
      element('p', { className: ['document-list-fallback'] }, [text(DOCUMENT_LIST_FALLBACK)]),
    ],
  )
}

function href(viewer: DocumentListViewer, changes: Partial<DocumentListViewer>): string {
  const next: DocumentListViewer = { ...viewer, after: undefined, before: undefined, ...changes }
  return documentListViewerQuery(next) || '?'
}

function chip(value: string): Element {
  const state = STATES[value]
  if (state === undefined) {
    return element('span', { className: ['document-list-chip'] }, [text(capitalise(value))])
  }
  return element('span', { className: ['badge', 'document-list-state'], 'data-tone': state.tone }, [
    icon(state.glyph),
    text(capitalise(value)),
  ])
}

function dateCell(row: DocumentListRow, key: string, today: string): ElementContent[] {
  const written = key === 'updated' ? row.updated : (row.properties[key]?.[0] ?? '')
  const said = formatListDate(written, today)
  if (said === undefined) return written === '' ? [] : [text(written)]
  return [element('time', { dateTime: written.slice(0, 10) }, [text(said)])]
}

function titleCell(row: DocumentListRow): ElementContent[] {
  const replacedBy = row.properties['replacedby']?.[0]
  const superseded = row.properties['state']?.[0] === 'superseded'
  const note =
    superseded && replacedBy !== undefined
      ? [
          element('span', { className: ['document-list-note'] }, [
            element('span', { ariaHidden: 'true' }, [text('↳ ')]),
            text('Replaced by '),
            element('a', { href: `?q=${encodeURIComponent(replacedBy)}` }, [text(replacedBy)]),
          ]),
        ]
      : []
  return [element('a', { href: row.href }, [text(row.title)]), ...note]
}

function bodyCell(key: string, row: DocumentListRow, listing: DocumentListing): Element {
  const values = row.properties[key] ?? []
  switch (key) {
    case 'title':
      return element(
        'th',
        { scope: 'row', className: ['document-list-title-cell'] },
        titleCell(row),
      )
    case 'number':
      return element('td', { className: ['document-list-number'] }, [text(values[0] ?? '')])
    case 'updated':
    case 'decided':
      return element('td', { className: ['document-list-date'] }, dateCell(row, key, listing.today))
    case 'state':
      return element('td', {}, values[0] === undefined ? [] : [chip(values[0])])
    case 'area':
      return element(
        'td',
        {},
        values.map((value) => chip(value)),
      )
    default: {
      const date = values[0] === undefined ? undefined : formatListDate(values[0], listing.today)
      return element('td', {}, [text(date ?? values.join(', '))])
    }
  }
}

function headerCell(
  key: string,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
  order: DocumentListSort,
): Element {
  const label = columnLabel(key, query)
  if (!query.filters || !SORTABLE.has(key)) return element('th', { scope: 'col' }, [text(label)])
  const active = order.key === key
  // The first click orders by the key itself, the next reverses it.
  const next: DocumentListSort = {
    key,
    descending: active ? !order.descending : key === 'decided' || key === 'updated',
  }
  const glyph = !active ? SORT : order.descending ? SORT_DOWN : SORT_UP
  return element(
    'th',
    {
      scope: 'col',
      ...(active ? { ariaSort: order.descending ? 'descending' : 'ascending' } : {}),
    },
    [
      element('a', { href: href(viewer, { sort: next }), className: ['document-list-sort'] }, [
        text(label),
        icon(glyph),
        element('span', { className: ['sr-only'] }, [
          text(`, ${next.descending ? 'highest' : 'lowest'} first`),
        ]),
      ]),
    ],
  )
}

function tabs(
  listing: DocumentListing,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
): Element {
  const noun = query.noun ?? 'document'
  const all = listing.states.reduce((sum, state) => sum + state.count, 0)
  const item = (label: string, count: number, current: boolean, to: string): Element =>
    element('li', {}, [
      element('a', { href: to, ...(current ? { ariaCurrent: 'true' } : {}) }, [
        text(label),
        element('span', { className: ['document-list-count'] }, [text(String(count))]),
      ]),
    ])
  return element(
    'nav',
    { 'aria-label': `${capitalise(noun)} state`, className: ['document-list-tabs'] },
    [
      element('ul', {}, [
        item('All', all, viewer.state === undefined, href(viewer, { state: undefined })),
        ...orderedStates(listing.states).map((state) =>
          item(
            capitalise(state.value),
            state.count,
            viewer.state === state.value,
            href(viewer, { state: state.value }),
          ),
        ),
      ]),
    ],
  )
}

function select(
  name: string,
  label: string,
  any: string,
  options: readonly { readonly value: string; readonly label: string }[],
  selected: string | undefined,
): Element {
  return element('label', { className: ['document-list-field'] }, [
    element('span', { className: ['document-list-field-label'] }, [text(label)]),
    element('select', { name }, [
      element('option', { value: '' }, [text(any)]),
      ...options.map((option) =>
        element(
          'option',
          { value: option.value, ...(option.value === selected ? { selected: true } : {}) },
          [text(option.label)],
        ),
      ),
    ]),
  ])
}

function filterBar(
  listing: DocumentListing,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
  order: DocumentListSort,
): Element {
  const noun = query.noun ?? 'document'
  const hidden = (name: string, value: string): Element =>
    element('input', { type: 'hidden', name, value }, [])
  return element('form', { method: 'get', className: ['document-list-filters'], role: 'search' }, [
    element('label', { className: ['document-list-search'] }, [
      element('span', { className: ['sr-only'] }, [text('Filter by title or number')]),
      element(
        'input',
        {
          type: 'search',
          name: 'q',
          placeholder: 'Filter by title or number',
          maxLength: 100,
          ...(viewer.text === undefined ? {} : { value: viewer.text }),
        },
        [],
      ),
    ]),
    ...(query.columns.includes('state') ? [tabs(listing, query, viewer)] : []),
    ...(viewer.state === undefined ? [] : [hidden('state', viewer.state)]),
    ...(viewer.sort === undefined ? [] : [hidden('sort', formatDocumentListSort(order))]),
    ...(query.columns.includes('area')
      ? [
          select(
            'area',
            'Area',
            'Any area',
            listing.areas.map((area) => ({ value: area.value, label: capitalise(area.value) })),
            viewer.area,
          ),
        ]
      : []),
    ...(query.columns.includes('decided')
      ? [
          select(
            'decided',
            'Decided',
            'Any time',
            DOCUMENT_LIST_PERIODS.map((period) => ({
              value: period,
              label: DOCUMENT_LIST_PERIOD_LABELS[period],
            })),
            viewer.decided,
          ),
        ]
      : []),
    element('button', { type: 'submit', className: ['document-list-apply'] }, [text('Apply')]),
    ...(isFiltered(viewer)
      ? [
          element(
            'a',
            {
              href: href(
                {
                  ...viewer,
                  text: undefined,
                  state: undefined,
                  area: undefined,
                  decided: undefined,
                },
                {},
              ),
              className: ['document-list-clear'],
            },
            [text('Clear filters')],
          ),
        ]
      : []),
    element('span', { className: ['sr-only'] }, [text(`${capitalise(noun)} list filters`)]),
  ])
}

function pager(
  listing: DocumentListing,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
): Element {
  const last = listing.first + listing.rows.length - 1
  const remaining = listing.matched - last
  const link = (label: string, cursor: string | undefined, name: 'after' | 'before'): Element =>
    cursor === undefined
      ? element('span', { className: ['document-list-page'], ariaDisabled: 'true' }, [text(label)])
      : element(
          'a',
          {
            className: ['document-list-page'],
            href:
              documentListViewerQuery({
                ...viewer,
                sort: viewer.sort ?? undefined,
                after: name === 'after' ? cursor : undefined,
                before: name === 'before' ? cursor : undefined,
              }) || '?',
          },
          [text(label)],
        )
  return element('nav', { 'aria-label': 'Pages', className: ['document-list-pager'] }, [
    element('p', {}, [
      text(`Showing ${String(listing.first)} to ${String(last)} of ${String(listing.matched)}`),
    ]),
    link('Previous', listing.previous, 'before'),
    link(
      listing.next === undefined ? 'Next' : `Next ${String(Math.min(query.limit, remaining))}`,
      listing.next,
      'after',
    ),
  ])
}

/**
 * What fills a document list slot: the summary, the filter bar when the block
 * asks for one, the table, and the pager; or the empty state. The rows arrive
 * already filtered to what this reader may open, so the answer cannot name a
 * document they cannot; this only draws them.
 */
export function documentListFill(
  listing: DocumentListing,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
  title: string | undefined,
): Element[] {
  const noun = query.noun ?? 'document'
  const order = viewer.sort ?? query.sort
  const caption = title ?? capitalise(pluralise(noun, 2))
  const intro = element('p', { className: ['document-list-summary'] }, [
    text(summary(listing, query, viewer, order)),
  ])
  const bar = query.filters ? [filterBar(listing, query, viewer, order)] : []
  if (listing.rows.length === 0) {
    const none = isFiltered(viewer)
      ? `No ${pluralise(noun, 2)} match these filters.`
      : `No ${pluralise(noun, 2)} yet.`
    return [intro, ...bar, element('p', { className: ['document-list-empty'] }, [text(none)])]
  }
  const table = element(
    'div',
    { className: ['table-block', 'document-list-table'], 'data-sort': 'off' },
    [
      element(
        'div',
        { className: ['table-scroll'], tabIndex: 0, role: 'group', 'aria-label': caption },
        [
          element('table', {}, [
            element('caption', { className: ['sr-only'] }, [text(caption)]),
            element('thead', {}, [
              element(
                'tr',
                {},
                query.columns.map((key) => headerCell(key, query, viewer, order)),
              ),
            ]),
            element(
              'tbody',
              {},
              listing.rows.map((row) =>
                element(
                  'tr',
                  {},
                  query.columns.map((key) => bodyCell(key, row, listing)),
                ),
              ),
            ),
          ]),
        ],
      ),
    ],
  )
  return [intro, ...bar, table, ...(query.filters ? [pager(listing, query, viewer)] : [])]
}

const stringify = unified().use(rehypeStringify).freeze()

/** `documentListFill` as HTML, for a surface that places it in a slot it already shows. */
export function renderDocumentList(
  listing: DocumentListing,
  query: DocumentListQuery,
  viewer: DocumentListViewer,
  title?: string,
): string {
  return stringify.stringify({
    type: 'root',
    children: documentListFill(listing, query, viewer, title),
  })
}

function hasClass(node: Element, name: string): boolean {
  const classes = node.properties['className']
  return Array.isArray(classes) && classes.includes(name)
}

function slotKeyOf(node: Element): string | undefined {
  if (node.tagName !== 'section' || node.properties['dataLiveBlock'] !== DOCUMENT_LIST_BLOCK) {
    return undefined
  }
  const key = node.properties['dataLiveKey']
  return typeof key === 'string' ? key : undefined
}

/** The document list slots a body holds, with the query each one asks. */
export function documentListQueries(html: string): readonly DocumentListQuery[] {
  if (!html.includes(`data-live-block="${DOCUMENT_LIST_BLOCK}"`)) return []
  const found = new Map<string, DocumentListQuery>()
  visit(fromHtml(html, { fragment: true }), 'element', (node: Element) => {
    const key = slotKeyOf(node)
    const query = key === undefined ? undefined : parseDocumentListSlotKey(key)
    if (key !== undefined && query !== undefined) found.set(key, query)
  })
  return [...found.values()]
}

/**
 * A body with every document list slot filled, for a surface that assembles
 * the page on the server. A slot whose key names no query is left as its
 * fallback, which is what a reader of a newer document on an older server
 * should see (ADR-033).
 */
export function fillDocumentListSlots(
  html: string,
  viewer: DocumentListViewer,
  listingFor: (query: DocumentListQuery) => DocumentListing,
): string {
  if (!html.includes(`data-live-block="${DOCUMENT_LIST_BLOCK}"`)) return html
  const tree: HastRoot = fromHtml(html, { fragment: true })
  visit(tree, 'element', (node: Element) => {
    const key = slotKeyOf(node)
    const query = key === undefined ? undefined : parseDocumentListSlotKey(key)
    if (query === undefined) return
    const titled = node.children.find(
      (child): child is Element =>
        child.type === 'element' && hasClass(child, 'document-list-title'),
    )
    const title = titled?.children[0]?.type === 'text' ? titled.children[0].value : undefined
    const listing = listingFor(query)
    node.children = [
      ...(titled === undefined ? [] : [titled]),
      ...documentListFill(
        listing,
        query,
        query.filters
          ? viewer
          : {
              ...viewer,
              text: undefined,
              state: undefined,
              area: undefined,
              decided: undefined,
              sort: undefined,
              after: undefined,
              before: undefined,
            },
        title,
      ),
    ]
  })
  return stringify.stringify(tree)
}

/** What the document-list slot needs from the body's sanitiser: its key's exact shape and the section's class. */
export const DOCUMENT_LIST_SANITIZE_CLASSES = {
  p: ['document-list-title', 'document-list-fallback'],
  section: ['document-list'],
} as const
