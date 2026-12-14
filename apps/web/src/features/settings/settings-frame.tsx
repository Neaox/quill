import { Link, useRouterState } from '@tanstack/react-router'
import { createContext, use, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

import { tv } from '@quill/ui'

import { AppPage } from '../layout/app-page.tsx'
import { SETTINGS_SECTIONS } from './settings-sections.ts'

export const settingsFrameStyles = tv({
  slots: {
    root: 'flex flex-col gap-8 @3xl:flex-row @3xl:gap-12',
    // Beside the body from the container's `3xl` up, and held in view while
    // a long screen scrolls, the way Linear's and Vercel's settings keep
    // their section list. Below that it is one row of tabs under a hairline,
    // scrolled sideways rather than wrapped: seven wrapped pills took three
    // rows of a phone before the first field.
    nav: [
      '-mx-4 shrink-0 border-b border-border sm:mx-0',
      '@3xl:sticky @3xl:w-48 @3xl:self-start @3xl:border-b-0',
      '@3xl:top-[calc(var(--spacing-shell-header)+var(--spacing)*12)]',
    ],
    list: [
      'flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:px-0',
      // The row fades at its edges, which is what says it scrolls.
      '@max-3xl:[mask-image:linear-gradient(to_right,transparent,black_1rem,black_calc(100%-1rem),transparent)]',
      '@3xl:flex-col @3xl:overflow-visible',
    ],
    link: [
      // 44 pixels tall where a thumb uses it, the desktop list's density
      // where a pointer does.
      'focus-ring block rounded-md px-3 py-3 text-sm whitespace-nowrap text-muted',
      '@3xl:px-2.5 @3xl:py-1.5',
      'transition-colors hover:bg-surface hover:text-foreground',
      'current:font-medium current:text-foreground',
      // A tab's underline in the row, the selected row's fill in the column.
      '@max-3xl:rounded-b-none @max-3xl:current:shadow-[inset_0_-2px_0_var(--color-accent)]',
      '@3xl:current:bg-surface',
    ],
    // Its own container, so an editor inside it decides its columns by the
    // room it was actually given beside the navigation, not by the window.
    body: '@container flex min-w-0 grow flex-col gap-8 pb-12',
  },
})

/**
 * Where a settings screen puts its own controls.
 *
 * The frame is rendered once by the `/admin/settings` layout route and does
 * not unmount while somebody moves between the four screens, so a screen
 * cannot pass it props. It renders into it instead, through the same portal
 * seam the workspace shell uses for its header actions
 * (`features/workspaces/shell-slots.tsx`): both sides render in the same
 * commit, so switching screens replaces the bar's contents without a frame of
 * emptiness in between.
 */
const SettingsActionsContext = createContext<HTMLElement | null>(null)

export function SettingsActions({ children }: { readonly children: ReactNode }) {
  const container = use(SettingsActionsContext)
  return container === null ? undefined : createPortal(children, container)
}

export interface SettingsFrameProps {
  readonly children: ReactNode
}

/**
 * The frame every instance-settings screen renders inside: the signed-in page
 * bar, and a left navigation listing the four screens.
 *
 * Rendered once, by the `/admin/settings` layout route, so moving between
 * Organisation, Theme, Layout and Secrets keeps the bar and the navigation
 * mounted and only the section changes — the rule in `docs/design/feedback.md`
 * under "moving between pages".
 *
 * The current section is marked with `aria-current="page"` and styled from
 * that attribute, never from a class chosen in JavaScript
 * (`docs/architecture/styling.md`, section 1), so what a screen reader
 * announces and what the eye sees cannot disagree.
 */
export function SettingsFrame({ children }: SettingsFrameProps) {
  // The actions container, held in state and set by a callback ref, so it
  // exists from the first paint and keeps its identity for the life of the
  // settings area.
  const [actionsNode, setActionsNode] = useState<HTMLElement | null>(null)
  const styles = settingsFrameStyles()
  const listRef = useRef<HTMLUListElement>(null)
  const pathname = useRouterState({ select: (state) => state.location.pathname })

  // On a phone the sections are a row that scrolls sideways; the current one
  // is brought into it, so arriving on "Secrets" does not leave its tab off
  // the edge. The row's scroll position is the DOM's, an external system. A
  // layout effect, because React re-runs those when a suspended screen is
  // revealed, and the row has no width to scroll while it is hidden.
  useLayoutEffect(() => {
    const list = listRef.current
    const current = list?.querySelector<HTMLElement>(`a[href="${pathname}"]`)
    if (list === null || current === null || current === undefined) return
    if (list.scrollWidth <= list.clientWidth) return
    const row = list.getBoundingClientRect()
    const tab = current.getBoundingClientRect()
    list.scrollLeft += tab.left - row.left - (row.width - tab.width) / 2
  }, [pathname])

  return (
    <AppPage width="full" actions={<span ref={setActionsNode} className="contents" />}>
      <div className="@container">
        <div className={styles.root()}>
          <nav aria-label="Settings" className={styles.nav()}>
            <ul ref={listRef} className={styles.list()}>
              {SETTINGS_SECTIONS.map((section) => (
                <li key={section.to}>
                  <Link
                    to={section.to}
                    className={styles.link()}
                    activeProps={{ 'aria-current': 'page' }}
                  >
                    {section.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className={styles.body()}>
            <SettingsActionsContext value={actionsNode}>{children}</SettingsActionsContext>
          </div>
        </div>
      </div>
    </AppPage>
  )
}

export const settingsSectionStyles = tv({
  slots: {
    root: 'flex flex-col gap-5',
    header: 'flex max-w-(--layout-content) flex-col gap-1',
    heading: 'font-semibold tracking-tight text-foreground',
    description: 'text-sm text-muted',
    body: 'flex flex-col gap-5',
  },
  variants: {
    /**
     * A page has one title and then its sections. The title is the page's
     * size; a section is the size of what it heads, with a hairline above it
     * so the eye finds where one ends and the next begins without a heading
     * shouting as loud as the page's.
     */
    level: {
      1: { heading: 'text-2xl' },
      2: { root: 'border-t border-border pt-8', heading: 'text-base' },
    },
    /**
     * The settings area sits on the grid's `full` line, because the theme
     * editor needs a preview and a report beside a form. A *field* does not:
     * a text input a thousand pixels wide is harder to read than one at the
     * measure, so a section holds its controls to `content` unless it says
     * otherwise.
     */
    wide: {
      true: { body: 'max-w-none' },
      false: { body: 'max-w-(--layout-content)' },
    },
  },
  defaultVariants: { level: 1, wide: false },
})

export interface SettingsSectionProps {
  readonly title: ReactNode
  /** One sentence: what this section decides. */
  readonly description?: ReactNode
  /** None for a page header that only names the page. */
  readonly children?: ReactNode
  /** The page's title is level 1; the sections under it are level 2. */
  readonly level?: 1 | 2
  /** For a section that is not a form: the theme editor's columns, a table. */
  readonly wide?: boolean
}

/** One titled group of settings, with the sentence that says what it decides. */
export function SettingsSection({
  title,
  description,
  children,
  level = 1,
  wide = false,
}: SettingsSectionProps) {
  const styles = settingsSectionStyles({ level, wide })
  const Heading = level === 1 ? 'h1' : 'h2'
  const headingId = useId()

  return (
    // Named by its heading, so it is a region a screen reader can jump to.
    <section className={styles.root()} aria-labelledby={headingId}>
      <div className={styles.header()}>
        <Heading id={headingId} className={styles.heading()}>
          {title}
        </Heading>
        {description === undefined ? undefined : (
          <p className={styles.description()}>{description}</p>
        )}
      </div>
      {children === undefined ? undefined : <div className={styles.body()}>{children}</div>}
    </section>
  )
}

export const settingsGroupStyles = tv({
  slots: {
    root: [
      'flex flex-col divide-y divide-border rounded-lg border border-border bg-surface-raised',
      '*:px-4 *:py-3.5',
    ],
  },
})

/**
 * Settings that read as a list of rows — switches, mostly — in one bordered
 * panel with a hairline between rows, so three policies read as one set of
 * three rather than three paragraphs that happen to end in a switch.
 */
export function SettingsGroup({ children }: { readonly children: ReactNode }) {
  return <div className={settingsGroupStyles().root()}>{children}</div>
}
