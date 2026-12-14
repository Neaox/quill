import { useState } from 'react'

import { describeInterval, reviewFreshness, tagQuery, verificationLapsed } from '@quill/domain'
import {
  Block,
  DocumentByline,
  LayoutGrid,
  SupersededBanner,
  type BylineLifecycle,
  type LinkComponent,
} from '@quill/ui'

import type { DocumentEnvelope, SharedDocument } from '../../../lib/api/index.ts'
import { RouterLink } from '../../../lib/routing/router-link.tsx'
import { now as wallClock } from '../../../lib/time/clock.ts'

/**
 * The byline under a document's title, from what the server says the
 * published revision states about itself (`docs/design/properties.md`), and
 * for a deprecated document the banner above the page that says so.
 *
 * The reading route carries this, so it is light on purpose: `DocumentByline`
 * and `SupersededBanner` from the design system and a few pure functions from
 * the domain, nothing from the editor.
 */

type Facts = DocumentEnvelope['facts']
type PublicFacts = SharedDocument['facts']
type Lifecycle = NonNullable<Facts['lifecycle']> | NonNullable<PublicFacts['lifecycle']>

/** A calendar date from front matter, as the instant at the start of its day in UTC. */
function day(value: string | undefined): Date | undefined {
  return value === undefined ? undefined : new Date(`${value}T00:00:00Z`)
}

/**
 * The lifecycle as the byline draws it. A verification lapses when the
 * review it promised is overdue (`verificationLapsed`), worked out here at
 * the moment it is shown, because the file never changes when it happens.
 */
function bylineLifecycle(
  lifecycle: Lifecycle | undefined,
  dueAt: Date | undefined,
  now: Date,
): BylineLifecycle | undefined {
  if (lifecycle === undefined) return undefined
  if (lifecycle.state !== 'verified') return { state: lifecycle.state }
  return {
    state: 'verified',
    by: 'verifiedBy' in lifecycle ? lifecycle.verifiedBy?.label : undefined,
    at: day(lifecycle.verifiedAt),
    lapsed: verificationLapsed(lifecycle, dueAt, now),
  }
}

/** The banner above a deprecated document, its replacement as the server resolved it. */
function Banner({
  lifecycle,
  linkComponent,
  className,
}: {
  readonly lifecycle: Lifecycle | undefined
  readonly linkComponent: LinkComponent
  readonly className?: string | undefined
}) {
  if (lifecycle?.state !== 'deprecated') return undefined
  const { replacement, supersededOn } = lifecycle
  return (
    <SupersededBanner
      supersededOn={supersededOn}
      replacement={
        replacement === undefined
          ? undefined
          : { target: { to: replacement.href }, title: replacement.title }
      }
      linkComponent={linkComponent}
      className={className}
    />
  )
}

/**
 * What a member reads above a page that no longer applies: the banner, in the
 * reading grid's column and with the room the page's top has. Nothing at all
 * for a page that still applies, so it takes no room.
 */
export function FactsBanner({
  facts,
  linkComponent = RouterLink,
}: {
  readonly facts: Facts | undefined
  readonly linkComponent?: LinkComponent | undefined
}) {
  if (facts?.lifecycle?.state !== 'deprecated') return undefined
  return (
    <LayoutGrid className="pt-8">
      <Block>
        <Banner lifecycle={facts.lifecycle} linkComponent={linkComponent} />
      </Block>
    </LayoutGrid>
  )
}

/** The same for someone holding a share link: only a replacement inside the link's scope is named. */
export function PublicFactsBanner({
  facts,
  linkComponent = RouterLink,
  className,
}: {
  readonly facts: PublicFacts | undefined
  readonly linkComponent?: LinkComponent | undefined
  readonly className?: string | undefined
}) {
  if (facts?.lifecycle?.state !== 'deprecated') return undefined
  // In the reading column, like the member's banner, so its edges are the text's.
  return (
    <LayoutGrid className={className}>
      <Block>
        <Banner lifecycle={facts.lifecycle} linkComponent={linkComponent} />
      </Block>
    </LayoutGrid>
  )
}

export interface FactsBylineProps {
  readonly workspaceSlug: string
  /** Undefined while the envelope is on its way. */
  readonly facts: Facts | undefined
  readonly review: DocumentEnvelope['review'] | undefined
  /** When the head revision was published. */
  readonly updatedAt: string | undefined
  readonly now?: Date | undefined
  readonly linkComponent?: LinkComponent | undefined
  readonly className?: string | undefined
}

/** What a member reads: owners named, relative dates, tags that lead to their search. */
export function FactsByline({
  workspaceSlug,
  facts,
  review,
  updatedAt,
  now: given,
  linkComponent = RouterLink,
  className,
}: FactsBylineProps) {
  // Read once: "3 days ago" should not tick while somebody reads it.
  const [opened] = useState(() => new Date(wallClock()))
  const now = given ?? opened
  if (facts === undefined) return undefined
  const dueAt = review === null || review === undefined ? undefined : new Date(review.dueAt)
  return (
    <DocumentByline
      owners={facts.owners}
      lifecycle={bylineLifecycle(facts.lifecycle, dueAt, now)}
      type={facts.type}
      updatedAt={updatedAt === undefined ? undefined : new Date(updatedAt)}
      lastReviewed={day(facts.lastReviewed)}
      reviewDue={
        review === null || review === undefined || dueAt === undefined
          ? undefined
          : {
              at: dueAt,
              overdue: review.overdue,
              soon: !review.overdue && reviewFreshness(dueAt, now) === 'due',
            }
      }
      reviewEvery={
        facts.reviewInterval === undefined ? undefined : describeInterval(facts.reviewInterval)
      }
      tags={facts.tags}
      now={now}
      tagTarget={(tag) => ({
        to: '/w/$workspaceSlug/search',
        params: { workspaceSlug },
        search: { q: tagQuery(tag) },
      })}
      linkComponent={linkComponent}
      className={className}
    />
  )
}

/**
 * What someone holding a share link reads: the public facts only, in absolute
 * dates, and tags as words — there is no search on the other side of a link
 * (ADR-059). The server has already left out a lapsed verification.
 */
export function PublicFactsByline({
  facts,
  className,
}: {
  readonly facts: PublicFacts | undefined
  readonly className?: string | undefined
}) {
  const [opened] = useState(() => new Date(wallClock()))
  if (facts === undefined) return undefined
  return (
    <DocumentByline
      lifecycle={bylineLifecycle(facts.lifecycle, undefined, opened)}
      lastReviewed={day(facts.lastReviewed)}
      tags={facts.tags}
      className={className}
    />
  )
}
