/** The canvas's controls: one bar lying on the drawing, wrapping where there is no room. */
import type { Ref } from 'react'

import { Button, ChevronDownIcon, MenuButton, type MenuSection } from '@quill/ui'

import type { Domain } from '../grouping.ts'
import type { Database } from '../model.ts'
import { TableFinder } from './table-finder.tsx'

export function Toolbar({
  database,
  domains,
  present,
  finderRef,
  onPick,
  onDomain,
  onUndo,
  onRedo,
  onRelayout,
  multiple,
  onMultiple,
  view,
  share,
  onHelp,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly present: ReadonlySet<string>
  readonly finderRef: Ref<HTMLInputElement>
  readonly onPick: (table: string) => void
  readonly onDomain: (domain: string) => void
  readonly onUndo: (() => void) | undefined
  readonly onRedo: (() => void) | undefined
  readonly onRelayout: () => void
  /** Whether a press adds to the selection, for a screen with no Shift key. */
  readonly multiple: boolean
  readonly onMultiple: () => void
  readonly view: readonly MenuSection[]
  readonly share: readonly MenuSection[]
  readonly onHelp: () => void
}) {
  return (
    <div
      role="group"
      aria-label="Canvas controls"
      className="pointer-events-auto flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg border border-border bg-surface-raised p-1 shadow-raised"
    >
      <div className="w-60 max-w-full max-md:w-full">
        <TableFinder
          database={database}
          domains={domains}
          present={present}
          onPick={onPick}
          onDomain={onDomain}
          inputRef={finderRef}
        />
      </div>
      {/* One row that scrolls on a phone, so the drawing keeps the screen. */}
      <div className="flex min-w-0 items-center gap-1 p-0.5 max-md:w-full max-md:overflow-x-auto">
        <Button variant="ghost" size="sm" disabled={onUndo === undefined} onClick={onUndo}>
          Undo
        </Button>
        <Button variant="ghost" size="sm" disabled={onRedo === undefined} onClick={onRedo}>
          Redo
        </Button>
        <Button variant="ghost" size="sm" onClick={onRelayout}>
          Re-layout
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={multiple}
          onClick={onMultiple}
          className="aria-pressed:bg-accent-subtle aria-pressed:text-foreground"
        >
          Select several
        </Button>
        <MenuButton label="View options" sections={view}>
          View <ChevronDownIcon />
        </MenuButton>
        <MenuButton label="Export and share" sections={share}>
          Export <ChevronDownIcon />
        </MenuButton>
        <Button variant="ghost" size="sm" onClick={onHelp} aria-label="Keyboard shortcuts">
          ?
        </Button>
      </div>
    </div>
  )
}
