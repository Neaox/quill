/** The key to the drawing, and the keyboard shortcuts. */
import { Button, CloseIcon, Dialog } from '@quill/ui'

import { KeyMark } from '../key-mark.tsx'
import { KEY_NAMES } from '../keys.ts'
import { markAt, type Cardinality } from './lines.ts'

const MARKS: readonly (readonly [Cardinality, string])[] = [
  ['exactlyOne', 'Exactly one row'],
  ['zeroOne', 'One row or none'],
  ['zeroMany', 'Any number of rows'],
]

export function Legend({
  domains,
  onClose,
}: {
  /** The domains on the canvas and their colours. */
  readonly domains: readonly (readonly [string, number])[]
  readonly onClose: () => void
}) {
  return (
    <aside
      aria-label="Legend"
      className="absolute end-2 bottom-8 z-20 flex max-h-[calc(100%-4rem)] w-52 flex-col gap-2 overflow-y-auto rounded-lg border border-border-strong bg-surface-raised p-3 text-2xs shadow-overlay"
    >
      <div className="flex items-center justify-between">
        <h4 className="section-label">Legend</h4>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close the legend">
          <CloseIcon />
        </Button>
      </div>
      <ul className="flex flex-col gap-1 text-foreground">
        {MARKS.map(([kind, label]) => {
          const mark = markAt({ x: 40, y: 8, out: -1 }, kind)
          return (
            <li key={kind} className="flex items-center gap-2">
              <svg aria-hidden="true" width="40" height="16" className="schema-key shrink-0">
                <path d={`M0 8h40${mark.lines}`} />
                {mark.ring === undefined ? null : (
                  <circle cx={mark.ring.x} cy={mark.ring.y} r={3.5} />
                )}
              </svg>
              {label}
            </li>
          )
        })}
      </ul>
      <dl className="grid grid-cols-[2rem_1fr] items-center gap-x-2 gap-y-1 text-muted">
        {(['pk', 'fk'] as const).map((kind) => (
          <div key={kind} className="contents">
            <dt aria-hidden="true">
              <KeyMark kind={kind} />
            </dt>
            <dd>{KEY_NAMES[kind]}</dd>
          </div>
        ))}
        <dt className="font-mono font-semibold">?</dt>
        <dd>Can be null</dd>
      </dl>
      {domains.length === 0 ? null : (
        <ul aria-label="Domain colours" className="flex flex-col gap-1 border-t border-border pt-2">
          {domains.map(([name, hue]) => (
            <li key={name} className="flex items-center gap-2 text-foreground">
              <span data-hue={hue} aria-hidden="true" className="schema-swatch size-3 rounded-sm" />
              {name}
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}

export const SHORTCUTS: readonly (readonly [string, string])[] = [
  ['F', 'Find or add a table'],
  ['Tab', 'Move between tables'],
  ['Enter', 'Select the focused table'],
  ['Shift + Enter', 'Add it to the selection'],
  ['Arrow keys', 'Move the selected tables (Shift for bigger steps)'],
  ['E / C', 'Expand or collapse joined tables'],
  ['P', 'Pin or unpin'],
  ['H', 'Hide'],
  ['I', 'Isolate with its neighbours'],
  ['Ctrl + A', 'Select every table'],
  ['L', 'Lay out again'],
  ['0', 'Fit everything'],
  ['+ / −', 'Zoom'],
  ['Ctrl + Z', 'Undo'],
  ['Ctrl + Shift + Z', 'Redo'],
  ['Esc', 'Clear the selection'],
  ['?', 'This list'],
]

export function Shortcuts({
  open,
  onOpenChange,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog
      title="Keyboard shortcuts"
      description="They work while the canvas or its toolbar has focus."
      open={open}
      onOpenChange={onOpenChange}
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
        {SHORTCUTS.map(([keys, what]) => (
          <div key={keys} className="contents">
            <dt>
              <kbd className="font-mono text-foreground">{keys}</kbd>
            </dt>
            <dd className="text-muted">{what}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}
