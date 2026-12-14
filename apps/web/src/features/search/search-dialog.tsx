import { Link, useNavigate } from '@tanstack/react-router'
import { useMemo, useState } from 'react'

import { CommandPalette, buttonClassName, tv, type CommandPaletteGroup } from '@quill/ui'

import {
  queryTooLong,
  readInvalidQuery,
  useMe,
  useSearch,
  useSearchProperties,
  useSignOut,
  useWorkspace,
  useWorkspaceList,
  type SearchHit,
} from '../../lib/api/index.ts'
import {
  searchLink,
  workspaceReference,
  type DocumentLinkTarget,
} from '../../lib/routing/document-reference.ts'
import { currentEditorCommands } from './editor-commands.ts'
import { commandGroups, matchCommands, paletteCommands, type CommandAction } from './commands.ts'
import { FilterChipList } from './filter-chip-list.tsx'
import { InvalidQueryNotice } from './invalid-query-notice.tsx'
import { FILTERS, filterChips, tokenAt, withoutClause } from './search-filters.ts'
import { SearchHitDetail, searchHitLink } from './search-hit.tsx'
import {
  QUERY_TOO_LONG,
  SEARCH_PROMPT,
  SEARCH_UNAVAILABLE,
  describeResults,
  searchSections,
  type SearchSection,
} from './sections.ts'
import { useDebouncedValue } from './use-debounced-value.ts'
import { useFilterTypeahead } from './use-filter-typeahead.tsx'

export const searchDialogStyles = tv({
  slots: {
    hint: 'text-2xs text-muted',
    key: 'rounded-xs border border-border-strong bg-surface px-1 py-0.5 font-mono',
    prompt: 'text-sm text-muted',
  },
})

/**
 * How long a pause in typing means "search for this".
 *
 * Long enough that a whole word is one request rather than six, short enough
 * that it still reads as typeahead. The server's own budget for a query is
 * 300 ms (quill-plan.md §31), so the wait a person feels is this plus that.
 */
const DEBOUNCE_MS = 180

/** The option id a hit is offered under. The section is part of it: the same
 * document can be reached under two workspace segments, and `documentId` alone
 * would collide. */
function optionId(section: SearchSection, hit: SearchHit): string {
  return `${section.id}:${hit.documentId}`
}

export interface SearchDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  /** The workspace segment of the address somebody is on, when they are in one. */
  readonly workspaceSlug?: string | undefined
}

/**
 * The search palette.
 *
 * Loaded on demand by `search-provider.tsx`, which is what keeps it and
 * everything it pulls in out of the reading route's bundle.
 *
 * Two decisions worth naming:
 *
 * - **The list is derived, never stored.** What is typed is the only state
 *   here; the debounced copy drives the query, and the groups are computed
 *   from the answer on every render. There is no effect copying results into
 *   state, and so no render where the two disagree (ADR-013).
 * - **Enter navigates; it does not follow a link.** Options are the palette's
 *   own buttons, because a link inside a `role="option"` is two interactive
 *   things where assistive technology expects one. The results page, where
 *   opening a result in a new tab actually matters, renders real links.
 */
export function SearchDialog({ open, onOpenChange, workspaceSlug }: SearchDialogProps) {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const debounced = useDebouncedValue(query, DEBOUNCE_MS)

  // Already in the cache whenever there is a workspace in the address: the
  // shell's loader awaited it before anything inside rendered (ADR-035).
  const workspace = useWorkspace(workspaceSlug).data
  // No `limit`: `useSearch` already asks for the palette's page size.
  const results = useSearch({ query: debounced, workspaceId: workspace?.id ?? null })
  const properties = useSearchProperties(workspace?.id ?? null)

  // The commands: where to go and what to do, from anywhere (`commands.ts`).
  // Matched against what is typed *now*, not the debounced copy: they are
  // local, so there is nothing to wait for.
  const me = useMe().data
  const workspaces = useWorkspaceList().data
  const signOut = useSignOut()
  // Asked of the open editor each time the palette is drawn, not remembered: what it can do
  // depends on where the cursor is *now* (`editor-commands.ts`).
  const editorCommands = open ? currentEditorCommands() : []
  const commands = paletteCommands({
    isInstanceAdmin: me?.isInstanceAdmin === true,
    workspaces: workspaces ?? [],
    editor: editorCommands,
  })
  const matchedCommands = matchCommands(commands, query)
  const actions = new Map(matchedCommands.map((command) => [command.id, command.action]))

  const sections = useMemo(
    () => searchSections(results.data === undefined ? [] : [results.data], workspace ?? null),
    [results.data, workspace],
  )

  const { groups, targets } = useMemo(() => {
    const destinations = new Map<string, DocumentLinkTarget>()
    const rendered: CommandPaletteGroup[] = sections.map((section) => ({
      id: section.id,
      label: section.label,
      options: section.hits.map((hit) => {
        const id = optionId(section, hit)
        destinations.set(id, searchHitLink(section.workspaceSlug, hit))
        // The title alone is the option's name; everything else describes it,
        // so the arrow keys announce "Regional failover" rather than the whole
        // snippet (`search-hit.tsx`).
        return { id, label: hit.title, detail: <SearchHitDetail hit={hit} density="compact" /> }
      }),
    }))
    return { groups: rendered, targets: destinations }
  }, [sections])

  // Commands first: a handful of named places that answer at once, then the
  // documents, which take a round trip.
  const answerGroups = [...commandGroups(matchedCommands), ...groups]

  // The palette does not expose its caret, so the token being typed is the last
  // one — which is where somebody typing a query is nearly always typing. Its
  // suggestions come before everything else: they complete the query, and the
  // rest answer it.
  const typeahead = useFilterTypeahead({
    text: query,
    caret: query.length,
    workspaceId: workspace?.id ?? null,
    properties,
  })
  const allGroups = [...typeahead.groups, ...answerGroups]
  const chips = filterChips(query, properties)
  // Half-way through `team:`, with its values on offer, the server's "nothing
  // after the colon" is the very thing the values are for, not a mistake to
  // be told about. A filter with no values to offer (`owner:`) still is.
  const finishing = tokenAt(query, query.length)
  const offeringValues =
    finishing.key !== null &&
    finishing.value === '' &&
    FILTERS.some((filter) => filter.key === finishing.key && filter.suggests)

  const typed = query.trim()
  /**
   * The query the answer on screen is actually about.
   *
   * Every notice is written from this rather than from what is in the box:
   * `invalid` carries an offset into the query the *server* refused, so slicing
   * the live text at it would mark the wrong character of a different string,
   * and "nothing matched" said about a query that has not been sent yet is
   * simply untrue. The box's own value stays `query`, because that is what is
   * being typed.
   */
  const answering = debounced.trim()
  /** A keystroke is waiting out the debounce, so what is on screen is not the answer to it. */
  const settling = typed !== answering
  const invalid = readInvalidQuery(results.error)
  const styles = searchDialogStyles()

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      title="Search documentation"
      inputLabel="Search documentation"
      placeholder="Search documentation"
      description="Places to go and results appear as you type. Use the up and down arrows to move between them and Enter to open one."
      value={query}
      onValueChange={setQuery}
      groups={allGroups}
      // Busy for the whole wait, not just the request: between a keystroke and
      // the debounce firing there is nothing in flight, and a field that drops
      // `aria-busy` there presents the previous query's hits as the answer to
      // this one (`docs/design/feedback.md`).
      busy={results.isFetching || settling}
      renderFilters={({ focusField }) =>
        chips.length === 0 ? undefined : (
          <FilterChipList
            chips={chips}
            onRemove={(chip) => {
              setQuery(withoutClause(query, chip.clause, properties))
              focusField()
            }}
          />
        )
      }
      onSelect={(id) => {
        // Completing a filter edits the query and keeps the palette open: it
        // is a step toward a search, not somewhere to go.
        const edit = typeahead.accept(id)
        if (edit !== undefined) {
          setQuery(edit.text)
          return
        }
        const action = actions.get(id)
        if (action !== undefined) {
          onOpenChange(false)
          run(action)
          return
        }
        const target = targets.get(id)
        /* v8 ignore next -- every option's id was put in the map beside it. */
        if (target === undefined) return
        onOpenChange(false)
        void navigate(target)
      }}
      notice={notice()}
      footer={footer()}
      {...(status() === undefined ? {} : { status: status() })}
    />
  )

  /** What choosing a command does. The router spells every address (ADR-035). */
  function run(action: CommandAction): void {
    switch (action.kind) {
      case 'home':
        void navigate({ to: '/' })
        return
      case 'workspace':
        void navigate({ to: '/w/$workspaceSlug', params: { workspaceSlug: action.workspaceSlug } })
        return
      case 'organisation':
        void navigate({ to: action.to })
        return
      case 'sign-out':
        signOut.mutate()
        return
      case 'editor':
        action.run()
        return
    }
  }

  /** Whether the answer on screen is the one the box is asking for. */
  function settled(): boolean {
    return !settling && !results.isPending && !results.isFetching
  }

  function notice() {
    // The live query, not the settled one: clearing the box goes back to the
    // prompt at once rather than 180 ms later, and nothing is pending.
    if (typed === '') {
      return <p className={styles.prompt()}>{SEARCH_PROMPT}</p>
    }
    if (queryTooLong(typed)) {
      return <p className={styles.prompt()}>{QUERY_TOO_LONG}</p>
    }
    // Everything below describes an answer, so it waits for one. While a
    // keystroke is settling, the field is busy and the last answer stands.
    if (!settled()) return undefined
    if (invalid !== undefined) {
      return offeringValues && invalid.kind === 'empty-filter-value' ? undefined : (
        <InvalidQueryNotice query={answering} invalid={invalid} />
      )
    }
    if (results.isError) {
      return (
        <p role="alert" className={styles.prompt()}>
          {SEARCH_UNAVAILABLE}
        </p>
      )
    }
    if (answerGroups.length === 0) {
      return <p className={styles.prompt()}>Nothing matched “{answering}”.</p>
    }
    return undefined
  }

  /**
   * What a screen reader is told once an answer has settled, and nothing at all
   * while one is on the way — which is what stops it chattering per keystroke.
   */
  function status(): string | undefined {
    if (typed === '' || !settled()) return undefined
    if (invalid !== undefined || results.isError) return undefined
    return describeResults(sections)
  }

  function footer() {
    return (
      <>
        <p className={styles.hint()}>
          <kbd className={styles.key()}>↑</kbd> <kbd className={styles.key()}>↓</kbd> to move,{' '}
          <kbd className={styles.key()}>↵</kbd> to open, <kbd className={styles.key()}>esc</kbd> to
          close
        </p>
        {/* Only inside a workspace: the results page is a place in one, and a
            control that cannot go anywhere is not rendered at all
            (`docs/design/feedback.md`). */}
        {workspace === undefined || typed === '' || queryTooLong(typed) ? undefined : (
          <Link
            {...searchLink(workspaceReference(workspace), typed)}
            className={buttonClassName({ variant: 'secondary', size: 'sm' })}
            onClick={() => {
              onOpenChange(false)
            }}
          >
            See all results
          </Link>
        )}
      </>
    )
  }
}
