import type { ContainerDirective } from 'mdast-util-directive'

import type {
  Directive,
  DirectiveContent,
  DirectiveDefinition,
  DirectiveIssue,
} from './definition.ts'
import { bodyOf, issue, label, labelParagraph } from './definition.ts'

export interface Figure {
  /** The words above the drawing, from the `[Title]` after the name. */
  readonly title?: string | undefined
  /**
   * The drawing's meaning in words, from a nested `:::description`. Real text beside the
   * figure, so nothing depends on seeing the drawing. Absent when none was written.
   */
  readonly description?: DirectiveContent | undefined
  /** What the figure shows: a diagram, a table, an image, a code block. */
  readonly subject: DirectiveContent
  /** The paragraphs after the subject, which describe it. */
  readonly caption: DirectiveContent
}

/**
 * `:::figure` — a block and the paragraphs that caption it, rendered as
 * `figure` and `figcaption`. The caption is every paragraph after the last
 * block that is not one, so the author writes the subject and then says what
 * it shows, in plain Markdown. A `[Title]` names it above the drawing, and a nested
 * `:::description` (the figure then takes four colons) says what the drawing says, in a list
 * or paragraphs, kept out of the caption. A figure of paragraphs alone has nothing to
 * caption and is all subject; an image on a line of its own is a subject, not a paragraph. Outside Quill the wrapper disappears and the
 * caption reads as the prose under the block, which is what it is.
 */
export const figureDirective: DirectiveDefinition<Figure, ContainerDirective> = {
  names: ['figure'],
  kinds: ['container'],

  parse(node: ContainerDirective): Figure {
    const described = descriptionOf(node)
    const body = bodyOf(node).filter((child) => child !== described)
    const split = body.findLastIndex((child) => !isCaptionLine(child)) + 1
    const text = label(node)
    return {
      ...(text === undefined ? {} : { title: text }),
      ...(described === undefined ? {} : { description: described.children }),
      subject: split === 0 ? body : body.slice(0, split),
      caption: split === 0 ? [] : body.slice(split),
    }
  },

  validate(node: Directive): readonly DirectiveIssue[] {
    if (node.type !== 'containerDirective') return []
    const found: DirectiveIssue[] = []
    const described = descriptionOf(node)
    if (described !== undefined && described.children.length === 0) {
      found.push(issue('description', 'A description needs words.', 'warning'))
    }
    if (bodyOf(node).filter((child) => child !== described).length === 0) {
      found.push(issue('', 'A figure needs something to show.', 'warning'))
    }
    return found
  },

  serialize(model: Figure): ContainerDirective {
    const description: ContainerDirective[] =
      model.description === undefined
        ? []
        : [
            {
              type: 'containerDirective',
              name: 'description',
              attributes: {},
              children: [...model.description],
            },
          ]
    return {
      type: 'containerDirective',
      name: 'figure',
      attributes: {},
      children: [
        ...(model.title === undefined ? [] : [labelParagraph(model.title)]),
        ...model.subject,
        ...description,
        ...model.caption,
      ],
    }
  },
}

/** A paragraph that is not an image on its own line: that is a drawing, the thing captioned. */
function isCaptionLine(child: DirectiveContent[number]): boolean {
  return (
    child.type === 'paragraph' &&
    !(child.children.length === 1 && child.children[0]?.type === 'image')
  )
}

/** The nested `:::description`, when the figure has one. */
function descriptionOf(node: ContainerDirective): ContainerDirective | undefined {
  return bodyOf(node).find(
    (child): child is ContainerDirective =>
      child.type === 'containerDirective' && child.name === 'description',
  )
}
