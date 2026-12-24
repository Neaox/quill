import { domainName, type DomainSummary } from './grouping.ts'
import { plural } from './plural.ts'
import { ViewLink } from './navigation.tsx'

/** More domains than this make a grid nobody can read across. */
const MOST_MAPPED = 10

const linksOf = (summary: DomainSummary): number =>
  summary.internal + summary.linked.reduce((sum, link) => sum + link.count, 0)

const between = (row: DomainSummary, column: DomainSummary): number =>
  row === column
    ? row.internal
    : (row.linked.find((link) => link.domain.id === column.domain.id)?.count ?? 0)

/**
 * The most connected domains against each other: how many foreign keys join
 * each pair. Hub tables are left out, as they join everything to everything.
 */
export function DomainMap({ summaries }: { readonly summaries: readonly DomainSummary[] }) {
  const shown = summaries
    // The leftovers of each schema are not a domain anybody works in.
    .filter((summary) => summary.domain.label !== 'other' && linksOf(summary) > 0)
    .toSorted((left, right) => linksOf(right) - linksOf(left))
    .slice(0, MOST_MAPPED)
  if (shown.length < 2) return null
  const most = Math.max(...shown.flatMap((row) => shown.map((column) => between(row, column))))

  return (
    <section aria-labelledby="schema-map" className="flex flex-col gap-3">
      <div>
        <h3 id="schema-map" className="text-base font-semibold text-foreground">
          How domains connect
        </h3>
        <p className="text-xs text-muted">
          Foreign keys between the most connected domains, leaving out links to hub tables.
        </p>
      </div>
      <table className="w-full max-w-2xl table-fixed border-collapse text-2xs">
        <caption className="sr-only">Foreign keys between domains</caption>
        <thead>
          <tr>
            <td className="w-28 @lg:w-44">
              <span className="sr-only">Domain</span>
            </td>
            {shown.map((summary, index) => (
              <th key={summary.domain.id} scope="col" className="py-1 font-medium text-muted">
                <span aria-hidden="true">{index + 1}</span>
                <span className="sr-only">{summary.domain.id}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, index) => (
            <tr key={row.domain.id} className="border-t border-border/60">
              <th scope="row" className="truncate py-1 pe-2 text-start font-normal">
                <span aria-hidden="true" className="me-1 text-muted">
                  {index + 1}
                </span>
                <ViewLink to={{ view: 'graph', domain: row.domain.id }} title={row.domain.id}>
                  {domainName(row.domain)}
                </ViewLink>
              </th>
              {shown.map((column) => {
                const count = between(row, column)
                return (
                  <td
                    key={column.domain.id}
                    title={
                      count === 0
                        ? undefined
                        : `${row.domain.id} and ${column.domain.id}: ${plural(count, 'key')}`
                    }
                    data-linked={count > 0}
                    data-heavy={count > most / 3}
                    data-self={row === column}
                    className="py-1 text-center text-foreground tabular-nums data-[heavy=true]:font-semibold data-[linked=true]:bg-accent-subtle data-[self=true]:border data-[self=true]:border-border-strong"
                  >
                    {count === 0 ? '' : count}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
