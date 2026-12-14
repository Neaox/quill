import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'

import type { LinkComponent } from '@quill/ui'

import { RouterLink } from '../../lib/routing/router-link.tsx'
import { request, useApiClient } from '../../lib/api/index.ts'
import { tableOfContentsStyles } from './table-of-contents.tsx'

/**
 * "Related" and "Referenced by" beside a page (ADR-031, "Backlinks and related
 * documents"; `docs/design/chrome.md`): the pages that share its tags, and the
 * pages whose bodies link to it. Its own chunk, like the other things a page
 * offers after it has been read (quill-plan.md section 31), and drawn in the
 * quiet voice of "On this page" above it, whose styles it shares.
 *
 * The server names only pages this reader may open, so every title here is
 * one they can follow. A list with nothing in it is left out, with its
 * heading, and so is the whole column when both are empty: a page nobody
 * links to and that shares no tag shows nothing rather than two empty headings.
 */

export interface RelatedPageLink {
  readonly documentId: string
  readonly title: string
  readonly href: string
}

/** How many referencing pages show before "Show all": the first few, not an index. */
export const REFERENCED_BY_SHOWN = 5

const counts = new Intl.NumberFormat()

/** Where the column sits under the page, on a phone, a link is a 44 pixel target. */
const PHONE_TARGET = 'max-md:flex max-md:min-h-11 max-md:items-center'

export interface DocumentRelationsPanelProps {
  readonly documentId: string
}

export function DocumentRelationsPanel({ documentId }: DocumentRelationsPanelProps) {
  const client = useApiClient()
  const relations = useQuery({
    queryKey: ['document-relations', documentId] as const,
    queryFn: ({ signal }) =>
      request(
        client.GET('/api/documents/{id}/relations', {
          params: { path: { id: documentId } },
          signal,
        }),
      ),
    // What links here changes when anybody publishes: worth asking again when
    // the page is next opened, not on every focus.
    staleTime: 60_000,
  })
  // Supplementary: while it is on its way, or if it cannot be had, nothing is
  // shown, and the page reads exactly as it did.
  if (relations.data === undefined) return undefined
  return <RelationsLists {...relations.data} />
}

export function RelationsLists({
  related,
  referencedBy,
  linkComponent = RouterLink,
}: {
  readonly related: readonly RelatedPageLink[]
  readonly referencedBy: readonly RelatedPageLink[]
  /** How a page is linked: the router's in the app, plain anchors where there is no router. */
  readonly linkComponent?: LinkComponent
}) {
  if (related.length === 0 && referencedBy.length === 0) return undefined
  return (
    <>
      {related.length === 0 ? undefined : (
        <PageList heading="Related" pages={related} linkComponent={linkComponent} />
      )}
      {referencedBy.length === 0 ? undefined : (
        <ReferencedBy pages={referencedBy} linkComponent={linkComponent} />
      )}
    </>
  )
}

function ReferencedBy({
  pages,
  linkComponent,
}: {
  readonly pages: readonly RelatedPageLink[]
  readonly linkComponent: LinkComponent
}) {
  const [all, setAll] = useState(false)
  const more = pages.length > REFERENCED_BY_SHOWN
  const styles = tableOfContentsStyles()
  return (
    <PageList
      heading={`Referenced by · ${counts.format(pages.length)}`}
      pages={all || !more ? pages : pages.slice(0, REFERENCED_BY_SHOWN)}
      linkComponent={linkComponent}
    >
      {more ? (
        <button
          type="button"
          aria-expanded={all}
          className={styles.link({ className: `w-full text-start ${PHONE_TARGET}` })}
          onClick={() => {
            setAll((shown) => !shown)
          }}
        >
          {all ? 'Show fewer' : `Show all ${counts.format(pages.length)}`}
        </button>
      ) : undefined}
    </PageList>
  )
}

function PageList({
  heading,
  pages,
  linkComponent: LinkElement,
  children,
}: {
  readonly heading: string
  readonly pages: readonly RelatedPageLink[]
  readonly linkComponent: LinkComponent
  readonly children?: React.ReactNode
}) {
  const id = useId()
  const styles = tableOfContentsStyles()
  return (
    <nav aria-labelledby={id} className={styles.root()}>
      <h2 id={id} className={styles.heading()}>
        {heading}
      </h2>
      <ul className={styles.list()}>
        {pages.map((page) => (
          <li key={page.documentId}>
            <LinkElement to={page.href} className={styles.link({ className: PHONE_TARGET })}>
              {page.title}
            </LinkElement>
          </li>
        ))}
        {children === undefined ? undefined : <li>{children}</li>}
      </ul>
    </nav>
  )
}
