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
import { pathIcon } from '../icon.ts'
import { iconButton, LARGEST, limit, VIEWER_ICONS } from '../viewer/viewer.ts'
import type { Point, Size, View } from './view.ts'
import { bound, FIT, MAX_SCALE, MIN_SCALE, pan, percentOf, wheelFactor, zoomAt } from './view.ts'
import { make, makeButton, makeHidden } from '../element.ts'

/** One press of zoom in or out. */
export const ZOOM_STEP = 1.25
/** How far one press of an arrow key pans a zoomed drawing, in pixels. */
export const KEY_PAN = 48
const FITTED = 'Already fitted to the width'
/** How long "Copied" stays on the Copy button. */
export const COPIED_MS = 1500

const ICONS = {
  out: VIEWER_ICONS.out,
  in: VIEWER_ICONS.in,
  fit: pathIcon('M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10'),
  expand: VIEWER_ICONS.expand,
} as const

const COPY_ICON = pathIcon(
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
  return bound(zoomAt(view, view.scale * wheelFactor(deltaY), origin), frame)
}

export interface FigureZoom {
  /** The frame the drawing is zoomed in: the figure's `.diagram`. */
  readonly frame: HTMLElement
  /** The figure the toolbar is added to. */
  readonly figure: HTMLElement
  /** Opens the drawing full size; the lightbox's. */
  readonly expand: (trigger: HTMLButtonElement) => void
}

/**
 * Adds the toolbar to a figure and makes its frame zoomable. Returns what takes it all away
 * again.
 */
export function enhanceFigureZoom({ frame, figure, expand }: FigureZoom): () => void {
  const doc = figure.ownerDocument
  let view: View = FIT
  const life = new AbortController()
  const { signal } = life

  const toolbar = make(doc, 'div', 'figure-toolbar')
  toolbar.setAttribute('role', 'group')
  toolbar.setAttribute('aria-label', 'Zoom')
  const readout = make(doc, 'output', 'figure-zoom-readout')
  readout.textContent = percentOf(1)
  const separator = makeHidden(doc, 'span', 'figure-toolbar-separator')
  const control = (action: keyof typeof ICONS, label: string, keys?: string): HTMLButtonElement => {
    const button = iconButton(doc, 'figure-toolbar-button', label, ICONS[action])
    button.dataset['action'] = action
    if (keys !== undefined) button.setAttribute('aria-keyshortcuts', keys)
    return button
  }
  const out = control('out', 'Zoom out', '-')
  const zoomIn = control('in', 'Zoom in', '+')
  const fit = control('fit', 'Fit to width', '0')
  const open = control('expand', 'Open full size')
  toolbar.append(out, readout, zoomIn, separator, fit, open)
  const title = figure.querySelector(':scope > .figure-title')
  if (title === null) figure.prepend(toolbar)
  else title.after(toolbar)

  // Named for the figure, with the keys it answers to, so a keyboard reader knows what it is.
  frame.tabIndex = 0
  frame.setAttribute('role', 'group')
  frame.setAttribute('aria-label', title?.textContent.trim() || 'Diagram')
  frame.setAttribute('aria-keyshortcuts', '+ - 0 ArrowLeft ArrowRight ArrowUp ArrowDown')
  frame.dataset['zoomable'] = 'true'

  const size = (): Size => frame.getBoundingClientRect()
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
    const fitted = view.scale <= MIN_SCALE
    limit(out, fitted, FITTED)
    limit(zoomIn, view.scale >= MAX_SCALE, LARGEST)
    limit(fit, fitted, FITTED)
  }
  show(FIT)

  const press = (key: string) => (): void => {
    const next = viewAfterKey(view, key, size())
    if (next !== null) show(next)
  }
  out.addEventListener('click', press('-'), { signal })
  zoomIn.addEventListener('click', press('+'), { signal })
  fit.addEventListener('click', press('0'), { signal })
  open.addEventListener(
    'click',
    () => {
      expand(open)
    },
    { signal },
  )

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
  figure.addEventListener('keydown', onKeydown, { signal })

  // Only with Ctrl or Cmd, which is also how a trackpad pinch arrives; a plain scroll over the
  // drawing is the page's.
  const onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    show(viewAfterWheel(view, event.deltaY, local(event.clientX, event.clientY), size()))
  }
  frame.addEventListener('wheel', onWheel, { passive: false, signal })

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
    drag.at = now
  }
  const onUp = (event: PointerEvent): void => {
    if (drag?.id !== event.pointerId) return
    drag = undefined
    delete frame.dataset['dragging']
  }
  frame.addEventListener('pointerdown', onDown, { signal })
  frame.addEventListener('pointermove', onMove, { signal })
  frame.addEventListener('pointerup', onUp, { signal })
  frame.addEventListener('pointercancel', onUp, { signal })

  return () => {
    toolbar.remove()
    life.abort()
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
    const ordered = block.tagName === 'OL'
    if (ordered || block.tagName === 'UL') {
      block.querySelectorAll(':scope > li').forEach((item, index) => {
        lines.push(`${ordered ? `${index + 1}.` : '-'} ${collapse(item.textContent)}`)
      })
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
  const button = makeButton(doc, 'figure-copy')
  const glyph = make(doc, 'span', 'figure-copy-glyph')
  glyph.innerHTML = COPY_ICON
  const words = doc.createElement('span')
  words.setAttribute('aria-hidden', 'true')
  words.textContent = 'Copy'
  button.append(glyph, words)
  button.setAttribute('aria-label', 'Copy text description')
  const head = make(doc, 'div', 'figure-description-head')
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
