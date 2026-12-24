/**
 * What the explorer is showing, as flat values a host can put in a URL, so
 * that every view is a link and back and forward work (ADR-013).
 */
export interface ExplorerState {
  db?: string
  view?: 'table' | 'graph' | 'path' | 'search'
  /** `schema.name`. */
  table?: string
  /** The column a table page is opened at. */
  col?: string
  domain?: string
  /** How far from the table a graph starts. */
  depth?: 2
  /** Which columns a graph's tables list. Unset: keys, or names alone on a crowded graph. */
  cols?: 'keys' | 'all' | 'none'
  hubs?: 'show'
  /** A graph laid out top to bottom rather than left to right. */
  dir?: 'down'
  /** The tables on the canvas and where they are, once a reader has arranged it. */
  canvas?: string
  from?: string
  to?: string
  /** Which of the routes offered, and which key on each of its steps. */
  route?: number
  keys?: string
  /** What the results view lists. */
  find?: string
}

const STRINGS = ['db', 'table', 'col', 'domain', 'from', 'to', 'keys', 'find', 'canvas'] as const

export function readExplorerState(search: Record<string, unknown>): ExplorerState {
  const result: ExplorerState = {}
  for (const key of STRINGS) {
    const value = search[key]
    if (typeof value === 'string' && value !== '') result[key] = value
  }
  const view = search['view']
  if (view === 'table' || view === 'graph' || view === 'path' || view === 'search') {
    result.view = view
  }
  if (search['depth'] === 2 || search['depth'] === '2') result.depth = 2
  const cols = search['cols']
  if (cols === 'keys' || cols === 'all' || cols === 'none') result.cols = cols
  if (search['hubs'] === 'show') result.hubs = 'show'
  if (search['dir'] === 'down') result.dir = 'down'
  const route = Number(search['route'])
  if (route === 1 || route === 2) result.route = route
  return result
}

/** Some of the settings of a view, each of which may be unset. */
export type ViewSettings<K extends keyof ExplorerState> = {
  readonly [P in K]?: ExplorerState[P] | undefined
}

/** A state with one or more settings changed; `undefined` takes one away. */
export function changed(
  state: ExplorerState,
  change: { readonly [K in keyof ExplorerState]?: ExplorerState[K] | undefined },
): ExplorerState {
  return Object.fromEntries(
    Object.entries({ ...state, ...change }).filter(([, value]) => value !== undefined),
  ) as ExplorerState
}
