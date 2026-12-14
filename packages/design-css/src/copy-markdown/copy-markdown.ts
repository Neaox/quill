import { announce, writeClipboard } from '../code-blocks/copy.ts'
import type { ClipboardWriter } from '../code-blocks/copy.ts'
import {
  COPIED_LABEL,
  COPIED_PAGE_MS,
  COPY_FAILED,
  COPY_MARKDOWN_LABEL,
  COPY_MARKDOWN_SELECTOR,
  OPEN_MARKDOWN,
  copyMarkdownContent,
} from './markup.ts'

export * from './markup.ts'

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
      const copied = await copyPendingText(doc, () => readText(href), options.clipboard)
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
 * Copies text that has to be fetched first, from inside the click that asked.
 * False when the request fails or the browser refuses the clipboard; the
 * caller says so on the page. Shared by this module's button and the
 * signed-in reader's, so a refusal reads the same on every surface.
 */
export async function copyPendingText(
  doc: Document,
  read: () => Promise<string>,
  clipboard?: ClipboardWriter | undefined,
): Promise<boolean> {
  try {
    const pending = read()
    // Without a `clipboard` given, the page's own: the item form first, which
    // Safari needs, then plain text once the text has arrived.
    if (clipboard === undefined && (await writeAsItem(doc, pending))) return true
    return await writeClipboard(await pending, clipboard ?? doc.defaultView?.navigator.clipboard)
  } catch {
    return false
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
