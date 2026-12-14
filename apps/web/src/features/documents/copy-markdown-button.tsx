import { useEffect, useRef, useState } from 'react'

import {
  COPIED_LABEL,
  COPIED_PAGE_MS,
  COPY_FAILED,
  COPY_MARKDOWN_LABEL,
} from '@quill/design-css/copy-markdown-markup'
import { Button, CheckIcon } from '@quill/ui'

import type { ApiClient } from '@quill/api-client'
import { importOnDemand } from '../../lib/on-demand-imports.ts'

/** The copying itself, fetched when the button is drawn: most readers never press it. */
const copying = () => importOnDemand(() => import('@quill/design-css/copy-markdown'))

/** The clipboard drawn on the kit's 16 pixel grid; the public site's link draws the same paths. */
function ClipboardGlyph() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4 shrink-0"
    >
      <rect x="3.25" y="3" width="9.5" height="10.75" rx="1.5" />
      <rect x="6" y="1.75" width="4" height="2.5" rx="0.75" />
      <path d="M6 8h4M6 10.75h2.5" />
    </svg>
  )
}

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
  /* Starts the fetch of the copying code, so a press finds it there and writes to the clipboard
     inside the same gesture. */
  useEffect(() => {
    void copying()
  }, [])

  const copy = async (): Promise<void> => {
    clearTimeout(timer.current)
    setState('idle')
    const { copyPendingText } = await copying()
    const copied = await copyPendingText(document, loadMarkdown)
    setState(copied ? 'copied' : 'failed')
    if (copied) timer.current = setTimeout(() => setState('idle'), COPIED_PAGE_MS)
  }

  return (
    <>
      <Button
        variant="secondary"
        iconStart={state === 'copied' ? <CheckIcon /> : <ClipboardGlyph />}
        onClick={() => void copy()}
        data-state={state === 'copied' ? 'copied' : undefined}
      >
        {state === 'copied' ? COPIED_LABEL : COPY_MARKDOWN_LABEL}
      </Button>
      <span role="status">
        {state === 'copied' ? <span className="sr-only">{COPIED_LABEL}</span> : undefined}
        {state === 'failed' ? (
          <span className="text-xs text-danger">{`${COPY_FAILED} Try again.`}</span>
        ) : undefined}
      </span>
    </>
  )
}

/** Where the Markdown comes from: a document the reader signed in to, or a page of a share link. */
export type CopyMarkdownSource =
  | { readonly kind: 'document'; readonly documentId: string }
  | { readonly kind: 'share'; readonly token: string; readonly reference?: string | undefined }

export interface CopyMarkdownProps {
  readonly source: CopyMarkdownSource
  /** Handed in, not read from context here: the chunk this lives in imports nothing of the API layer. */
  readonly client: ApiClient
}

/**
 * The button wired to its source. The requests live here, in the chunk the
 * button is fetched in, so the reading route carries none of them.
 *
 * A document is read through the content route's reading form, which the
 * server trims (`GET /content?for=reading`) and which is always the head
 * revision. A shared page is read from its link's own Markdown route, without
 * credentials like every request on that surface; each press is one audited
 * use of the link, so nothing is fetched ahead of it, and a refusal is the one
 * `404` and surfaces as a failed copy.
 */
export function CopyMarkdown({ source, client }: CopyMarkdownProps) {
  const loadMarkdown = async (): Promise<string> => {
    if (source.kind === 'document') {
      // Not `request`: a failure here is a failed copy, whatever its status, and
      // that module is the reading route's, not this chunk's.
      const { data } = await client.GET('/api/documents/{id}/content', {
        params: { path: { id: source.documentId }, query: { for: 'reading' } },
      })
      if (data === undefined) throw new Error('The Markdown could not be read')
      return data.markdown
    }
    const token = encodeURIComponent(source.token)
    const path =
      source.reference === undefined
        ? `/api/share/${token}/markdown`
        : `/api/share/${token}/documents/${encodeURIComponent(source.reference)}/markdown`
    const response = await fetch(path, {
      credentials: 'omit',
      headers: { accept: 'text/markdown' },
    })
    if (!response.ok) throw new Error(`Markdown request answered ${response.status}`)
    return response.text()
  }
  return <CopyMarkdownButton loadMarkdown={loadMarkdown} />
}
