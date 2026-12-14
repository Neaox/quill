import { Button, tv } from '@quill/ui'

export const archivedNoticeStyles = tv({
  slots: {
    root: 'flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted',
    // Reads as part of the sentence, as the link inside a banner does.
    action: 'h-auto px-1 py-0 text-sm pointer-coarse:h-11',
  },
})

const counts = new Intl.NumberFormat()

export interface ArchivedNoticeProps {
  /** How many archived pages the query matches that its results leave out. */
  readonly count: number
  /** Asks again with archived pages included (`archived:include`). */
  readonly onShow: () => void
  readonly className?: string | undefined
}

/**
 * "3 archived pages not shown. Show them": archived pages are left out of a
 * search by default, because they no longer describe how the product works, and
 * this says how many were left out so they are offered and not hidden
 * (`docs/design/search.md`, "Archived pages").
 */
export function ArchivedNotice({ count, onShow, className }: ArchivedNoticeProps) {
  const styles = archivedNoticeStyles()
  const one = count === 1

  return (
    <p className={styles.root({ className })}>
      <span>
        {counts.format(count)} archived {one ? 'page' : 'pages'} not shown.
      </span>
      <Button variant="ghost" size="sm" className={styles.action()} onClick={onShow}>
        {one ? 'Show it' : 'Show them'}
      </Button>
    </p>
  )
}
