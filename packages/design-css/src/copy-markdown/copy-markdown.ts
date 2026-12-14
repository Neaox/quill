import { announce, COPIED_MS, writeClipboard } from '../code-blocks/copy.ts'
import type { ClipboardWriter } from '../code-blocks/copy.ts'

/**
 * "Copy as Markdown" on a public or shared page (docs-site board).
 *
 * The server draws a real link to the page's `.md` twin, so without script
 * it opens the Markdown. This replaces each such link with a button that
 * fetches the same address and copies it, and says "Copied" through the
 * polite live region copying already uses. A refused clipboard, or a failed
 * request, is said on the page next to the button, with a link to the
 * Markdown to copy by hand. The signed-in reader draws its own button
 * (`apps/web`) and reuses the words below.
 */

export const COPY_MARKDOWN_LABEL = 'Copy as Markdown'
export const COPIED_LABEL = 'Copied'
export const COPY_FAILED = 'Couldn’t copy.'
export const OPEN_MARKDOWN = 'Open the Markdown'

/** The marker a server-drawn link carries. */
export const COPY_MARKDOWN_SELECTOR = 'a[data-copy-markdown]'

/** How long "Copied" stays on the button: long enough to see, never counted down. */
export const COPIED_PAGE_MS = Math.max(COPIED_MS, 3000)

export const CLIPBOARD_ICON_PATHS =
  '<rect x="3.25" y="3" width="9.5" height="10.75" rx="1.5"/><rect x="6" y="1.75" width="4" height="2.5" rx="0.75"/><path d="M6 8h4M6 10.75h2.5"/>'
const CHECK_ICON_PATHS = '<path d="M3.5 8.5l3 3 6-7"/>'

const icon = (paths: string): string =>
  `<svg class="copy-markdown-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

/** The markup of the button's content: the clipboard, then the words. */
export function copyMarkdownContent(label: string, copied = false): string {
  return `${icon(copied ? CHECK_ICON_PATHS : CLIPBOARD_ICON_PATHS)}<span class="copy-markdown-label">${label}</span>`
}

export interface CopyMarkdownOptions {
  /** Defaults to the window's `fetch`. */
  readonly fetchText?: ((href: string) => Promise<string>) | undefined
  /** Defaults to the window's `navigator.clipboard`. */
  readonly clipboard?: ClipboardWriter | undefined
}

/** Upgrades every server-drawn link; returns what puts them back. */
export function enhanceCopyMarkdown(doc: Document, options: CopyMarkdownOptions = {}): () => void {
  const undo: (() => void)[] = []
  for (const link of doc.querySelectorAll<HTMLAnchorElement>(COPY_MARKDOWN_SELECTOR)) {
    const href = link.getAttribute('href')
    if (href === null) continue
    undo.push(upgrade(doc, link, href, options))
  }
  return () => {
    for (const restore of undo.toReversed()) restore()
  }
}

function upgrade(
  doc: Document,
  link: HTMLAnchorElement,
  href: string,
  options: CopyMarkdownOptions,
): () => void {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = link.className
  button.innerHTML = copyMarkdownContent(COPY_MARKDOWN_LABEL)
  let timer: ReturnType<typeof setTimeout> | undefined
  let note: HTMLElement | undefined

  const clearNote = (): void => {
    note?.remove()
    note = undefined
  }
  const settle = (): void => {
    delete button.dataset['state']
    button.innerHTML = copyMarkdownContent(COPY_MARKDOWN_LABEL)
  }
  const fail = (): void => {
    clearNote()
    note = doc.createElement('span')
    note.className = 'copy-markdown-note'
    note.setAttribute('role', 'status')
    note.append(`${COPY_FAILED} `)
    const open = doc.createElement('a')
    open.href = href
    open.textContent = OPEN_MARKDOWN
    note.append(open, '.')
    button.after(note)
  }

  const readText = options.fetchText ?? (async (url) => fetchMarkdown(doc, url))
  const click = (): void => {
    void (async () => {
      clearTimeout(timer)
      clearNote()
      let copied = false
      try {
        copied =
          options.clipboard === undefined && (await writeAsItem(doc, readText(href)))
            ? true
            : await writeClipboard(
                await readText(href),
                options.clipboard ?? doc.defaultView?.navigator.clipboard,
              )
      } catch {
        copied = false
      }
      if (!copied) {
        settle()
        fail()
        announce(doc, `${COPY_FAILED} ${OPEN_MARKDOWN}.`)
        return
      }
      button.dataset['state'] = 'copied'
      button.innerHTML = copyMarkdownContent(COPIED_LABEL, true)
      announce(doc, COPIED_LABEL)
      timer = setTimeout(settle, COPIED_PAGE_MS)
    })()
  }
  button.addEventListener('click', click)
  link.replaceWith(button)
  return () => {
    clearTimeout(timer)
    clearNote()
    button.removeEventListener('click', click)
    button.replaceWith(link)
  }
}

/**
 * Hands the clipboard the pending text, so the copy is made inside the click
 * even though the Markdown is still being fetched: Safari refuses a write that
 * waits for a request first. False when the browser has no `ClipboardItem`
 * or refuses, and the caller then fetches and writes as plain text.
 */
async function writeAsItem(doc: Document, text: Promise<string>): Promise<boolean> {
  const view = doc.defaultView
  const clipboard = view?.navigator.clipboard
  if (view === null || clipboard === undefined || typeof view.ClipboardItem !== 'function') {
    return false
  }
  try {
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }))
    await clipboard.write([new view.ClipboardItem({ 'text/plain': blob })])
    return true
  } catch {
    return false
  }
}

async function fetchMarkdown(doc: Document, href: string): Promise<string> {
  const view = doc.defaultView
  if (view === null) throw new Error('No window to fetch from')
  const response = await view.fetch(href, { headers: { accept: 'text/markdown' } })
  if (!response.ok) throw new Error(`Markdown request answered ${response.status}`)
  return response.text()
}
