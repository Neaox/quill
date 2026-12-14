import type { ApiClient } from '@quill/api-client'
import '@quill/design-css/document-list.css'
// The table a list is drawn in is the table block's: its card, rules and cell padding.
import '@quill/design-css/tables.css'
import { DOCUMENT_LIST_BLOCK, parseDocumentListSlotKey } from '@quill/markdown/document-list-slot'

/**
 * Fills the document list slots of a mounted body, and keeps them working as
 * the reader narrows them (ADR-032, ADR-058).
 *
 * The body is cached for every reader (ADR-031), so a `::documents` block
 * arrives as a slot holding a fallback line. This asks the server for each
 * slot's table, for this reader and this address, and puts the answer where the
 * fallback was. The answer is the server's own template, so the app and the
 * public site draw a table identically, and it is made of links and a `GET`
 * form: this only makes them quicker than a page load.
 *
 * - A **link** inside a table that points at `?…` and a **submit** of its form
 *   change the page's address (`history.pushState`) and ask again, so a
 *   filtered table is still a link that can be shared and reloaded.
 * - A **select** submits when it changes, and the **text box** a moment after
 *   typing stops; with no script, the Apply button does both.
 * - Back and forward ask again, from the address they restore.
 */

export interface DocumentListSlotsOptions {
  load(
    slotKey: string,
    choices: URLSearchParams,
    signal: AbortSignal,
  ): Promise<{ readonly html: string; readonly count: number }>
}

/** Fills the body's lists from `GET /api/documents/:id/document-list`; returns what undoes it. */
export function fillDocumentLists(
  article: HTMLElement,
  { client, documentId }: { readonly client: ApiClient; readonly documentId: string },
): () => void {
  return fillDocumentListSlots(article, { load: documentListLoader(client, documentId) })
}

function documentListLoader(
  client: ApiClient,
  documentId: string,
): DocumentListSlotsOptions['load'] {
  return async (slot, choices, signal) => {
    const query: { slot: string } & Record<string, string> = { slot }
    for (const name of ['q', 'state', 'area', 'decided', 'sort', 'after', 'before']) {
      const value = choices.get(name)
      if (value !== null && value !== '') query[name] = value
    }
    const { data, error } = await client.GET('/api/documents/{id}/document-list', {
      params: { path: { id: documentId }, query },
      signal,
    })
    if (data === undefined) throw new Error(JSON.stringify(error))
    return data
  }
}

export const DOCUMENT_LIST_UNAVAILABLE = 'The documents could not be loaded.'

/** How long the text box waits after the last keystroke. */
const TYPING_PAUSE_MS = 300

/** What a slot holds besides its title: the fallback, or a table put there before. */
const FILLED = ':scope > :not(.document-list-title)'

function contentOf(html: string, owner: Document): readonly Node[] {
  const template = owner.createElement('template')
  template.innerHTML = html
  return [...template.content.childNodes]
}

/**
 * Swaps what the slot shows. A reader typing in the filter box is still typing
 * when the answer arrives, so the new box takes the focus and the caret the old
 * one had.
 */
function replaceContent(slot: Element, nodes: readonly Node[]): void {
  const active = slot.ownerDocument.activeElement
  const typing =
    active instanceof HTMLInputElement && slot.contains(active)
      ? { name: active.name, caret: active.selectionStart }
      : undefined
  for (const old of slot.querySelectorAll(FILLED)) old.remove()
  slot.append(...nodes)
  if (typing === undefined) return
  const next = slot.querySelector(`input[name="${CSS.escape(typing.name)}"]`)
  if (next instanceof HTMLInputElement) {
    next.focus()
    if (typing.caret !== null) next.setSelectionRange(typing.caret, typing.caret)
  }
}

function listen(type: string, handler: (event: Event) => void, target: EventTarget) {
  target.addEventListener(type, handler, true)
  return () => {
    target.removeEventListener(type, handler, true)
  }
}

export function fillDocumentListSlots(
  root: ParentNode,
  options: DocumentListSlotsOptions,
): () => void {
  const slots = [...root.querySelectorAll(`section[data-live-block="${DOCUMENT_LIST_BLOCK}"]`)]
  let controller = new AbortController()
  const timers = new Set<ReturnType<typeof setTimeout>>()

  const fill = (): void => {
    controller.abort()
    controller = new AbortController()
    const { signal } = controller
    const choices = new URLSearchParams(window.location.search)
    for (const slot of slots) {
      const slotKey = slot.getAttribute('data-live-key') ?? ''
      // Only a key the server would accept is sent to it.
      if (parseDocumentListSlotKey(slotKey) === undefined) continue
      const owner = slot.ownerDocument
      slot.setAttribute('aria-busy', 'true')
      slot.setAttribute('data-enhanced', '')
      options
        .load(slotKey, choices, signal)
        .then(({ html }) => {
          if (!signal.aborted) replaceContent(slot, contentOf(html, owner))
        })
        .catch(() => {
          if (signal.aborted) return
          const note = owner.createElement('p')
          note.className = 'document-list-fallback'
          note.textContent = DOCUMENT_LIST_UNAVAILABLE
          replaceContent(slot, [note])
        })
        .finally(() => {
          if (!signal.aborted) slot.removeAttribute('aria-busy')
        })
    }
  }

  const go = (search: string): void => {
    window.history.pushState(window.history.state, '', `${window.location.pathname}${search}`)
    fill()
  }

  const onClick = (event: Event): void => {
    if (!(event instanceof MouseEvent) || event.defaultPrevented) return
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    const link = event.target instanceof Element ? event.target.closest('a[href^="?"]') : null
    if (link === null || !slots.some((slot) => slot.contains(link))) return
    event.preventDefault()
    // The router's own link handling is for addresses; this one is for the table.
    event.stopImmediatePropagation()
    const href = link.getAttribute('href') ?? '?'
    go(href === '?' ? '' : href)
  }

  const submit = (form: HTMLFormElement): void => {
    const params = new URLSearchParams()
    for (const [name, value] of new FormData(form)) {
      if (typeof value === 'string' && value !== '') params.append(name, value)
    }
    const written = params.toString()
    go(written === '' ? '' : `?${written}`)
  }

  const onSubmit = (event: Event): void => {
    const form = event.target
    if (!(form instanceof HTMLFormElement) || !slots.some((slot) => slot.contains(form))) return
    event.preventDefault()
    submit(form)
  }

  const onChange = (event: Event): void => {
    const field = event.target
    if (!(field instanceof HTMLSelectElement) || field.form === null) return
    if (slots.some((slot) => slot.contains(field))) submit(field.form)
  }

  const onInput = (event: Event): void => {
    const field = event.target
    if (!(field instanceof HTMLInputElement) || field.type !== 'search' || field.form === null)
      return
    if (!slots.some((slot) => slot.contains(field))) return
    const form = field.form
    const timer = setTimeout(() => {
      timers.delete(timer)
      submit(form)
    }, TYPING_PAUSE_MS)
    timers.add(timer)
  }

  if (slots.length === 0) return () => undefined
  const stops = [
    ...slots.flatMap((slot) => [
      listen('click', onClick, slot),
      listen('submit', onSubmit, slot),
      listen('change', onChange, slot),
      listen('input', onInput, slot),
    ]),
    listen('popstate', fill, window),
  ]
  fill()
  return () => {
    controller.abort()
    for (const timer of timers) clearTimeout(timer)
    for (const stop of stops) stop()
  }
}
