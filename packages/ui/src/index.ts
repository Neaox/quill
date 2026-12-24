/**
 * The design system.
 *
 * Tokens and stylesheets are exported from this package as `./styles.css`;
 * this module is the React surface. Everything here is owned by the project:
 * the primitives that need real accessibility machinery (focus trapping,
 * roving tab index, floating positioning) delegate to Radix Primitives
 * internally, but the API, the classes, and the states are ours, so swapping
 * the internals of one component never reaches a feature.
 *
 * Two kinds of component live here. **Primitives** — button, input, badge,
 * callout, tabs, dialog, tooltip, breadcrumb, table, code block — are the
 * vocabulary every surface is built from. **Signature components** — the
 * document shell, the tree, the revision timeline, the comments panel — are
 * the bounded set of variants a theme chooses between (ADR-028, layer 1);
 * each takes an explicit variant for previews and otherwise reads the
 * identity in scope. A feature composes both and restyles neither.
 */

/**
 * `tv` is exported configured (`docs/architecture/styling.md`): a feature that
 * declares its own variants uses this one, so the design system's custom
 * utilities merge there too.
 */
export { cx, tv, type ClassValue } from './lib/class-names.ts'

/**
 * The two layout measurements that exist in CSS and are also needed in
 * JavaScript. See `lib/metrics.ts`: the stylesheet is the source, and a test
 * holds these to it.
 */
export { ANCHOR_OFFSET_PX, SHELL_HEADER_HEIGHT_PX } from './lib/metrics.ts'

/**
 * The one link seam. Every primitive that renders a destination takes a
 * `linkComponent` of this type and describes where it goes with a
 * `LinkTarget`, so an application wires its router in once and the design
 * system never holds a built `href` (ADR-035).
 */
export {
  PlainLink,
  linkHref,
  type LinkComponent,
  type LinkRenderProps,
  type LinkTarget,
} from './lib/link.tsx'

export { Badge, badgeStyles, type BadgeProps, type BadgeTone } from './components/badge.tsx'
export { FilterChip, filterChipStyles, type FilterChipProps } from './components/filter-chip.tsx'
export { PillButton, pillButtonStyles, type PillButtonProps } from './components/pill-button.tsx'
export { Breadcrumb, type BreadcrumbItem, type BreadcrumbProps } from './components/breadcrumb.tsx'
export {
  Button,
  buttonClassName,
  type ButtonClassOptions,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
} from './components/button.tsx'
export { Callout, type CalloutProps, type CalloutTone } from './components/callout.tsx'
export { CodeBlock, codeBlockStyles, type CodeBlockProps } from './components/code-block.tsx'
export { Combobox, comboboxStyles, type ComboboxProps } from './components/combobox.tsx'
export {
  CommandPalette,
  commandPaletteStyles,
  type CommandPaletteFiltersApi,
  type CommandPaletteGroup,
  type CommandPaletteOption,
  type CommandPaletteProps,
} from './components/command-palette.tsx'
export type { ListboxGroup, ListboxOption } from './components/listbox.tsx'
export {
  CommentsPanel,
  type CommentsPanelProps,
  type DocumentComment,
} from './components/comments-panel.tsx'
export { DataTable, type DataTableProps } from './components/data-table.tsx'
export {
  Dialog,
  DialogClose,
  dialogStyles,
  type DialogElevation,
  type DialogPlacement,
  type DialogProps,
} from './components/dialog.tsx'
/**
 * Menus, dialogs and the history popover fetch their machinery on demand, in
 * idle time (`lib/on-demand.ts`). This fetches all of it now — for a test
 * environment that should render as a settled page does.
 */
export { preloadOverlays } from './components/overlays.ts'

/**
 * A module fetched when it is wanted rather than with the page, with an
 * observer so a component renders without it and again once it is here — the
 * overlays' own mechanism, for an application's on-demand chunks too.
 */
export { onDemand, useOnDemand, type OnDemand } from './lib/on-demand.ts'
export { useNarrowScreen } from './lib/use-narrow-screen.ts'
export {
  DocumentHeader,
  type DocumentHeaderProps,
  type DocumentState,
  type DocumentStatus,
} from './components/document-header.tsx'
export { DocumentShell, type DocumentShellProps } from './components/document-shell.tsx'
export { IconRail, type IconRailItem, type IconRailProps } from './components/icon-rail.tsx'
export {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  CollectionIcon,
  CommentIcon,
  CompareIcon,
  CopyIcon,
  DangerIcon,
  DocumentIcon,
  DropdownIcon,
  ExternalIcon,
  HistoryIcon,
  InfoIcon,
  LinkIcon,
  OutlineIcon,
  PencilIcon,
  PlusIcon,
  PresentIcon,
  PreviewIcon,
  RestoreIcon,
  SearchIcon,
  SettingsIcon,
  ShareIcon,
  SignOutIcon,
  SuccessIcon,
  SwapIcon,
  UserIcon,
  BellIcon,
  UsersIcon,
  WarningIcon,
  WorkspacesIcon,
  type IconProps,
} from './components/icons.tsx'
export {
  FILE_ICON_KINDS,
  FileIcon,
  fileIconPaths,
  type FileIconKind,
  type FileIconProps,
} from './components/file-icons.tsx'
export {
  ParagraphIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  Heading4Icon,
  BulletListIcon,
  NumberedListIcon,
  TaskListIcon,
  QuoteIcon,
  DividerIcon,
  CalloutIcon,
  FigureIcon,
  CardsIcon,
  WidthIcon,
  NotesIcon,
  ImageIcon,
  DiagramIcon,
  DrawingIcon,
  CodeGroupIcon,
  CodeIcon,
  TableIcon,
  BadgeIcon,
  LabelIcon,
  EmojiIcon,
  FootnoteIcon,
  SmallPrintIcon,
  KeyboardIcon,
  PlaceholderIcon,
  GuidanceIcon,
  OptionalIcon,
  RepeatIcon,
  DetailsIcon,
  AccordionIcon,
  TableOfContentsIcon,
  ChildPagesIcon,
} from './components/block-icons.tsx'
export {
  CALLOUT_ICONS,
  CALLOUT_ICON_SHAPES,
  CautionCalloutIcon,
  ImportantCalloutIcon,
  InfoCalloutIcon,
  NoteCalloutIcon,
  TipCalloutIcon,
  WarningCalloutIcon,
  type CalloutIconShape,
  type CalloutKind,
} from './components/callout-icons.tsx'
export {
  AnchoredPopover,
  anchoredPopoverStyles,
  type AnchoredPopoverProps,
  type PopoverAnchor,
} from './components/anchored-popover.tsx'
export {
  ContextMenu,
  contextMenuStyles,
  type ContextMenuAction,
  type ContextMenuAnchor,
  type ContextMenuChoice,
  type ContextMenuEntry,
  type ContextMenuProps,
  type ContextMenuSection,
  type ContextMenuSubmenu,
} from './components/context-menu.tsx'
export {
  ArrowDownIcon,
  ArrowUpIcon,
  BoldIcon,
  ClearFormattingIcon,
  CutIcon,
  InlineCodeIcon,
  ItalicIcon,
  PasteIcon,
  StrikeIcon,
  TrashIcon,
  TurnIntoIcon,
  UnlinkIcon,
} from './components/format-icons.tsx'
export {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  CaptionIcon,
  ColumnLeftIcon,
  ColumnRightIcon,
  DeleteColumnIcon,
  DeleteRowIcon,
  FooterRowIcon,
  HeaderColumnIcon,
  HeaderRowIcon,
  RowAboveIcon,
  RowBelowIcon,
  TableOptionsIcon,
} from './components/table-icons.tsx'
export { Input, inputStyles, type InputProps, type InputSize } from './components/input.tsx'
export {
  Menu,
  MenuButton,
  menuStyles,
  type MenuButtonProps,
  type MenuEntry,
  type MenuItem,
  type MenuProps,
  type MenuSection,
} from './components/menu.tsx'
export {
  Block,
  LayoutGrid,
  type BlockProps,
  type BlockWidth,
  type LayoutGridProps,
} from './components/layout-grid.tsx'
export {
  Prose,
  ProseTable,
  proseTableStyles,
  type ProseProps,
  type ProseTableProps,
} from './components/prose.tsx'
export {
  PropertyReadout,
  PropertySelect,
  propertyReadoutStyles,
  propertySelectStyles,
  type PropertyReadoutProps,
  type PropertySelectOption,
  type PropertySelectProps,
} from './components/properties-field.tsx'
export { Avatar, initialsOf, type AvatarProps } from './components/avatar.tsx'
export {
  DocumentByline,
  type BylineField,
  type BylineLifecycle,
  type BylineOwner,
  type DocumentBylineProps,
} from './components/document-byline.tsx'
export { SupersededBanner, type SupersededBannerProps } from './components/superseded-banner.tsx'
export {
  ChoiceMenu,
  type ChoiceMenuOption,
  type ChoiceMenuProps,
} from './components/choice-menu.tsx'
export {
  PropertyPopover,
  propertyPopoverStyles,
  type PropertyPopoverProps,
} from './components/property-popover.tsx'
export {
  TokenInput,
  tokenInputStyles,
  type Token,
  type TokenInputProps,
} from './components/token-input.tsx'
export { absoluteDate, relativeDate, weekdayDate } from './lib/dates.ts'
export {
  RevisionPicker,
  revisionPickerStyles,
  type RevisionChoice,
  type RevisionPickerProps,
} from './components/revision-picker.tsx'
export {
  RevisionTimeline,
  type Revision,
  type RevisionTimelineProps,
} from './components/revision-timeline.tsx'
export {
  ScrollGroup,
  scrollGroupStyles,
  type ScrollGroupProps,
} from './components/scroll-group.tsx'
export {
  PresentBar,
  PresentHint,
  PresentKey,
  presentBarStyles,
  type PresentBarProps,
  type PresentHintProps,
  type PresentKeyProps,
} from './components/present-bar.tsx'
export {
  PresentGoTo,
  matchingSections,
  presentGoToStyles,
  type MatchedSection,
  type PresentGoToProps,
  type PresentGoToSection,
} from './components/present-go-to.tsx'
export {
  PresentProgress,
  presentProgressStyles,
  type PresentProgressProps,
} from './components/present-progress.tsx'
export {
  PresentRail,
  presentRailStyles,
  type PresentRailItem,
  type PresentRailProps,
} from './components/present-rail.tsx'
export {
  ProgressBar,
  progressBarStyles,
  type ProgressBarProps,
} from './components/progress-bar.tsx'
export {
  SelectField,
  selectFieldStyles,
  type SelectFieldProps,
} from './components/select-field.tsx'
export { Spinner, type SpinnerProps } from './components/spinner.tsx'
export {
  textLinkClassName,
  textLinkStyles,
  type TextLinkClassOptions,
  type TextLinkVariants,
} from './components/text-link.tsx'
export {
  Tab,
  TabList,
  TabPanel,
  Tabs,
  type TabListProps,
  type TabPanelProps,
  type TabProps,
  type TabsProps,
  type TabsSize,
  type TabsVariant,
} from './components/tabs.tsx'
export {
  toast,
  type ShowToastOptions,
  type ToastAction,
  type ToastId,
  type ToastPromiseMessage,
  type ToastPromiseMessages,
  type ToastPromiseOptions,
  type ToastPromiseOutcome,
} from './components/toast.ts'
export {
  Toaster,
  toasterStyles,
  type ToasterPosition,
  type ToasterProps,
  type ToastTone,
} from './components/toaster.tsx'
export { HoverCard, hoverCardStyles, type HoverCardProps } from './components/hover-card.tsx'
export {
  LinkPreviewPanel,
  linkPreviewPanelStyles,
  type LinkPreviewPanelProps,
} from './components/link-preview-panel.tsx'
export {
  InfoPopover,
  infoPopoverStyles,
  type InfoPopoverProps,
} from './components/info-popover.tsx'
export {
  Tooltip,
  TooltipProvider,
  type TooltipProps,
  type TooltipProviderProps,
} from './components/tooltip.tsx'
export {
  Tree,
  TREE_PAGE_SIZE,
  type TreeNode,
  type TreeLoadRequest,
  type TreeNodeAction,
  type TreeProps,
  type TreeSection,
} from './components/tree.tsx'
export { RelativeTime, type RelativeTimeProps } from './components/relative-time.tsx'
export { LocalTime, type LocalTimeProps } from './components/local-time.tsx'
export {
  formatMoment,
  FULL_MOMENT,
  toMoment,
  type MomentStyle,
  type MomentValue,
} from './lib/time/moment.ts'
export {
  VirtualTree,
  virtualTreeStyles,
  type VirtualTreeProps,
  type VirtualTreeRow,
} from './components/virtual-tree.tsx'
export { Popover, popoverStyles, type PopoverProps } from './components/popover.tsx'
export { Textarea, textareaStyles, type TextareaProps } from './components/textarea.tsx'
export {
  VirtualRows,
  virtualRowsStyles,
  type VirtualRowsProps,
} from './components/virtual-rows.tsx'

export {
  applyThemePreference,
  isThemePreference,
  readThemePreference,
  resolveTheme,
  writeThemePreference,
  THEME_ATTRIBUTE,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
  type ThemeStorage,
} from './theme/theme.ts'
export {
  ANIMATED_IMAGES_ATTRIBUTE,
  ANIMATED_IMAGES_PREFERENCES,
  ANIMATED_IMAGES_STORAGE_KEY,
  applyAnimatedImagesPreference,
  DEFAULT_ANIMATED_IMAGES_PREFERENCE,
  isAnimatedImagesPreference,
  readAnimatedImagesPreference,
  rememberAnimatedImagesPreference,
  type AnimatedImagesPreference,
  type AnimatedImagesStorage,
} from './motion/animated-images.ts'
/*
 * The tenant's identity (ADR-028, layer 1) is **not** re-exported here. It is
 * `@quill/ui/theme`, because only a preview surface — the design showcase, and
 * later the theme editor — ever changes an identity, and re-exporting it from
 * the barrel put every built-in theme document, the theme schema's validator,
 * and the colour doctor into the bundle of every reader who opens a document
 * (review 2026-09-13, H1). `ThemeVariantsProvider` below is the runtime seam
 * that remains.
 */
export {
  ThemeVariantsProvider,
  useThemeVariants,
  type ThemeVariantsProviderProps,
} from './theme/theme-variants.tsx'
