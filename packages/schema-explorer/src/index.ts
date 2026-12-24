/**
 * The schema explorer: the whole public surface. A host gives it a snapshot,
 * the view state, and how to change and address that state; it knows nothing
 * of the host's router, API or workspaces.
 */
export { SchemaExplorer, type SchemaExplorerProps } from './schema-explorer.tsx'
export { readExplorerState, type ExplorerState } from './view-state.ts'
