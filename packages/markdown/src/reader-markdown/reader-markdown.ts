import type { Heading, Root, RootContent } from 'mdast'

import { stripAuthoringBlocks } from '../directives/strip-authoring-blocks.ts'
import { stripPresenterNotes } from '../directives/strip-presenter-notes.ts'
import { parseDocument } from '../pipeline/parse-document.ts'
import { stringifyMdast } from '../pipeline/processor.ts'

export interface ReaderMarkdownInput {
  /** The published source, front matter and all. */
  readonly markdown: string
  /** The document's title, written as the first heading when the body has none of its own. */
  readonly title: string
}

/**
 * The Markdown a reader may copy or open as a page's source: the published
 * body with the front matter removed, the title as the first `# ` heading,
 * and nothing that is not for readers.
 *
 * The presenter's `:::notes` stay in the published source for presentation
 * mode, and template scaffolding is removed at publish; both are removed here
 * again so a copy is safe whatever a revision holds (`stripPresenterNotes`,
 * `stripAuthoringBlocks`). Directives that fill from other documents, such as
 * `::child-pages`, stay as the text they are written as: what they would list
 * depends on who is reading, and this is the same text for every reader.
 *
 * One function for the signed-in reader, the public site's `.md` twin and the
 * share-link page, so the three cannot disagree about what a copy holds.
 */
export function readerMarkdown(input: ReaderMarkdownInput): string {
  const { ast } = parseDocument(input.markdown)
  const body = stripAuthoringBlocks(stripPresenterNotes(ast)).ast.children.filter(
    (child) => child.type !== 'yaml',
  )
  const out = stringifyMdast({
    type: 'root',
    children: [...titleFirst(body, input.title)],
  } satisfies Root)
  return `${out.trimEnd()}\n`
}

const isTitle = (node: RootContent): node is Heading => node.type === 'heading' && node.depth === 1

/** The title leads: the body's own `# ` moves to the front, or one is written from the title. */
function titleFirst(body: readonly RootContent[], title: string): readonly RootContent[] {
  const index = body.findIndex(isTitle)
  // Only paragraphs before it: an authored eyebrow. Anything more and the `# ` is a later section.
  const opens = index !== -1 && body.slice(0, index).every((node) => node.type === 'paragraph')
  if (opens) {
    const heading = body[index]
    return heading === undefined
      ? body
      : [heading, ...body.slice(0, index), ...body.slice(index + 1)]
  }
  return [{ type: 'heading', depth: 1, children: [{ type: 'text', value: title }] }, ...body]
}
