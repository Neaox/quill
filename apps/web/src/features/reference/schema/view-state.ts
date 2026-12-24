/**
 * What the explorer is showing, as URL search params, so that every view is a
 * link and back and forward work (ADR-013).
 */
export interface SchemaSearch {
  db?: string
  view?: 'table' | 'graph' | 'path'
  /** `schema.name`. */
  table?: string
  domain?: string
  depth?: 2
  cols?: 'all'
  hubs?: 'show'
  from?: string
  to?: string
}

const STRINGS = ['db', 'table', 'domain', 'from', 'to'] as const

export function readSchemaSearch(search: Record<string, unknown>): SchemaSearch {
  const result: SchemaSearch = {}
  for (const key of STRINGS) {
    const value = search[key]
    if (typeof value === 'string' && value !== '') result[key] = value
  }
  const view = search['view']
  if (view === 'table' || view === 'graph' || view === 'path') result.view = view
  if (search['depth'] === 2 || search['depth'] === '2') result.depth = 2
  if (search['cols'] === 'all') result.cols = 'all'
  if (search['hubs'] === 'show') result.hubs = 'show'
  return result
}
