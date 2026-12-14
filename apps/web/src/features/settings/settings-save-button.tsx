import { useId } from 'react'

import { Button, Tooltip } from '@quill/ui'

export interface SettingsSaveButtonProps {
  /** On a phone's action bar: the 44-pixel touch size rather than the top bar's small one. */
  readonly compact: boolean
  readonly dirty: boolean
  /** False while a field has a problem; its message is beside the field. */
  readonly valid?: boolean
  readonly pending: boolean
  readonly onSave: () => void
}

/** Why Save cannot act, in the words that say what would let it. */
export function saveBlockedReason(dirty: boolean, valid: boolean): string | undefined {
  if (!dirty) return 'No changes to save'
  if (!valid) return 'Fix the marked fields to save'
  return undefined
}

/**
 * A settings screen's Save: busy while the write is in flight, and disabled
 * *with its reason* until there is something valid to save.
 *
 * Save is a control people reach for, so it never vanishes or goes inert
 * (`docs/design/feedback.md`, "Disable or hide"): it is `aria-disabled`,
 * which keeps it focusable, and the reason is its accessible description and
 * its tooltip. That replaces the "nothing to save" sentence every screen used
 * to print above its form.
 */
export function SettingsSaveButton({
  compact,
  dirty,
  valid = true,
  pending,
  onSave,
}: SettingsSaveButtonProps) {
  const reasonId = useId()
  const reason = saveBlockedReason(dirty, valid)
  const button = (
    <Button
      size={compact ? 'xl' : 'sm'}
      loading={pending}
      aria-disabled={reason === undefined ? undefined : true}
      aria-describedby={reason === undefined ? undefined : reasonId}
      onClick={() => {
        if (reason === undefined) onSave()
      }}
    >
      Save
    </Button>
  )

  // One tree whether or not Save can act, so the button is never remounted
  // under focus when a save completes and it becomes blocked again.
  return (
    <>
      <Tooltip content={reason ?? 'Saves these settings as a new revision'}>{button}</Tooltip>
      <span id={reasonId} hidden>
        {reason}
      </span>
    </>
  )
}
