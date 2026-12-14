/**
 * The zoom a figure carries on the page itself, and the Copy button on its text description.
 *
 * A figure written with a title or a description (`:::figure[Title]`, `packages/markdown`
 * `figure.ts`) shows its drawing in a frame with a toolbar above it: zoom out, the zoom in whole
 * percent, zoom in, fit, and open full size in the lightbox (`lightbox.ts`). The drawing zooms
 * and pans inside its frame, so the page around it does not move. The frame is a focus stop:
 * `+`, `-` and `0` zoom and fit, and the arrow keys pan once it is zoomed. The wheel zooms only
 * with Ctrl or Cmd held (a trackpad pinch arrives as exactly that), so a plain scroll still
 * scrolls the page. Dragging pans a zoomed drawing.
 *
 * The drawing is moved by custom properties on the frame (`--zoom-scale`, `--zoom-x`,
 * `--zoom-y`), which `prose.css` turns into a transform that waits for a reader who has not
 * asked for reduced motion. The script touches no drawing itself, so a diagram that is drawn
 * again, when the theme changes, keeps its zoom.
 *
 * Enhancement only, framework-free and dependency-free like the lightbox: the application and
 * the public reader script both run it. Without it the figure is a title, a drawing, a caption
 * and the description beside it, all of it text.
 */

import { announce, writeClipboard } from '../code-blocks/copy.ts'
import { VIEWER_ICONS } from '../viewer/viewer.ts'
import type { Point, Size, View } from './view.ts'
import { bound, FIT, MAX_SCALE, MIN_SCALE, pan, percentOf, zoomAt } from './view.ts'

/** One press of zoom in or out. */
export const ZOOM_STEP = 1.25
/** How far one press of an arrow key pans a zoomed drawing, in pixels. */
export const KEY_PAN = 48
const WHEEL_SENSITIVITY = 0.002
/** How long "Copied" stays on the Copy button. */
export const COPIED_MS = 1500

const icon = (path: string): string =>
  `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`

const ICONS = {
  out: icon('M3.5 8h9'),
  in: icon('M3.5 8h9M8 3.5v9'),
  fit: icon('M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10'),
  expand: VIEWER_ICONS.expand,
} as const

const COPY_ICON = icon(
  'M5.75 5.75h7.5v7.5h-7.5zM10.25 3.6A1.35 1.35 0 0 0 9 2.75H4A1.25 1.25 0 0 0 2.75 4v5c0 .58.37 1.08.85 1.25',
)

/**
 * The zoom after a key, or null when the key is not one the zoom uses. `+` and `=` zoom in, `-`
 * zooms out, `0` and Home fit, and an arrow pans a zoomed drawing in the direction it points,
 * which moves the drawing the other way, as scrolling does.
 */
export function viewAfterKey(view: View, key: string, frame: Size): View | null {
  const centre: Point = { x: frame.width / 2, y: frame.height / 2 }
  const zoomed = (scale: number): View => bound(zoomAt(view, scale, centre), frame)
  switch (key) {
    case '+':
    case '=':
      return zoomed(view.scale * ZOOM_STEP)
    case '-':
      return zoomed(view.scale / ZOOM_STEP)
    case '0':
    case 'Home':
      return FIT
    case 'ArrowLeft':
      return bound(pan(view, { x: KEY_PAN, y: 0 }), frame)
    case 'ArrowRight':
      return bound(pan(view, { x: -KEY_PAN, y: 0 }), frame)
    case 'ArrowUp':
      return bound(pan(view, { x: 0, y: KEY_PAN }), frame)
    case 'ArrowDown':
      return bound(pan(view, { x: 0, y: -KEY_PAN }), frame)
    default:
      return null
  }
}

/** The zoom after the wheel turns by `deltaY` over `origin`. */
export function viewAfterWheel(view: View, deltaY: number, origin: Point, frame: Size): View {
  return bound(zoomAt(view, view.scale * Math.exp(-deltaY * WHEEL_SENSITIVITY), origin), frame)
}

export interface FigureZoom {
  /** The frame the drawing is zoomed in: the figure's `.diagram`. */
  readonly frame: HTMLElement
  /** The figure the toolbar is added to. */
  readonly figure: HTMLElement
  /** Opens the drawing full size; the lightbox's. */
  readonly expand: (trigger: HTMLButtonElement) => void
}

/*
 * At a limit the button stays where it is, disabled with its reason: `aria-disabled`, not
 * `disabled`, so it stays focusable and the reason can be read (`docs/design/feedback.md`).
 */
function limit(button: HTMLButtonElement, reached: boolean, reason: string): void {
  if (reached) {
    button.setAttribute('aria-disabled', 'true')
    button.title = reason
  } else {
    button.removeAttribute('aria-disabled')
    button.removeAttribute('title')
  }
}

/** The figure's title, the words that name the frame. */
function titleOf(figure: Element): string | null {
  const text = figure.querySelector(':scope > .figure-title')?.textContent?.trim() ?? ''
  return text === '' ? null : text
}

/**
 * Adds the toolbar to a figure and makes its frame zoomable. Returns what takes it all away
 * again.
 */
export function enhanceFigureZoom({ frame, figure, expand }: FigureZoom): () => void {
  const doc = figure.ownerDocument
  let view: View = FIT

  const toolbar = doc.createElement('div')
  toolbar.className = 'figure-toolbar'
  toolbar.setAttribute('role', 'group')
  toolbar.setAttribute('aria-label', 'Zoom')
  const readout = doc.createElement('output')
  readout.className = 'figure-zoom-readout'
  readout.textContent = percentOf(1)
  const separator = doc.createElement('span')
  separator.className = 'figure-toolbar-separator'
  separator.setAttribute('aria-hidden', 'true')
  const control = (action: keyof typeof ICONS, label: string): HTMLButtonElement => {
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'figure-toolbar-button'
    button.dataset['action'] = action
    button.setAttribute('aria-label', label)
    button.innerHTML = ICONS[action]
    return button
  }
  const out = control('out', 'Zoom out')
  const zoomIn = control('in', 'Zoom in')
  const fit = control('fit', 'Fit to width')
  const open = control('expand', 'Open full size')
  zoomIn.setAttribute('aria-keyshortcuts', '+')
  out.setAttribute('aria-keyshortcuts', '-')
  fit.setAttribute('aria-keyshortcuts', '0')
  toolbar.append(out, readout, zoomIn, separator, fit, open)
  const title = figure.querySelector(':scope > .figure-title')
  if (title === null) figure.prepend(toolbar)
  else title.after(toolbar)

  // Named for the figure, with the keys it answers to, so a keyboard reader knows what it is.
  frame.tabIndex = 0
  frame.setAttribute('role', 'group')
  frame.setAttribute('aria-label', titleOf(figure) ?? 'Diagram')
  frame.setAttribute('aria-keyshortcuts', '+ - 0 ArrowLeft ArrowRight ArrowUp ArrowDown')
  frame.dataset['zoomable'] = 'true'

  const size = (): Size => {
    const box = frame.getBoundingClientRect()
    return { width: box.width, height: box.height }
  }
  const local = (clientX: number, clientY: number): Point => {
    const box = frame.getBoundingClientRect()
    return { x: clientX - box.left, y: clientY - box.top }
  }

  const show = (next: View): void => {
    view = next
    frame.style.setProperty('--zoom-scale', String(view.scale))
    frame.style.setProperty('--zoom-x', `${view.x}px`)
    frame.style.setProperty('--zoom-y', `${view.y}px`)
    frame.dataset['zoomed'] = String(view.scale > MIN_SCALE)
    readout.textContent = percentOf(view.scale)
    limit(out, view.scale <= MIN_SCALE, 'Already fitted to the width')
    limit(zoomIn, view.scale >= MAX_SCALE, 'Already at the largest size')
    limit(fit, view.scale <= MIN_SCALE, 'Already fitted to the width')
  }
  show(FIT)

  const press = (key: string) => (): void => {
    const next = viewAfterKey(view, key, size())
    if (next !== null) show(next)
  }
  const onOut = press('-')
  const onIn = press('+')
  const onFit = press('0')
  const onExpand = (): void => {
    expand(open)
  }
  out.addEventListener('click', onOut)
  zoomIn.addEventListener('click', onIn)
  fit.addEventListener('click', onFit)
  open.addEventListener('click', onExpand)

  const onKeydown = (event: KeyboardEvent): void => {
    // The browser's own zoom and a shortcut of the reader's are theirs.
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const arrow = event.key.startsWith('Arrow')
    // An arrow is for panning only from the frame, and a button keeps Enter and Space.
    if (arrow && event.target !== frame) return
    if (arrow && view.scale === MIN_SCALE) return
    const next = viewAfterKey(view, event.key, size())
    if (next === null) return
    event.preventDefault()
    show(next)
  }
  figure.addEventListener('keydown', onKeydown)

  // Only with Ctrl or Cmd, which is also how a trackpad pinch arrives; a plain scroll over the
  // drawing is the page's.
  const onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    show(viewAfterWheel(view, event.deltaY, local(event.clientX, event.clientY), size()))
  }
  frame.addEventListener('wheel', onWheel, { passive: false })

  // A zoomed drawing is dragged; a fitted one has nowhere to go and leaves the gesture to the
  // page, which `prose.css` says with `touch-action`.
  let drag: { readonly id: number; at: Point } | undefined
  const onDown = (event: PointerEvent): void => {
    if (view.scale === MIN_SCALE || (event.pointerType === 'mouse' && event.button !== 0)) return
    frame.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, at: local(event.clientX, event.clientY) }
    frame.dataset['dragging'] = 'true'
  }
  const onMove = (event: PointerEvent): void => {
    if (drag?.id !== event.pointerId) return
    const now = local(event.clientX, event.clientY)
    show(bound(pan(view, { x: now.x - drag.at.x, y: now.y - drag.at.y }), size()))
    drag = { id: event.pointerId, at: now }
  }
  const onUp = (event: PointerEvent): void => {
    if (drag?.id !== event.pointerId) return
    drag = undefined
    delete frame.dataset['dragging']
  }
  frame.addEventListener('pointerdown', onDown)
  frame.addEventListener('pointermove', onMove)
  frame.addEventListener('pointerup', onUp)
  frame.addEventListener('pointercancel', onUp)

  return () => {
    toolbar.remove()
    figure.removeEventListener('keydown', onKeydown)
    frame.removeEventListener('wheel', onWheel)
    frame.removeEventListener('pointerdown', onDown)
    frame.removeEventListener('pointermove', onMove)
    frame.removeEventListener('pointerup', onUp)
    frame.removeEventListener('pointercancel', onUp)
    for (const name of ['tabindex', 'role', 'aria-label', 'aria-keyshortcuts', 'style']) {
      frame.removeAttribute(name)
    }
    delete frame.dataset['zoomable']
    delete frame.dataset['zoomed']
    delete frame.dataset['dragging']
  }
}

/* --- The text description ------------------------------------------------ */

/**
 * A description as plain text for the clipboard: a numbered list as numbered lines, a bulleted
 * one as dashes, any other block as a line, with a blank line between blocks that are not list
 * items.
 */
export function descriptionText(body: Element): string {
  const lines: string[] = []
  for (const block of body.children) {
    const items = [...block.querySelectorAll(':scope > li')]
    if (block.tagName === 'OL') {
      items.forEach((item, index) => {
        lines.push(`${index + 1}. ${collapse(item.textContent)}`)
      })
    } else if (block.tagName === 'UL') {
      for (const item of items) lines.push(`- ${collapse(item.textContent)}`)
    } else {
      lines.push(collapse(block.textContent))
    }
  }
  return lines.join('\n')
}

const collapse = (text: string): string => text.replaceAll(/\s+/gu, ' ').trim()

/** Adds the Copy button to a figure's text description. Returns what removes it. */
export function enhanceDescription(aside: HTMLElement): () => void {
  const doc = aside.ownerDocument
  const label = aside.querySelector(':scope > .figure-description-label')
  const body = aside.querySelector(':scope > .figure-description-body')
  if (label === null || body === null || aside.querySelector('.figure-copy') !== null) {
    return () => undefined
  }
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'figure-copy'
  const glyph = doc.createElement('span')
  glyph.className = 'figure-copy-glyph'
  glyph.innerHTML = COPY_ICON
  const words = doc.createElement('span')
  words.setAttribute('aria-hidden', 'true')
  words.textContent = 'Copy'
  button.append(glyph, words)
  button.setAttribute('aria-label', 'Copy text description')
  const head = doc.createElement('div')
  head.className = 'figure-description-head'
  label.replaceWith(head)
  head.append(label, button)

  let timer: ReturnType<typeof setTimeout> | undefined
  const onClick = (): void => {
    void writeClipboard(descriptionText(body), doc.defaultView?.navigator.clipboard).then(
      (done) => {
        words.textContent = done ? 'Copied' : 'Select the text to copy it'
        announce(doc, done ? 'Copied' : 'Couldn’t copy. Select the text to copy it.')
        clearTimeout(timer)
        timer = setTimeout(() => {
          words.textContent = 'Copy'
        }, COPIED_MS)
      },
    )
  }
  button.addEventListener('click', onClick)
  return () => {
    clearTimeout(timer)
    button.removeEventListener('click', onClick)
    head.replaceWith(label)
  }
}
