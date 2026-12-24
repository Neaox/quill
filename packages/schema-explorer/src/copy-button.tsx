import { useState } from 'react'

import { Button, CopyIcon } from '@quill/ui'

import { writeClipboard } from './clipboard.ts'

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
        void writeClipboard(() => text).then((copied) => setOutcome(copied ? 'copied' : 'failed'))
      }}
      onBlur={() => setOutcome('idle')}
    >
      <span aria-live="polite">{label}</span>
    </Button>
  )
}
