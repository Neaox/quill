/**
 * What the explorer is showing, as URL search params, so that every view is a
 * link and back and forward work (ADR-013).
 */
export interface SchemaSearch {
  db?: string
  view?: 'table' | 'graph' | 'path' | 'search'
  /** `schema.name`. */
  table?: string
  /** The column a table page is opened at. */
  col?: string
  domain?: string
  depth?: 2
  cols?: 'all'
  hubs?: 'show'
  /** A neighbourhood draws the links between neighbours too. */
  links?: 'all'
  from?: string
  to?: string
  /** Which of the routes offered, and which key on each of its steps. */
  route?: number
  keys?: string
  /** What the results view lists. */
  find?: string
}

const STRINGS = ['db', 'table', 'col', 'domain', 'from', 'to', 'keys', 'find'] as const

export function readSchemaSearch(search: Record<string, unknown>): SchemaSearch {
  const result: SchemaSearch = {}
  for (const key of STRINGS) {
    const value = search[key]
    if (typeof value === 'string' && value !== '') result[key] = value
  }
  const view = search['view']
  if (view === 'table' || view === 'graph' || view === 'path' || view === 'search') {
    result.view = view
  }
  if (search['depth'] === 2 || search['depth'] === '2') result.depth = 2
  if (search['cols'] === 'all') result.cols = 'all'
  if (search['hubs'] === 'show') result.hubs = 'show'
  if (search['links'] === 'all') result.links = 'all'
  const route = Number(search['route'])
  if (route === 1 || route === 2) result.route = route
  return result
}
