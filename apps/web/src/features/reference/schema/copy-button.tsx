import { useState } from 'react'

import { Button, CopyIcon } from '@quill/ui'

/** Copies a piece of text, and says whether it did. */
export function CopyButton({
  text,
  children,
}: {
  readonly text: string
  readonly children: string
}) {
  const [outcome, setOutcome] = useState<'idle' | 'copied' | 'failed'>('idle')
  const label = outcome === 'idle' ? children : outcome === 'copied' ? 'Copied' : 'Copy failed'
  return (
    <Button
      variant="secondary"
      size="sm"
      iconStart={<CopyIcon />}
      onClick={() => {
        // Absent outside a secure context, where this rejects like any other refusal.
        void Promise.resolve()
          .then(() => navigator.clipboard.writeText(text))
          .then(
            () => setOutcome('copied'),
            () => setOutcome('failed'),
          )
      }}
      onBlur={() => setOutcome('idle')}
    >
      <span aria-live="polite">{label}</span>
    </Button>
  )
}
