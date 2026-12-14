import { useEffect, useRef, useState } from 'react'

import {
  COPIED_LABEL,
  COPIED_PAGE_MS,
  COPY_FAILED,
  COPY_MARKDOWN_LABEL,
  copyPendingText,
} from '@quill/design-css/copy-markdown'
import { Button, CheckIcon, ClipboardIcon } from '@quill/ui'

export interface CopyMarkdownButtonProps {
  /** The page's Markdown for reading: title first, no front matter, no notes. */
  readonly loadMarkdown: () => Promise<string>
}

type State = 'idle' | 'copied' | 'failed'

/**
 * "Copy as Markdown", at the top right of a page beside its title
 * (docs-site board): the page's published Markdown on the clipboard, ready
 * to paste into an AI chat or a ticket. The public site draws the same
 * button from a link (`@quill/design-css/copy-markdown`); what it says, and
 * how long, is that module's.
 *
 * "Copied" stays on the button for a few seconds and is announced through a
 * polite status region; a refusal, by the browser or the request, is said in
 * words beside the button and announced the same way.
 */
export function CopyMarkdownButton({ loadMarkdown }: CopyMarkdownButtonProps) {
  const [state, setState] = useState<State>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /* Synchronises the timer that takes "Copied" away with the button's life. */
  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = async (): Promise<void> => {
    clearTimeout(timer.current)
    setState('idle')
    const copied = await copyPendingText(document, loadMarkdown)
    setState(copied ? 'copied' : 'failed')
    if (copied) timer.current = setTimeout(() => setState('idle'), COPIED_PAGE_MS)
  }

  return (
    <>
      <Button
        variant="secondary"
        iconStart={state === 'copied' ? <CheckIcon /> : <ClipboardIcon />}
        onClick={() => void copy()}
        data-state={state === 'copied' ? 'copied' : undefined}
      >
        {state === 'copied' ? COPIED_LABEL : COPY_MARKDOWN_LABEL}
      </Button>
      <span role="status">
        {state === 'copied' ? <span className="sr-only">{COPIED_LABEL}</span> : undefined}
        {state === 'failed' ? (
          <span className="copy-markdown-note">{`${COPY_FAILED} Try again.`}</span>
        ) : undefined}
      </span>
    </>
  )
}
