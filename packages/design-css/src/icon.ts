/**
 * The one outline icon every control draws: 16 by 16, a 1.5 stroke in the text colour, hidden from
 * assistive technology because its button carries the name. Drawn once here so each caller
 * brings only its paths.
 */

/** The icon for `paths` (SVG elements), under `className` when it has one for the stylesheet. */
export const strokeIcon = (paths: string, className?: string): string =>
  `<svg${className === undefined ? '' : ` class="${className}"`} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`

/** An icon of one path. */
export const pathIcon = (d: string): string => strokeIcon(`<path d="${d}"/>`)
