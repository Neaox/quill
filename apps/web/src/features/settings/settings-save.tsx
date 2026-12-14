import type { ComponentType, ReactNode } from 'react'

import { Button, tv } from '@quill/ui'

import { SettingsActionBar } from './settings-action-bar.tsx'
import { SettingsActions } from './settings-frame.tsx'
import { SettingsSaveButton } from './settings-save-button.tsx'

const saveStyles = tv({
  slots: {
    status: 'min-w-0 grow truncate text-sm font-medium text-foreground',
  },
})

export interface SettingsSaveProps {
  /** Names the phone's action bar as a region: "Layout actions". */
  readonly label: string
  /** Below the compact breakpoint: the bar at the bottom rather than the page's top bar. */
  readonly compact: boolean
  readonly dirty: boolean
  /** False while a field has a problem; its message is beside the field. */
  readonly valid?: boolean
  readonly pending: boolean
  readonly onSave: () => void
  /** Puts the form back to what is saved. */
  readonly onDiscard: () => void
  /**
   * Where the desktop actions are drawn: the settings frame's page bar by
   * default, or the workspace shell's (`ShellActions`).
   */
  readonly slot?: ComponentType<{ readonly children: ReactNode }>
}

/**
 * The one save model every settings screen uses.
 *
 * - **On a desktop**, Save sits in the page's top bar, where it always is,
 *   disabled with its reason until there is something valid to save
 *   (`SettingsSaveButton`). Discard appears beside it once something has
 *   changed: it only means anything then, and its arrival is plainly caused by
 *   the edit just made (`docs/design/feedback.md`, "Disable or hide").
 * - **On a phone**, nothing until something changes, and then a bar at the
 *   bottom where the thumb is — "Unsaved changes", Discard, Save — the
 *   contextual save bar admin consoles use. A permanent bar saying "nothing
 *   to save" covered the end of every form to say nothing.
 *
 * The theme editor is the exception: its phone bar also carries the preview
 * and the doctor's verdict, so it is always there and holds
 * `SettingsSaveButton` itself.
 */
export function SettingsSave({
  label,
  compact,
  dirty,
  valid = true,
  pending,
  onSave,
  onDiscard,
  slot: Slot = SettingsActions,
}: SettingsSaveProps) {
  const styles = saveStyles()
  const save = (
    <SettingsSaveButton
      compact={compact}
      dirty={dirty}
      valid={valid}
      pending={pending}
      onSave={onSave}
    />
  )
  const discard = dirty ? (
    <Button size={compact ? 'xl' : 'sm'} variant="ghost" disabled={pending} onClick={onDiscard}>
      Discard
    </Button>
  ) : undefined

  if (compact) {
    return dirty ? (
      <SettingsActionBar label={label}>
        <p className={styles.status()}>Unsaved changes</p>
        {discard}
        {save}
      </SettingsActionBar>
    ) : undefined
  }

  return (
    <Slot>
      {discard}
      {save}
    </Slot>
  )
}
