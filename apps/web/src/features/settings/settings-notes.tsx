import type { ReactNode } from 'react'

import { tv } from '@quill/ui'

export const settingsNoteStyles = tv({
  slots: {
    details: [
      'group max-w-(--layout-content) rounded-lg border border-border bg-surface text-sm',
      'text-foreground-soft',
    ],
    summary: [
      'focus-ring flex cursor-pointer list-none items-center gap-2 rounded-lg px-4 py-3',
      'font-medium text-foreground [&::-webkit-details-marker]:hidden',
    ],
    // A chevron drawn in CSS, turned by the `open` attribute itself.
    chevron: [
      'size-2 shrink-0 rotate-45 border-r-[1.5px] border-b-[1.5px] border-current text-muted',
      'transition-transform group-open:-rotate-135 motion-reduce:transition-none',
    ],
    body: 'flex flex-col gap-2 px-4 pb-4 text-xs leading-relaxed [&_code]:break-words',
    empty: [
      'flex max-w-(--layout-content) flex-col items-start gap-1 rounded-lg border border-dashed',
      'border-border px-5 py-6 text-sm',
    ],
    emptyTitle: 'font-medium text-foreground',
    emptyBody: 'text-muted',
  },
})

export interface SettingsDisclosureProps {
  readonly summary: string
  readonly children: ReactNode
}

/**
 * Reference material a settings screen keeps one click away: the syntax of a
 * pattern list, the shell commands beside a screen, where configuration lives.
 *
 * It is a native `details`, so it opens with Enter or Space and needs no
 * script. Folded by default, because it answers a question most visits do not
 * ask, and a wall of it above the controls was the loudest thing on the page.
 */
export function SettingsDisclosure({ summary, children }: SettingsDisclosureProps) {
  const styles = settingsNoteStyles()
  return (
    <details className={styles.details()}>
      <summary className={styles.summary()}>
        <span aria-hidden="true" className={styles.chevron()} />
        {summary}
      </summary>
      <div className={styles.body()}>{children}</div>
    </details>
  )
}

export interface SettingsEmptyProps {
  readonly title: string
  readonly children?: ReactNode
}

/** A list with nothing in it yet: what would be here, and how it gets here. */
export function SettingsEmpty({ title, children }: SettingsEmptyProps) {
  const styles = settingsNoteStyles()
  return (
    <div className={styles.empty()}>
      <p className={styles.emptyTitle()}>{title}</p>
      {children === undefined ? undefined : <p className={styles.emptyBody()}>{children}</p>}
    </div>
  )
}
