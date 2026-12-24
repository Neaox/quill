/** Identifiers and the columns a key joins, set out one fact to a line. */
import { Fragment } from 'react'

/** An identifier that breaks after `_` and `.`, not part way through a word. */
export function Name({ children }: { readonly children: string }) {
  return (
    <>
      {children.split(/(?<=[_.])/).map((part, index) => (
        // The parts of one name never change place.
        // oxlint-disable-next-line react/no-array-index-key
        <Fragment key={index}>
          {index === 0 ? null : <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  )
}

const named = (table: string | undefined, column: string): string =>
  table === undefined ? column : `${table.replace(/^public\./, '')}.${column}`

/** Each column of a key beside the one it refers to, with the tables where they need saying. */
export function ColumnPairs({
  columns,
  targetColumns,
  from,
  to,
}: {
  readonly columns: readonly string[]
  readonly targetColumns: readonly string[]
  /** The table holding the key, written before each of its columns. */
  readonly from?: string
  /** The table referenced, written before each of its columns. */
  readonly to?: string
}) {
  return (
    <ul className="flex min-w-0 flex-col gap-0.5 font-mono text-muted">
      {columns.map((column, index) => {
        const target = targetColumns[index]
        return (
          <li key={column} className="flex min-w-0 flex-wrap gap-x-1.5">
            <span className="min-w-0 wrap-break-word">
              <Name>{named(from, column)}</Name>
            </span>{' '}
            {target === undefined ? null : (
              <span className="min-w-0 wrap-break-word">
                → <Name>{named(to, target)}</Name>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
