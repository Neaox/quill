import type { Nodes, Root } from 'mdast'
import type { LeafDirective } from 'mdast-util-directive'

import type {
  Directive,
  DirectiveAttributes,
  DirectiveDefinition,
  DirectiveIssue,
} from '../directives/definition.ts'
import { attribute, claims, flag, issue, label, textChildren } from '../directives/definition.ts'
import { stripPresenterNotes } from '../directives/strip-presenter-notes.ts'
import { walk } from '../walk.ts'
import type { DocumentListQuery } from './slot-key.ts'
import {
  DEFAULT_DOCUMENT_LIST_QUERY,
  DOCUMENT_LIST_DIRECTIVE_NAME,
  documentListSlotKey,
  formatDocumentListSort,
  parseDocumentListColumns,
  parseDocumentListLimit,
  parseDocumentListNoun,
  parseDocumentListSort,
  parseDocumentListWord,
} from './slot-key.ts'

/**
 * `::documents`: a list of documents, read from their front matter (ADR-058).
 *
 * `::documents[Decisions]{type=decision columns=number,title,area,state,decided sort=-decided limit=12 noun=decision filters}`.
 * The label names the list; `type` and `tag` choose the documents; `columns`
 * are `title`, `updated` or front-matter keys, in order; `sort` is a column's
 * key, `-` first for the highest first; `limit` is rows to a page; `noun` is
 * what one row is called; `filters` offers the filter bar, sorting and paging.
 *
 * The list depends on other documents and on who is reading, so the body never
 * holds it (ADR-031): the renderer draws a slot keyed by the options
 * (`documentListSlotKey`) and the page fills it as it is assembled (ADR-032).
 */

export interface DocumentListBlock extends DocumentListQuery {
  readonly title: string | undefined
}

export const DEFAULT_DOCUMENT_LIST: DocumentListBlock = {
  title: undefined,
  ...DEFAULT_DOCUMENT_LIST_QUERY,
}

const OWNED = new Set(['type', 'tag', 'columns', 'sort', 'limit', 'noun', 'filters'])

function titleOf(node: Directive): string | undefined {
  const written = label(node)?.trim()
  return written === undefined || written === '' ? undefined : written
}

/**
 * The directive's attributes with the options set as the model says: an
 * option at its default is left out, and every attribute this block does not
 * own is kept (AGENTS.md rule 7).
 */
export function documentListAttributes(
  attributes: DirectiveAttributes | null | undefined,
  model: DocumentListQuery,
): Record<string, string> {
  const kept = Object.fromEntries(
    Object.entries(attributes ?? {}).flatMap(([name, value]) =>
      OWNED.has(name) ? [] : [[name, value ?? '']],
    ),
  )
  const defaults = DEFAULT_DOCUMENT_LIST_QUERY
  return {
    ...kept,
    ...(model.type === undefined ? {} : { type: model.type }),
    ...(model.tag === undefined ? {} : { tag: model.tag }),
    ...(model.columns.join(',') === defaults.columns.join(',')
      ? {}
      : { columns: model.columns.join(',') }),
    ...(formatDocumentListSort(model.sort) === formatDocumentListSort(defaults.sort)
      ? {}
      : { sort: formatDocumentListSort(model.sort) }),
    ...(model.limit === defaults.limit ? {} : { limit: String(model.limit) }),
    ...(model.noun === undefined ? {} : { noun: model.noun }),
    ...(model.filters ? { filters: '' } : {}),
  }
}

export const documentsDirective: DirectiveDefinition<DocumentListBlock, LeafDirective> = {
  names: [DOCUMENT_LIST_DIRECTIVE_NAME],
  kinds: ['leaf'],

  parse(node: LeafDirective): DocumentListBlock {
    const read = <T>(name: string, parse: (value: string) => T | undefined): T | undefined => {
      const value = attribute(node, name)
      return value === undefined ? undefined : parse(value)
    }
    const defaults = DEFAULT_DOCUMENT_LIST_QUERY
    return {
      title: titleOf(node),
      type: read('type', parseDocumentListWord),
      tag: read('tag', parseDocumentListWord),
      columns: read('columns', parseDocumentListColumns) ?? defaults.columns,
      sort: read('sort', parseDocumentListSort) ?? defaults.sort,
      limit: read('limit', parseDocumentListLimit) ?? defaults.limit,
      noun: read('noun', parseDocumentListNoun),
      filters: flag(node, 'filters'),
    }
  },

  validate(node: Directive): readonly DirectiveIssue[] {
    const check = (name: string, parse: (value: string) => unknown, message: string) => {
      const value = attribute(node, name)
      return value === undefined || parse(value) !== undefined
        ? []
        : [issue(name, message, 'warning')]
    }
    return [
      ...check(
        'type',
        parseDocumentListWord,
        'The type is not a word; documents of every type are listed.',
      ),
      ...check(
        'tag',
        parseDocumentListWord,
        'The tag is not a word; documents with any tag are listed.',
      ),
      ...check(
        'columns',
        parseDocumentListColumns,
        'Columns are front-matter keys separated by commas; the title and last change are listed.',
      ),
      ...check(
        'sort',
        parseDocumentListSort,
        'The sort is a column key, with - first for the highest first; the most recent change comes first.',
      ),
      ...check(
        'limit',
        parseDocumentListLimit,
        'The limit is a whole number from 1 to 50; twelve rows are listed.',
      ),
      ...check(
        'noun',
        parseDocumentListNoun,
        'The noun is one lower-case word; the rows are called documents.',
      ),
    ]
  },

  serialize(model: DocumentListBlock): LeafDirective {
    return {
      type: 'leafDirective',
      name: DOCUMENT_LIST_DIRECTIVE_NAME,
      attributes: documentListAttributes({}, model),
      children: model.title === undefined ? [] : textChildren(model.title),
    }
  },
}

/** The slot keys a document's body carries, once each, in document order (ADR-032). */
export function documentListSlots(tree: Root): readonly string[] {
  const keys = new Set<string>()
  walk<Nodes>(stripPresenterNotes(tree), (node) => {
    if (node.type === 'leafDirective' && claims(documentsDirective, node)) {
      keys.add(documentListSlotKey(documentsDirective.parse(node)))
    }
  })
  return [...keys]
}

/** A document list read from a directive's parts rather than its node: what the editor holds. */
export function documentListFrom(
  attributes: DirectiveAttributes | null | undefined,
  words: string,
): DocumentListBlock {
  return documentsDirective.parse({
    type: 'leafDirective',
    name: DOCUMENT_LIST_DIRECTIVE_NAME,
    attributes: { ...attributes },
    children: words === '' ? [] : textChildren(words),
  })
}
