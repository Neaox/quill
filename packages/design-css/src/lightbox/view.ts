/*
 * The arithmetic of zooming and panning a drawing, shared by the lightbox and by the zoom a
 * figure carries on the page itself (`figure-zoom.ts`). Pure: numbers in, numbers out.
 *
 * A scale and an offset, in the stage's own pixels with the drawing fitted to it at scale 1,
 * which is why 1 is the floor: smaller than fitting the stage shows nothing more.
 */

export interface View {
  readonly scale: number
  readonly x: number
  readonly y: number
}

export interface Point {
  readonly x: number
  readonly y: number
}

export const MIN_SCALE = 1
export const MAX_SCALE = 8

/** The drawing fitted to the stage. */
export const FIT: View = { scale: 1, x: 0, y: 0 }

export function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
}

/**
 * Zooms to `scale` about `origin`, keeping the point of the drawing under the
 * origin where it was on screen, as a pinch or a wheel under the pointer does.
 * Back at scale 1 the drawing is fitted again, whatever the panning was.
 */
export function zoomAt(view: View, scale: number, origin: Point): View {
  const next = clampScale(scale)
  if (next === view.scale) return view
  if (next === MIN_SCALE) return FIT
  const ratio = next / view.scale
  return {
    scale: next,
    x: origin.x - (origin.x - view.x) * ratio,
    y: origin.y - (origin.y - view.y) * ratio,
  }
}

/** Moves the view by what was dragged; a fitted drawing has nowhere to go. */
export function pan(view: View, by: Point): View {
  if (view.scale === MIN_SCALE) return view
  return { scale: view.scale, x: view.x + by.x, y: view.y + by.y }
}

/** The size of the frame a drawing is zoomed in. */
export interface Size {
  readonly width: number
  readonly height: number
}

/**
 * Keeps a zoomed drawing covering its frame, so panning stops at an edge instead of leaving the
 * frame empty. The lightbox lets the drawing go anywhere; a figure on the page does not.
 */
export function bound(view: View, frame: Size): View {
  if (view.scale === MIN_SCALE) return FIT
  const x = Math.min(0, Math.max(frame.width * (1 - view.scale), view.x))
  const y = Math.min(0, Math.max(frame.height * (1 - view.scale), view.y))
  return x === view.x && y === view.y ? view : { scale: view.scale, x, y }
}

const WHEEL_SENSITIVITY = 0.002

/** The factor the scale changes by when the wheel turns by `deltaY`. */
export function wheelFactor(deltaY: number): number {
  return Math.exp(-deltaY * WHEEL_SENSITIVITY)
}

/** The readout's number: the scale in whole percent, as "150%". */
export function percentOf(scale: number): string {
  return `${Math.round(scale * 100)}%`
}
