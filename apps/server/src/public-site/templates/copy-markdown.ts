import { COPY_MARKDOWN_LABEL, copyMarkdownContent } from '@quill/design-css/copy-markdown-markup'

import { html, raw, type Html } from '../html.ts'

/**
 * "Copy as Markdown" at the top right of a page (docs-site board).
 *
 * A real link to the page's `.md` twin: without script it opens the Markdown,
 * and the reader script (`@quill/design-css/copy-markdown`) replaces it with a
 * button that copies it. The icon and the words come from that module, so the
 * link and the button it becomes are drawn once. `rel="nofollow"` keeps a
 * crawler from treating the twin as a page of its own.
 */
export function renderCopyMarkdown(view: { readonly href: string }): Html {
  return html`<div class="page-actions">
    <a class="copy-markdown" href="${view.href}" rel="nofollow" data-copy-markdown
      >${raw(copyMarkdownContent(COPY_MARKDOWN_LABEL))}</a
    >
  </div>`
}
