import { Link } from '@tanstack/react-router'
import { useId } from 'react'

import { lifecycleLabel } from '@quill/domain'
import { Badge, RelativeTime, cx, tv, weekdayDate } from '@quill/ui'

import type { SearchHit } from '../../lib/api/index.ts'
import {
  documentLink,
  documentReference,
  type DocumentLinkTarget,
} from '../../lib/routing/document-reference.ts'
import { RouterLink } from '../../lib/routing/router-link.tsx'
import { snippetSegments } from './snippet.ts'

export const searchHitStyles = tv({
  slots: {
    root: 'flex w-full min-w-0 flex-col gap-1',
    title: 'w-full truncate text-sm font-medium text-foreground',
    // The result's one link. Its `::after` covers the whole card, so a click
    // anywhere on the result opens it, while the replacement's own link sits
    // above (`replacement`): anchors may not nest, and this is the pattern
    // that gives a card two links without nesting them. The outline is drawn
    // on the covering `::after`, so focus shows on the card and not on the
    // title's text alone.
    titleLink: [
      'block truncate focus-visible:outline-hidden',
      'after:absolute after:inset-0 after:rounded-md after:content-[""]',
      'focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus-ring',
    ],
    // The page to read instead, above the card's cover so it is its own target.
    replacement:
      'relative z-10 rounded-xs font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
    detail: 'flex w-full min-w-0 flex-col gap-1',
    snippet: 'line-clamp-2 text-xs leading-relaxed text-muted',
    // The other name a synonym search found it by: quiet, with the name itself in ink.
    alsoCalled: 'truncate text-2xs text-muted',
    alias: 'font-medium text-foreground',
    mark: 'rounded-xs bg-accent/15 px-0.5 font-medium text-foreground',
    breadcrumb: 'flex min-w-0 items-center gap-1 text-2xs text-muted',
    step: 'truncate',
    separator: 'text-border-strong',
    // Facts about the document, in a quieter voice than the words that matched.
    // One line under the words that matched: the page is old, and nothing has gone wrong.
    superseded: 'rounded-sm bg-warning-subtle px-2 py-1 text-2xs text-warning',
    meta: 'flex min-w-0 items-center gap-x-3 gap-y-1 text-2xs text-muted',
    contributors: 'min-w-0 truncate',
    updated: 'whitespace-nowrap',
    tags: 'flex min-w-0 flex-wrap items-center gap-1',
  },
  variants: {
    // The palette gives a hit one line of facts that truncates; the page has
    // room to let them wrap and to show what the document is about.
    density: {
      compact: { meta: 'flex-nowrap', updated: 'shrink-0' },
      comfortable: { meta: 'flex-wrap' },
    },
  },
  defaultVariants: { density: 'comfortable' },
})

export type SearchHitDensity = 'compact' | 'comfortable'

/** The most tags a hit shows: enough to say what it is about, few enough to stay a row. */
const TAGS_SHOWN = 3

/**
 * "by Ada Lovelace, Sam Taylor +2", or nothing when nobody is to be credited.
 *
 * The server sends the most recent names and the total, so the phrase counts
 * the people it did not name rather than guessing at them.
 */
export function contributorsPhrase(
  contributors: SearchHit['contributors'],
  total: number,
): string | undefined {
  if (contributors.length === 0) return undefined
  const names = contributors.map((contributor) => contributor.name).join(', ')
  const more = total - contributors.length
  return more > 0 ? `by ${names} +${more}` : `by ${names}`
}

/**
 * Where a hit is read.
 *
 * Built from the document's short key and its title, through the one helper
 * (ADR-035): nothing here concatenates a URL, and the workspace segment comes
 * from the group the hit was offered in — the current workspace's slug for
 * `current`, and the group's own for `elsewhere` — because a hit may well be
 * somewhere else entirely.
 */
export function searchHitLink(workspaceSlug: string, hit: SearchHit): DocumentLinkTarget {
  return documentLink(
    workspaceSlug,
    documentReference({ id: hit.documentId, title: hit.title, shortId: hit.shortId }),
  )
}

/**
 * The snippet, with the matched words marked.
 *
 * `<mark>` from offsets, never HTML from the server (ADR-010): the text is
 * rendered as text by React, so a document that contains angle brackets is
 * shown, not run.
 */
export function SearchSnippetText({ hit }: { readonly hit: SearchHit }) {
  const styles = searchHitStyles()
  const segments = snippetSegments(hit.snippet)

  return (
    // A `<span>`, not a `<p>`: this renders inside a `<button role="option">`
    // in the palette, whose content model is phrasing content, so a paragraph
    // there is invalid markup that would break under server rendering even
    // though React's DOM building hides it today. `line-clamp` sets its own
    // `display`, so nothing is lost.
    <span className={styles.snippet()}>
      {segments.map((segment) =>
        segment.marked ? (
          <mark key={segment.start} className={styles.mark()}>
            {segment.text}
          </mark>
        ) : (
          <span key={segment.start}>{segment.text}</span>
        ),
      )}
    </span>
  )
}

/**
 * "No longer applies. Superseded on Wed 2 Dec 2026 by “Title”." The words of
 * the superseded banner (`SupersededBanner`) for a row: the day only when the
 * page gives one, and the replacement only when the server named it, which it
 * does for a reader who may open it.
 *
 * The replacement is a link on the results page, where the title is a separate
 * anchor that covers the card. In the palette it stays text: a result there is
 * a `role="option"`, whose children are presentational, so a link inside it
 * could not be reached or announced as one.
 */
function SupersededLine({
  supersededOn,
  replacement,
  linked,
}: NonNullable<SearchHit['deprecated']> & { readonly linked: boolean }) {
  const styles = searchHitStyles()
  const superseded = supersededOn !== null || replacement !== null
  return (
    <>
      No longer applies.
      {superseded ? ' Superseded' : undefined}
      {supersededOn === null ? undefined : (
        <>
          {' on '}
          <time dateTime={supersededOn}>{weekdayDate(supersededOn)}</time>
        </>
      )}
      {replacement === null ? undefined : (
        <>
          {' by '}
          {linked ? (
            <RouterLink to={replacement.href} className={styles.replacement()}>
              {replacement.title}
            </RouterLink>
          ) : (
            `“${replacement.title}”`
          )}
        </>
      )}
      {superseded ? '.' : undefined}
    </>
  )
}

/**
 * Everything about a result *except* its title: the matched words in context,
 * and where the document lives.
 *
 * Kept apart from the title because of what a result is called. A row's
 * accessible name has to be the one phrase that distinguishes it — the title —
 * and this is its description, so a screen reader announces "Regional
 * failover" on arrival and reads the matched text after it, rather than
 * announcing three lines of snippet as the option's name. Both surfaces wire
 * it up that way: the palette through `CommandPaletteOption`'s `label` and
 * `detail`, the results page through `aria-labelledby`/`aria-describedby` on
 * the link.
 *
 * The breadcrumb is not decoration — a person allowed to see a document is
 * allowed to see where it sits, and a result with no location is a title with
 * nowhere to put it (`docs/architecture/api-contract-m2.md`).
 */
export function SearchHitDetail({
  hit,
  density = 'comfortable',
  linkReplacement = false,
}: {
  readonly hit: SearchHit
  /** `compact` for the palette (one line of facts, no tags); `comfortable` for the page. */
  readonly density?: SearchHitDensity
  /** Draws the replacement page as a link; for a surface whose result is not itself one anchor. */
  readonly linkReplacement?: boolean
}) {
  const styles = searchHitStyles({ density })
  const credit = contributorsPhrase(hit.contributors, hit.contributorCount)
  const tags = hit.tags.slice(0, TAGS_SHOWN)
  // A trail is positional — a "Runbooks" collection inside a "Runbooks" unit is
  // a real one — so a step's identity is where it sits, not what it is called.
  const trail = hit.breadcrumb.map((step, index) => ({ step, id: `${index}:${step}` }))

  return (
    <>
      {hit.alsoCalled === null ? undefined : (
        <span className={styles.alsoCalled()}>
          Also called <span className={styles.alias()}>{hit.alsoCalled}</span>
        </span>
      )}
      <SearchSnippetText hit={hit} />
      {hit.deprecated === null ? undefined : (
        <span data-lifecycle="deprecated" className={styles.superseded()}>
          <SupersededLine {...hit.deprecated} linked={linkReplacement} />
        </span>
      )}
      <span className={styles.breadcrumb()}>
        {trail.map(({ step, id }, index) => (
          <span key={id} className={styles.step()}>
            {index === 0 ? undefined : (
              <span aria-hidden="true" className={styles.separator()}>
                {' / '}
              </span>
            )}
            {step}
          </span>
        ))}
      </span>
      <span className={styles.meta()}>
        {/* The words are the meaning; the neutral tone is only quiet. A
            published document is the ordinary case and says nothing. */}
        {hit.status === 'published' ? undefined : <Badge>{hit.status}</Badge>}
        {hit.deprecated === null ? undefined : (
          <Badge tone="warning">{lifecycleLabel('deprecated')}</Badge>
        )}
        {credit === undefined ? undefined : <span className={styles.contributors()}>{credit}</span>}
        <span className={styles.updated()}>
          Updated <RelativeTime value={hit.updatedAt} />
        </span>
      </span>
      {density === 'compact' || tags.length === 0 ? undefined : (
        <span className={styles.tags()}>
          <span className="sr-only">Tags:</span>
          {tags.map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </span>
      )}
    </>
  )
}

/**
 * One result on the results page, as a real link.
 *
 * A link, rather than the palette's button, because this is where opening a
 * result in a new tab or copying its address actually matters. Its accessible
 * name is the title, which is all the anchor holds, and the snippet and the
 * trail describe it, so a screen reader's link list reads as a list of
 * documents rather than of paragraphs.
 *
 * The anchor holds only the title and is stretched over the card
 * (`titleLink`), rather than wrapping the card, because a deprecated result
 * carries a second link, to the page that replaced it, and anchors cannot
 * nest. The tab order is the reading order: the result, then its replacement.
 */
export function SearchHitLink({
  hit,
  workspaceSlug,
  className,
}: {
  readonly hit: SearchHit
  readonly workspaceSlug: string
  readonly className?: string | undefined
}) {
  const id = useId()
  const styles = searchHitStyles()

  return (
    <div data-document-id={hit.documentId} className={cx('relative', className)}>
      <span className={styles.root()}>
        <span className={styles.title()}>
          <Link
            {...searchHitLink(workspaceSlug, hit)}
            aria-describedby={`${id}-detail`}
            className={styles.titleLink()}
          >
            {hit.title}
          </Link>
        </span>
        <span id={`${id}-detail`} className={styles.detail()}>
          <SearchHitDetail hit={hit} density="comfortable" linkReplacement />
        </span>
      </span>
    </div>
  )
}
