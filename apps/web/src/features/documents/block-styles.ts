import { onDemand } from '@quill/ui'

import { importOnDemand } from '../../lib/on-demand-imports.ts'

/**
 * The stylesheets of blocks most documents do not hold (quill-plan.md section
 * 31): each is its own file and its own chunk, fetched before a body that holds
 * the block is drawn, so the block is never seen unstyled and a body without it
 * pays nothing. The public site and the editor take the same files up front
 * (`PUBLIC_SITE_STYLESHEETS`, `editor-route.tsx`).
 */
const BLOCK_STYLES = [
  {
    /** A table, its reading tools and its viewer (ADR-040). */
    holds: 'table, .table-block, .table-scroll',
    sheet: onDemand(() => importOnDemand(() => import('@quill/design-css/tables.css'))),
  },
  {
    /** The documentation kit: parties, routes, casts, checks and timelines (ADR-060). */
    holds:
      '[class*="qb-route"], [class*="qb-cast"], [class*="qb-checks"], [class*="qb-timeline"], [class*="qb-step"]',
    sheet: onDemand(() => importOnDemand(() => import('@quill/design-css/doc-kit.css'))),
  },
  {
    /** Link chips, cards, compact links, file links, embeds and code permalinks (ADR-042). */
    holds: '[class^="link-"], [class*=" link-"]',
    sheet: onDemand(() => importOnDemand(() => import('@quill/design-css/link-previews.css'))),
  },
] as const

/**
 * What must arrive before these blocks are drawn: the stylesheet of each kind
 * of block they hold that has not arrived yet. Empty when there is nothing to
 * wait for, so the common body is drawn in the same turn as before. A sheet that
 * fails to load is not waited for twice: the body reads, plainer.
 */
export function blockStylesToLoad(blocks: readonly Node[]): readonly Promise<unknown>[] {
  const holder = blocks.filter((block): block is Element => block instanceof Element)
  return BLOCK_STYLES.filter(
    ({ holds, sheet }) =>
      sheet.current() === undefined &&
      holder.some((block) => block.matches(holds) || block.querySelector(holds) !== null),
  ).map(({ sheet }) => sheet.load().catch(() => undefined))
}
