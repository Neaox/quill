/** Which tables nearly everything references: grouping and drawing both set them aside. */
import type { Database } from './model.ts'

const HUB_SHARE = 0.3
const HUB_MINIMUM = 5

/** Tables referenced by a large share of all tables, such as a tenant table. */
export function hubTables(database: Database): ReadonlySet<string> {
  const threshold = Math.max(HUB_MINIMUM, database.tables.length * HUB_SHARE)
  return new Set(
    [...database.referencedBy]
      .filter(([id, incoming]) => {
        const others = new Set(incoming.map((item) => item.from).filter((from) => from !== id))
        return others.size >= threshold
      })
      .map(([id]) => id),
  )
}
