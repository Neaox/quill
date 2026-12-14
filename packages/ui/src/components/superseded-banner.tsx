import { cx } from '../lib/class-names.ts'
import { weekdayDate } from '../lib/dates.ts'
import { PlainLink, type LinkComponent, type LinkTarget } from '../lib/link.tsx'

/**
 * "This page no longer applies." above the title of a deprecated document,
 * with the day it was superseded and a button to the page that replaces it
 * when the reader may follow it there (ADR-005 amendment,
 * `docs/design/properties.md`, the docs site's superseded page).
 *
 * The same markup as the public site's `templates/superseded-banner.ts`,
 * styled by the one stylesheet both read (`@quill/design-css/byline.css`), so
 * the application, a share link, the public site and the reader preview say
 * it the same way (AGENTS.md rule 16). A note, not an alert: the page is
 * known to be old and nothing has just gone wrong. Its icon and the button's
 * arrow are the stylesheet's, and the words carry the meaning. The day is a
 * calendar date somebody wrote, so it reads the same in every zone.
 */
export interface SupersededBannerProps {
  /** `YYYY-MM-DD`, when the page says; absent, the banner gives no day. */
  readonly supersededOn?: string | undefined
  /** The replacement as this reader may follow it; absent, none is named. */
  readonly replacement?: { readonly target: LinkTarget; readonly title: string } | undefined
  readonly linkComponent?: LinkComponent | undefined
  readonly className?: string | undefined
}

export function SupersededBanner({
  supersededOn,
  replacement,
  linkComponent: LinkElement = PlainLink,
  className,
}: SupersededBannerProps) {
  const on =
    supersededOn === undefined ? undefined : (
      <>
        {' on '}
        <time dateTime={supersededOn}>{weekdayDate(supersededOn)}</time>
      </>
    )
  return (
    <div
      role="note"
      data-lifecycle="deprecated"
      aria-label="No longer applies"
      className={cx('superseded-banner', className)}
    >
      <p className="superseded-banner-text">
        <strong className="superseded-banner-title">This page no longer applies.</strong>{' '}
        {replacement === undefined ? (
          <>
            {on === undefined ? undefined : <>It was superseded{on}. </>}
            It is kept for reference.
          </>
        ) : (
          <>
            It was superseded{on} by “{replacement.title}”.
          </>
        )}
      </p>
      {replacement === undefined ? undefined : (
        <LinkElement {...replacement.target} className="superseded-banner-action">
          Open {replacement.title}
        </LinkElement>
      )}
    </div>
  )
}
