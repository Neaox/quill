import type { Replacement } from '@quill/application'
import { weekdayDate } from '@quill/domain'

import { html, type Html } from '../html.ts'

/**
 * "This page no longer applies." above a page's title, with the day it was
 * superseded and a button to the page that replaces it when the reader may
 * follow it there (ADR-005 amendment, ADR-059).
 *
 * The same markup as `SupersededBanner` in `@quill/ui`, styled by the one
 * stylesheet both read (`@quill/design-css/byline.css`), so the application,
 * a share link, the public site and the reader preview say it the same way
 * (AGENTS.md rule 16). `replacement` has already been resolved for this
 * surface: a page the reader cannot open is never named (ADR-046). The title
 * is an author's, and the `html` tag escapes it. The day is a calendar date
 * somebody wrote, so it is the same in every zone.
 */
export function renderSupersededBanner(view: {
  /** `YYYY-MM-DD`, when the page says. */
  readonly supersededOn: string | undefined
  readonly replacement: Replacement | undefined
}): Html {
  const { supersededOn, replacement } = view
  const on =
    supersededOn === undefined
      ? html``
      : html` on <time datetime="${supersededOn}">${weekdayDate(supersededOn)}</time>`
  return html`<div
    role="note"
    class="superseded-banner"
    data-lifecycle="deprecated"
    aria-label="No longer applies"
  >
    <p class="superseded-banner-text">
      <strong class="superseded-banner-title">This page no longer applies.</strong>
      ${
        replacement === undefined
          ? supersededOn === undefined
            ? html`It is kept for reference.`
            : html`It was superseded${on}. It is kept for reference.`
          : html`It was superseded${on} by “${replacement.title}”.`
      }
    </p>
    ${
      replacement === undefined
        ? html``
        : html`<a class="superseded-banner-action" href="${replacement.href}"
            >Open ${replacement.title}</a
          >`
    }
  </div>`
}
