/**
 * The Markdown package: the one place a document is read, checked, rendered, and
 * written back (ADR-002, ADR-003, ADR-004, ADR-005). Framework-free, and usable
 * unchanged on a server, in a worker, and in a browser.
 */

// Parse and serialise
export type { ParsedDocument, SerialisableDocument } from './pipeline/parse-document.ts'
export { frontMatterNode, parseDocument } from './pipeline/parse-document.ts'
export type { SerialisedDocument } from './pipeline/serialize-document.ts'
export { serializeDocument, serializeDocumentWithWarnings } from './pipeline/serialize-document.ts'
export { parseMarkdown, stringifyMdast } from './pipeline/processor.ts'
export { GFM_OPTIONS, SERIALISE_OPTIONS } from './pipeline/options.ts'
export type { RawMdast, ToMarkdownExtension } from './pipeline/raw-mdast.ts'
export { isRawMdast, rawMdast, rawMdastToMarkdown } from './pipeline/raw-mdast.ts'
export {
  DIRECTIVE_COLON_ESCAPE,
  remarkToMarkdownExtensions,
} from './pipeline/to-markdown-extensions.ts'
export { replaceUnserialisable, SERIALISABLE_TYPES } from './pipeline/serialisable.ts'
export type { NodeRewrite } from './tree.ts'
export { rewriteTree } from './tree.ts'
export type { Warning, WarningCode } from './warnings.ts'
export { warning } from './warnings.ts'

// Front matter
export type { CoreFrontMatter } from './front-matter/core-schema.ts'
export {
  CoreFrontMatterSchema,
  mergeFrontMatterSchemas,
  ReviewSchema,
} from './front-matter/core-schema.ts'
export type {
  TemplateDeclaration,
  TemplateQuestion,
  TemplateQuestionType,
  TemplateReference,
  TemplateSection,
} from './front-matter/template-schema.ts'
export {
  isTemplateDeclaration,
  TEMPLATE_QUESTION_TYPES,
  TemplateDeclarationSchema,
  TemplateQuestionSchema,
  TemplateReferenceSchema,
  TemplateSchema,
  TemplateSectionSchema,
} from './front-matter/template-schema.ts'
export type {
  FrontMatterIssue,
  FrontMatterValidation,
  FrontMatterValidator,
} from './front-matter/validate.ts'
export {
  createFrontMatterValidator,
  toFrontMatterIssue,
  validateFrontMatter,
} from './front-matter/validate.ts'
export type { DocumentIdAssignment } from './front-matter/document-id.ts'
export { ensureDocumentId } from './front-matter/document-id.ts'
export { stampDocumentId } from './front-matter/stamp-document-id.ts'
export type { FrontMatterRead } from './front-matter/yaml-document.ts'
export { readFrontMatter, writeFrontMatter } from './front-matter/yaml-document.ts'

// Directives
export type {
  Directive,
  DirectiveAttributes,
  DirectiveContent,
  DirectiveDefinition,
  DirectiveIssue,
  DirectiveKind,
  DirectiveValidator,
} from './directives/definition.ts'
export {
  attribute,
  bodyOf,
  claims,
  directiveKind,
  flag,
  isDirective,
  issue,
  label,
  labelParagraph,
  textChildren,
} from './directives/definition.ts'
export type { Callout, CalloutType } from './directives/callout.ts'
export {
  CALLOUT_TYPES,
  calloutDirective,
  DEFAULT_CALLOUT_TYPE,
  isCalloutType,
  knownCalloutKind,
} from './directives/callout.ts'
export type { LayoutBlock, LayoutDirectiveName, LayoutWidth } from './directives/layout.ts'
export {
  isLayoutDirectiveName,
  isLayoutWidth,
  LAYOUT_DIRECTIVE_NAMES,
  LAYOUT_WIDTHS,
  layoutDirective,
} from './directives/layout.ts'
export type { Placeholder } from './directives/placeholder.ts'
export { placeholderDirective } from './directives/placeholder.ts'
export type { Guidance } from './directives/guidance.ts'
export { guidanceDirective } from './directives/guidance.ts'
export type { KeyboardKeys } from './directives/kbd.ts'
export { kbdDirective } from './directives/kbd.ts'
export type { Badge, BadgeTone } from './directives/badge.ts'
export {
  BADGE_SHORTHANDS,
  BADGE_TONES,
  badgeDirective,
  badgeShorthand,
  badgeTone,
  isBadgeTone,
} from './directives/badge.ts'
export { isLabel, isLabelDirective, LABEL_NAME, unknownLabelWarning } from './directives/label.ts'
export type {
  CustomEmoji,
  EmojiLookup,
  EmojiMarkup,
  ResolvedEmoji,
  ShortcodeMatch,
  StandardLookup,
} from './emoji/emoji.ts'
// GitHub's table is not exported here: it is `@quill/markdown/emoji-shortcodes`,
// so the editor can load it lazily (ADR-038).
export {
  EMOJI_ASSET_URL,
  EMOJI_GLYPH_URL,
  GLYPH_ID,
  EMOJI_FRAMES_ATTRIBUTE,
  EMOJI_LOOP_ATTRIBUTE,
  EMOJI_NAME,
  emojiLookup,
  emojiMarkup,
  describeEmoji,
  findShortcodes,
  REDUCED_MOTION,
} from './emoji/emoji.ts'
export type { StandardEmoji } from './emoji/shortcodes.ts'
export type { SmallPrint } from './directives/small.ts'
export { smallDirective } from './directives/small.ts'
export type { Link, LinkForm } from './directives/link.ts'
export { effectiveDisplay, linkDirective } from './directives/link.ts'
// The vocabulary a link's author chooses from, which the editor's controls are drawn from.
export {
  DEFAULT_LINK_DISPLAY,
  LINK_DISPLAYS,
  UNCHOSEN,
  fileKindOf,
  fileMeta,
  fileTypeLabel,
  formatFileSize,
  internalDocumentAddress,
  isBlockDisplay,
  nearestEmbedRatio,
} from '@quill/domain'
export type { CardLayout, EmbedRatioName, LinkChoice, LinkDisplay } from '@quill/domain'
export { fillLinkSlots, linkSlotKeys, scanLinkSlots } from './render/link-slots.ts'
export type { FillOptions, LinkSlots } from './render/link-slots.ts'
export type { Figure } from './directives/figure.ts'
export { figureDirective } from './directives/figure.ts'
export type { Cards, CardsVariant } from './directives/cards.ts'
export { CARDS_VARIANTS, cardsDirective, isCardsVariant } from './directives/cards.ts'
export type {
  ReadTableOptions,
  TableBlock,
  TableFreeze,
  TableFrozenPart,
  TableOptions,
  TableResponsiveMode,
  TableWidth,
} from './directives/table.ts'
export {
  DEFAULT_TABLE_OPTIONS,
  readTableOptions,
  TABLE_FROZEN_PARTS,
  TABLE_PERCENT_STEP,
  TABLE_RESPONSIVE_MODES,
  tableDirective,
  tableOf,
} from './directives/table.ts'
export { tableBlockData } from './render/table-block.ts'
export type { ColumnShape } from './render/table-columns.ts'
export { columnClasses, shapeOf } from './render/table-columns.ts'
export type { OptionalSection } from './directives/optional.ts'
export { optionalDirective } from './directives/optional.ts'
export type { WhenSection } from './directives/when.ts'
export { whenDirective } from './directives/when.ts'
export type { RepeatSection } from './directives/repeat.ts'
export { repeatDirective } from './directives/repeat.ts'
export type { PresenterNotes } from './directives/notes.ts'
export { notesDirective } from './directives/notes.ts'
export { findDirective, KNOWN_DIRECTIVES, validateDirectives } from './directives/registry.ts'
export type { StrippedDocument } from './directives/strip-authoring-blocks.ts'
export { stripAuthoringBlocks } from './directives/strip-authoring-blocks.ts'
export { stripPresenterNotes } from './directives/strip-presenter-notes.ts'
export type { ReaderMarkdownInput } from './reader-markdown/reader-markdown.ts'
export { readerMarkdown } from './reader-markdown/reader-markdown.ts'
export type { TemplateAnswers } from './directives/condition.ts'
export { conditionIdentifiers, evaluateCondition } from './directives/condition.ts'
export { substituteAnswers } from './directives/substitute.ts'
export type { ResolvedTemplate } from './directives/resolve-template.ts'
export { resolveTemplate } from './directives/resolve-template.ts'

// Code blocks and code groups (ADR-041)
export type { CodeLanguage } from './code-group/languages.ts'
export { CODE_LANGUAGES, languageLabel, resolveCodeLanguage } from './code-group/languages.ts'
export type { TabLabelSyntax } from './code-group/fence-meta.ts'
export { fenceTitle, hasTabAttribute, tabLabel, withTabLabel } from './code-group/fence-meta.ts'
export type { CodeGroup, CodeGroupSyntax, CodeTab } from './code-group/code-group.ts'
export {
  CODE_GROUP,
  codeGroupDirective,
  codeGroupTabs,
  codeLabel,
  createCodeGroup,
  isCodeGroup,
  SYNC_KEY,
  syncKeyOf,
} from './code-group/code-group.ts'
export type { CodeCaption } from './code-group/render.ts'
export { CODE_SANITIZE_GRANT } from './code-group/render.ts'

// Details and accordions (ADR-048)
export type {
  CalloutDetailsSource,
  Details,
  DetailsModel,
  DetailsNode,
  DetailsSource,
  DetailsSyntax,
  HtmlDetailsSource,
} from './details/details.ts'
export {
  ACCORDION,
  accordionDirective,
  calloutKindOf,
  DETAILS,
  DETAILS_NAME,
  detailsDirective,
  detailsModel,
  isDetails,
  isDetailsNode,
} from './details/details.ts'
export { DETAILS_SANITIZE_GRANT } from './details/render.ts'
export {
  importDetails,
  importMdxAccordions,
  importMkDocsDetails,
  importVitePressDetails,
} from './import/details.ts'

// Rendering and extraction
export type { RenderedDocument, RenderOptions } from './render/html.ts'
export { renderDocument, renderHtml } from './render/html.ts'
export type { BlockIssue } from './blocks/render.ts'
export type { TableShape } from './render/table-block.ts'
export type { HandlerOptions, Handlers, HighlightedCode, Highlighter } from './render/handlers.ts'
export { createHandlers } from './render/handlers.ts'
export type { Slugger } from './render/slug.ts'
export { createSlugger, headingId, HEADING_ID_PREFIX } from './render/slug.ts'
export type { OutlineEntry } from './render/outline.ts'
export { extractOutline } from './render/outline.ts'
export type { DocumentText } from './render/text.ts'
export { extractText } from './render/text.ts'
export type { ExtractedLink } from './render/links.ts'
export { extractLinks } from './render/links.ts'
export type { DestinationResolution, ResolvedDestinations } from './render/resolve-destinations.ts'
export { resolveDestinations } from './render/resolve-destinations.ts'
export type { LinkRewrite } from './render/rewrite-links.ts'
export { rewriteLinks } from './render/rewrite-links.ts'

// Comparing revisions, and the merge engine's primitives (ADR-021 amendment)
export * from './diff/index.ts'

// The editor converter
export { extensions, schema } from './prosemirror/schema.ts'
export type {
  FromMdastOptions,
  ProseMirrorDocument,
  SoftBreakMode,
} from './prosemirror/from-mdast.ts'
export { mdastToProseMirror } from './prosemirror/from-mdast.ts'
export type { MdastDocument } from './prosemirror/to-mdast.ts'
export { proseMirrorToMdast } from './prosemirror/to-mdast.ts'
export { liftLayout, wrapLayout } from './prosemirror/layout.ts'
export type { WithAttribute } from './pipeline/written-attribute.ts'
export { withAttribute } from './pipeline/written-attribute.ts'
export type { AlertForm } from './pipeline/github-alert.ts'
export {
  markerFor,
  markerName,
  markerOf,
  markerType,
  readAlertForm,
} from './pipeline/github-alert.ts'

// Three-way merge of drafts and of publishes (ADR-021, amendment of 2026-10-11)
export type { BlockConflict, ConflictResolution, DocumentMerge } from './merge/merge-documents.ts'
export { contentKey, mergeDocuments, resolveMerge } from './merge/merge-documents.ts'
export type { MarkdownMerge } from './merge/merge-markdown.ts'
export { mergeMarkdown } from './merge/merge-markdown.ts'

// Navigation blocks: a table of contents, and the pages under this one (ADR-058)
export * from './navigation/index.ts'
export * from './documents/index.ts'
