/** The canvas's controls, wrapping onto more rows where there is no room. */
import type { ReactNode, Ref } from 'react'

import { Button, ChevronDownIcon, MenuButton, SelectField, type MenuSection } from '@quill/ui'

import type { Domain } from '../grouping.ts'
import type { Database } from '../model.ts'
import { TableFinder } from './table-finder.tsx'

export function Toolbar({
  database,
  domains,
  domain,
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
  children,
}: {
  readonly database: Database
  readonly domains: readonly Domain[]
  readonly domain: string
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
  readonly children?: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label="Canvas controls"
      className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-end"
    >
      <div className="min-w-0 md:w-64">
        <TableFinder database={database} present={present} onPick={onPick} inputRef={finderRef} />
      </div>
      <div className="w-48 max-md:hidden">
        <SelectField
          label="Start from a domain"
          value={domain}
          onChange={(event) => onDomain(event.target.value)}
        >
          <option value="">Choose a domain</option>
          {domains.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id} ({item.tables.length})
            </option>
          ))}
        </SelectField>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1 p-0.5">
        <Button variant="secondary" size="sm" disabled={onUndo === undefined} onClick={onUndo}>
          Undo
        </Button>
        <Button variant="secondary" size="sm" disabled={onRedo === undefined} onClick={onRedo}>
          Redo
        </Button>
        <Button variant="secondary" size="sm" onClick={onRelayout}>
          Re-layout
        </Button>
        <Button
          variant="secondary"
          size="sm"
          aria-pressed={multiple}
          onClick={onMultiple}
          className="aria-pressed:border-accent aria-pressed:bg-accent-subtle"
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
        {children}
      </div>
    </div>
  )
}
