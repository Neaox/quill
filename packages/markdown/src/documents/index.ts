/** The document list block (ADR-058): `::documents`, a table of other documents read from their front matter. */
export type { DocumentListBlock } from './documents.ts'
export {
  DEFAULT_DOCUMENT_LIST,
  documentListAttributes,
  documentListFrom,
  documentListSlots,
  documentsDirective,
} from './documents.ts'
export type { DocumentListCount, DocumentListing, DocumentListRow } from './render.ts'
export {
  describeSort,
  DOCUMENT_LIST_FALLBACK,
  DOCUMENT_LIST_STATE_ORDER,
  DOCUMENT_LIST_UNAVAILABLE,
  documentListFill,
  documentListQueries,
  fillDocumentListSlots,
  formatListDate,
  pluralise,
  relativeDays,
  renderDocumentList,
  documentListSlotElement,
} from './render.ts'
export type {
  DocumentListPeriod,
  DocumentListQuery,
  DocumentListSort,
  DocumentListViewer,
} from './slot-key.ts'
export {
  DEFAULT_DOCUMENT_LIST_COLUMNS,
  DEFAULT_DOCUMENT_LIST_LIMIT,
  DEFAULT_DOCUMENT_LIST_QUERY,
  DOCUMENT_LIST_BLOCK,
  DOCUMENT_LIST_DIRECTIVE_NAME,
  DOCUMENT_LIST_PERIOD_LABELS,
  DOCUMENT_LIST_PERIODS,
  DOCUMENT_LIST_SLOT_KEY,
  documentListSlotKey,
  documentListViewerQuery,
  formatDocumentListSort,
  isFiltered,
  MAX_DOCUMENT_LIST_LIMIT,
  NO_VIEWER,
  parseDocumentListSlotKey,
  parseDocumentListViewer,
} from './slot-key.ts'
