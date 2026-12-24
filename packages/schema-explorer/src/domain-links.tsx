import { cx } from '@quill/ui'

import { CORE, domainName, STANDALONE, type DomainSummary } from './grouping.ts'
import { plural } from './plural.ts'
import { linkClass, ViewLink } from './navigation.tsx'

/** More cards than this is a list again, which the domains below already are. */
const MOST_SHOWN = 9
const MOST_NEIGHBOURS = 4
const NAMED_HUBS = 3

/** Standalone and core tables are no group anybody works in. */
const grouped = ({ domain }: { readonly domain: DomainSummary['domain'] }): boolean =>
  domain.label !== STANDALONE && domain.label !== CORE

const linksOf = (summary: DomainSummary): number =>
  summary.internal + summary.linked.reduce((sum, link) => sum + link.count, 0)

/**
 * The most connected domains, each with the domains it works with: a bar and a
 * number for the foreign keys between the two.
 */
export function DomainLinks({
  summaries,
  hubs,
}: {
  readonly summaries: readonly DomainSummary[]
  /** Tables nearly everything references, whose links are left out. */
  readonly hubs: readonly string[]
}) {
  const shown = summaries
    .filter(grouped)
    .map((summary) => ({
      ...summary,
      linked: summary.linked.filter(grouped),
    }))
    .filter((summary) => summary.linked.length > 0)
    .toSorted((left, right) => linksOf(right) - linksOf(left))
    .slice(0, MOST_SHOWN)
  if (shown.length < 2) return null
  const most = Math.max(...shown.flatMap((summary) => summary.linked.map((link) => link.count)))
  const named = hubs.slice(0, NAMED_HUBS).join(', ')

  return (
    <section aria-labelledby="schema-map" className="flex flex-col gap-3">
      <div>
        <h3 id="schema-map" className="text-base font-semibold text-foreground">
          How domains connect
        </h3>
        <p className="max-w-2xl text-xs text-muted">
          Each card is a group of tables. A bar is the number of foreign keys joining it to another
          group.
          {hubs.length === 0
            ? ''
            : ` Links to ${named}${hubs.length > NAMED_HUBS ? ' and other tables that nearly everything references' : ''} are left out.`}
        </p>
      </div>
      <ul className="grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-3">
        {shown.map((summary) => (
          <li
            key={summary.domain.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-3"
          >
            <p className="flex items-baseline justify-between gap-2">
              <ViewLink
                to={{ view: 'graph', domain: summary.domain.id }}
                className={cx(linkClass, 'text-sm font-semibold')}
              >
                {domainName(summary.domain)}
              </ViewLink>
              <span className="section-count text-2xs">
                {plural(summary.domain.tables.length, 'table')}
              </span>
            </p>
            <ul
              aria-label={`Joined to ${domainName(summary.domain)}`}
              className="flex flex-col gap-1"
            >
              {summary.linked.slice(0, MOST_NEIGHBOURS).map((link) => (
                <li
                  key={link.domain.id}
                  className="grid grid-cols-[minmax(0,1fr)_3.5rem_1.75rem] items-center gap-2 text-xs"
                >
                  <span className="truncate text-foreground-soft">{domainName(link.domain)}</span>
                  <svg aria-hidden="true" className="h-1.5 w-full rounded-full bg-surface">
                    <rect
                      width={`${Math.max(8, (link.count / most) * 100)}%`}
                      height="100%"
                      rx="3"
                      className="fill-accent/70"
                    />
                  </svg>
                  <span className="text-end text-2xs text-muted tabular-nums">
                    {link.count}
                    <span className="sr-only"> foreign keys</span>
                  </span>
                </li>
              ))}
            </ul>
            {summary.linked.length > MOST_NEIGHBOURS ? (
              <p className="text-2xs text-muted">
                and {plural(summary.linked.length - MOST_NEIGHBOURS, 'other group')}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
