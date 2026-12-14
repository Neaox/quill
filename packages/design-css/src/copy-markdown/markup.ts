/**
 * What "Copy as Markdown" says and looks like, with no DOM in it: the server
 * draws the link from this (`apps/server`, `templates/copy-markdown.ts`), and
 * the script and the signed-in reader's button read the same words.
 */

import { strokeIcon } from '../icon.ts'

export const COPY_MARKDOWN_LABEL = 'Copy as Markdown'
export const COPIED_LABEL = 'Copied'
export const COPY_FAILED = 'Couldn’t copy.'
export const OPEN_MARKDOWN = 'Open the Markdown'

/** The marker a server-drawn link carries. */
export const COPY_MARKDOWN_SELECTOR = 'a[data-copy-markdown]'

/** How long "Copied" stays on the button: long enough to see, never counted down. */
export const COPIED_PAGE_MS = 3000

export const CLIPBOARD_ICON_PATHS =
  '<rect x="3.25" y="3" width="9.5" height="10.75" rx="1.5"/><rect x="6" y="1.75" width="4" height="2.5" rx="0.75"/><path d="M6 8h4M6 10.75h2.5"/>'
const CHECK_ICON_PATHS = '<path d="M3.5 8.5l3 3 6-7"/>'

/** The markup of the button's content: the clipboard, then the words. */
export function copyMarkdownContent(label: string, copied = false): string {
  return `${strokeIcon(copied ? CHECK_ICON_PATHS : CLIPBOARD_ICON_PATHS, 'copy-markdown-icon')}<span class="copy-markdown-label">${label}</span>`
}
