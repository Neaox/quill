// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  descriptionText,
  enhanceFigureZoom,
  KEY_PAN,
  viewAfterKey,
  viewAfterWheel,
  ZOOM_STEP,
} from './figure-zoom.ts'
import { enhanceDiagrams } from './lightbox.ts'
import { FIT } from './view.ts'

const FRAME = { width: 400, height: 200 }

describe('zooming a figure by key', () => {
  it('zooms in and out about the middle of the frame, by a step', () => {
    const zoomed = viewAfterKey(FIT, '+', FRAME)
    expect(zoomed?.scale).toBe(ZOOM_STEP)
    // The middle of the drawing stays in the middle of the frame.
    expect(zoomed).toEqual({ scale: 1.25, x: -50, y: -25 })
    expect(viewAfterKey(zoomed ?? FIT, '-', FRAME)).toEqual(FIT)
    expect(viewAfterKey(FIT, '=', FRAME)).toEqual(zoomed)
  })

  it('fits with 0 and Home, and zooms no further than eight times', () => {
    expect(viewAfterKey({ scale: 3, x: -10, y: -10 }, '0', FRAME)).toEqual(FIT)
    expect(viewAfterKey({ scale: 3, x: -10, y: -10 }, 'Home', FRAME)).toEqual(FIT)
    const largest = { scale: 8, x: -700, y: -350 }
    expect(viewAfterKey(largest, '+', FRAME)).toBe(largest)
  })

  it('pans a zoomed drawing the way the arrow points, and stops at the edge', () => {
    const zoomed = { scale: 2, x: -100, y: -100 }
    expect(viewAfterKey(zoomed, 'ArrowRight', FRAME)).toEqual({
      scale: 2,
      x: -100 - KEY_PAN,
      y: -100,
    })
    expect(viewAfterKey(zoomed, 'ArrowLeft', FRAME)).toEqual({
      scale: 2,
      x: -100 + KEY_PAN,
      y: -100,
    })
    expect(viewAfterKey({ scale: 2, x: -10, y: 0 }, 'ArrowLeft', FRAME)).toEqual({
      scale: 2,
      x: 0,
      y: 0,
    })
    expect(viewAfterKey({ scale: 2, x: -395, y: 0 }, 'ArrowRight', FRAME)?.x).toBe(-400)
  })

  it('leaves a fitted drawing where it is when an arrow is pressed', () => {
    expect(viewAfterKey(FIT, 'ArrowDown', FRAME)).toEqual(FIT)
  })

  it('ignores any other key', () => {
    expect(viewAfterKey(FIT, 'a', FRAME)).toBeNull()
  })
})

describe('zooming a figure by wheel', () => {
  it('zooms in as the wheel turns away and out as it turns back, about the pointer', () => {
    const origin = { x: 100, y: 50 }
    const zoomedIn = viewAfterWheel(FIT, -200, origin, FRAME)
    expect(zoomedIn.scale).toBeGreaterThan(1)
    const pointed = {
      x: (origin.x - zoomedIn.x) / zoomedIn.scale,
      y: (origin.y - zoomedIn.y) / zoomedIn.scale,
    }
    expect(pointed.x).toBeCloseTo(100)
    expect(pointed.y).toBeCloseTo(50)
    expect(viewAfterWheel(zoomedIn, 200, origin, FRAME)).toEqual(FIT)
  })
})

describe('copying a description', () => {
  it('numbers an ordered list, dashes a bulleted one and keeps paragraphs as lines', () => {
    const body = document.createElement('div')
    body.innerHTML =
      '<p>Intro   words.</p><ol><li>First\n step.</li><li>Second.</li></ol><ul><li>Loose.</li></ul>'
    expect(descriptionText(body)).toBe('Intro words.\n1. First step.\n2. Second.\n- Loose.')
  })
})

/* jsdom has no modal dialogs and no pointer capture. */
function showModal(this: HTMLDialogElement): void {
  this.setAttribute('open', '')
}

function close(this: HTMLDialogElement): void {
  this.removeAttribute('open')
  this.dispatchEvent(new Event('close'))
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = showModal
  HTMLDialogElement.prototype.close = close
  Element.prototype.setPointerCapture = () => undefined
})

afterEach(() => {
  document.body.replaceChildren()
  // A test that gave the page a clipboard puts it back.
  Reflect.deleteProperty(window.navigator, 'clipboard')
  vi.restoreAllMocks()
})

function page(options: { title?: boolean; description?: boolean } = {}): HTMLElement {
  const { title = true, description = true } = options
  const article = document.createElement('article')
  article.className = 'prose'
  article.innerHTML = [
    '<div class="figure-described">',
    '<figure class="diagram-figure" aria-labelledby="user-content-figure.1.title" aria-describedby="user-content-figure.1.description">',
    title
      ? '<p class="figure-title" id="user-content-figure.1.title">How a booking travels</p>'
      : '',
    '<div class="diagram" data-diagram="svg"><svg viewBox="0 0 100 50" role="img" aria-label="The route"></svg></div>',
    '<figcaption><p>One calendar in the middle.</p></figcaption></figure>',
    description
      ? '<aside class="figure-description" aria-labelledby="user-content-figure.1.label"><p class="figure-description-label" id="user-content-figure.1.label">Text description</p><div class="figure-description-body" id="user-content-figure.1.description"><ol><li>Your app sends a booking.</li><li>The API keeps one calendar.</li></ol></div></aside>'
      : '',
    '</div>',
  ].join('')
  document.body.append(article)
  return article
}

const frameOf = (article: ParentNode): HTMLElement => {
  const found = article.querySelector<HTMLElement>('.diagram')
  if (found === null) throw new Error('no frame')
  return found
}
const button = (article: ParentNode, name: string): HTMLButtonElement => {
  const found = [...article.querySelectorAll<HTMLButtonElement>('.figure-toolbar button')].find(
    (candidate) => candidate.getAttribute('aria-label') === name,
  )
  if (found === undefined) throw new Error(`no ${name} button`)
  return found
}
const readout = (article: ParentNode): string =>
  article.querySelector('.figure-zoom-readout')?.textContent ?? ''

function key(target: Element, name: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  target.dispatchEvent(event)
  return event
}

describe('a titled figure on the page', () => {
  it('puts a labelled toolbar after the title, and leaves the bare diagram button out', () => {
    const article = page()
    enhanceDiagrams(article)

    const figure = article.querySelector('figure')
    const toolbar = figure?.querySelector('.figure-toolbar')
    expect(toolbar?.previousElementSibling?.className).toBe('figure-title')
    expect(toolbar).toHaveProperty('tagName', 'DIV')
    expect(toolbar?.getAttribute('aria-label')).toBe('Zoom')
    expect(
      [...(toolbar?.querySelectorAll('button') ?? [])].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Zoom out', 'Zoom in', 'Fit to width', 'Open full size'])
    expect(readout(article)).toBe('100%')
    expect(article.querySelector('.diagram-expand')).toBeNull()
  })

  it('names the frame by the title and makes it a focus stop', () => {
    const article = page()
    enhanceDiagrams(article)

    const frame = frameOf(article)
    expect(frame.tabIndex).toBe(0)
    expect(frame.getAttribute('role')).toBe('group')
    expect(frame.getAttribute('aria-label')).toBe('How a booking travels')
  })

  it('has the toolbar first, without a title', () => {
    const article = page({ title: false })
    enhanceDiagrams(article)

    expect(article.querySelector('figure')?.firstElementChild?.className).toBe('figure-toolbar')
    expect(frameOf(article).getAttribute('aria-label')).toBe('Diagram')
  })

  it('zooms in and out and fits, in whole percent, and says when it can go no further', () => {
    const article = page()
    enhanceDiagrams(article)
    const frame = frameOf(article)

    expect(button(article, 'Zoom out').getAttribute('aria-disabled')).toBe('true')
    expect(button(article, 'Zoom out').title).toBe('Already fitted to the width')
    button(article, 'Zoom in').click()
    expect(readout(article)).toBe('125%')
    expect(frame.style.getPropertyValue('--zoom-scale')).toBe('1.25')
    expect(frame.dataset['zoomed']).toBe('true')
    expect(button(article, 'Zoom out').hasAttribute('aria-disabled')).toBe(false)
    button(article, 'Zoom in').click()
    expect(readout(article)).toBe('156%')
    button(article, 'Fit to width').click()
    expect(readout(article)).toBe('100%')
    expect(frame.dataset['zoomed']).toBe('false')
    expect(frame.style.getPropertyValue('--zoom-x')).toBe('0px')
  })

  it('stops at eight times and says so', () => {
    const article = page()
    enhanceDiagrams(article)
    for (let press = 0; press < 12; press += 1) button(article, 'Zoom in').click()

    expect(readout(article)).toBe('800%')
    expect(button(article, 'Zoom in').getAttribute('aria-disabled')).toBe('true')
    expect(button(article, 'Zoom in').title).toBe('Already at the largest size')
  })

  it('zooms with + - and 0, and pans with the arrows only from the frame', () => {
    const article = page()
    enhanceDiagrams(article)
    const frame = frameOf(article)

    expect(key(frame, '+').defaultPrevented).toBe(true)
    expect(readout(article)).toBe('125%')
    key(frame, '+')
    key(frame, '-')
    expect(readout(article)).toBe('125%')
    key(frame, '0')
    expect(readout(article)).toBe('100%')

    // Fitted, an arrow is the page's own scroll.
    expect(key(frame, 'ArrowDown').defaultPrevented).toBe(false)
    key(frame, '+')
    key(frame, '+')
    // jsdom measures a frame at 0 by 0, so the drawing has nowhere to go; the key still
    // belongs to the frame while zoomed.
    expect(key(frame, 'ArrowDown').defaultPrevented).toBe(true)
    // An arrow pressed on a button is the button's.
    expect(key(button(article, 'Zoom in'), 'ArrowDown').defaultPrevented).toBe(false)
    // A browser's own zoom is left alone.
    expect(key(frame, '+', { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(key(frame, '0', { metaKey: true }).defaultPrevented).toBe(false)
  })

  it('zooms by wheel only with Ctrl or Cmd held, so the page still scrolls', () => {
    const article = page()
    enhanceDiagrams(article)
    const frame = frameOf(article)
    const wheel = (init: WheelEventInit): WheelEvent => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
      frame.dispatchEvent(event)
      return event
    }

    expect(wheel({ deltaY: -100 }).defaultPrevented).toBe(false)
    expect(readout(article)).toBe('100%')
    expect(wheel({ deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true)
    expect(readout(article)).toBe('122%')
    expect(wheel({ deltaY: -100, metaKey: true }).defaultPrevented).toBe(true)
    expect(readout(article)).toBe('149%')
  })

  it('drags a zoomed drawing, within its frame, and leaves a fitted one to the page', () => {
    const article = page()
    enhanceDiagrams(article)
    const frame = frameOf(article)
    frame.getBoundingClientRect = () => new DOMRect(0, 0, 400, 200)
    const pointer = (type: string, x: number, y: number): void => {
      frame.dispatchEvent(
        new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1 }),
      )
    }

    pointer('pointerdown', 100, 100)
    pointer('pointermove', 60, 100)
    expect(frame.style.getPropertyValue('--zoom-x')).toBe('0px')
    expect(frame.dataset['dragging']).toBeUndefined()

    button(article, 'Zoom in').click()
    button(article, 'Zoom in').click()
    const before = Number.parseFloat(frame.style.getPropertyValue('--zoom-x'))
    pointer('pointerdown', 100, 100)
    expect(frame.dataset['dragging']).toBe('true')
    pointer('pointermove', 80, 90)
    expect(Number.parseFloat(frame.style.getPropertyValue('--zoom-x'))).toBe(before - 20)
    pointer('pointermove', 900, 900)
    expect(frame.style.getPropertyValue('--zoom-x')).toBe('0px')
    pointer('pointerup', 900, 900)
    expect(frame.dataset['dragging']).toBeUndefined()
  })

  it('opens the lightbox from the last button, and gives focus back to it', () => {
    const article = page()
    enhanceDiagrams(article)
    const open = button(article, 'Open full size')
    open.click()

    const dialog = document.querySelector('dialog.lightbox')
    expect(dialog?.getAttribute('aria-label')).toBe('One calendar in the middle.')
    expect(dialog?.querySelector('svg')).not.toBeNull()
    expect(frameOf(article).querySelector('svg')).toBeNull()
    ;(dialog as HTMLDialogElement).close()
    expect(frameOf(article).querySelector('svg')).not.toBeNull()
  })

  it('takes everything away again', () => {
    const article = page()
    const undo = enhanceDiagrams(article)
    button(article, 'Zoom in').click()
    undo()

    expect(article.querySelector('.figure-toolbar')).toBeNull()
    expect(article.querySelector('.figure-copy')).toBeNull()
    const frame = frameOf(article)
    expect(frame.hasAttribute('tabindex')).toBe(false)
    expect(frame.hasAttribute('style')).toBe(false)
  })

  it('does nothing twice when it is enhanced again', () => {
    const article = page()
    enhanceDiagrams(article)
    enhanceDiagrams(article)

    expect(article.querySelectorAll('.figure-toolbar')).toHaveLength(1)
    expect(article.querySelectorAll('.figure-copy')).toHaveLength(1)
  })

  it('works on a frame handed to it directly', () => {
    const figure = document.createElement('figure')
    const frame = document.createElement('div')
    figure.append(frame)
    document.body.append(figure)
    const expand = vi.fn<() => void>()
    const undo = enhanceFigureZoom({ frame, figure, expand })
    figure.querySelector<HTMLButtonElement>('[data-action="expand"]')?.click()

    expect(expand).toHaveBeenCalledOnce()
    undo()
  })
})

describe('the text description', () => {
  it('stays real text in the page, with a Copy button added beside its label', () => {
    const article = page()
    enhanceDiagrams(article)

    const aside = article.querySelector('.figure-description')
    expect(aside?.querySelector('.figure-description-body')?.textContent).toContain(
      'Your app sends a booking.',
    )
    const copy = aside?.querySelector<HTMLButtonElement>('.figure-copy')
    expect(copy?.getAttribute('aria-label')).toBe('Copy text description')
    expect(copy?.parentElement?.className).toBe('figure-description-head')
    expect(copy?.parentElement?.firstElementChild?.id).toBe('user-content-figure.1.label')
  })

  it('copies the description as numbered lines and says it did', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve())
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    const article = page()
    enhanceDiagrams(article)
    const copy = article.querySelector<HTMLButtonElement>('.figure-copy')
    copy?.click()
    await vi.waitFor(() => {
      expect(copy?.textContent).toContain('Copied')
    })

    expect(writeText).toHaveBeenCalledWith(
      '1. Your app sends a booking.\n2. The API keeps one calendar.',
    )
  })

  it('says to select the text when the browser refuses the clipboard', async () => {
    const article = page()
    enhanceDiagrams(article)
    const copy = article.querySelector<HTMLButtonElement>('.figure-copy')
    copy?.click()
    await vi.waitFor(() => {
      expect(copy?.textContent).toContain('Select the text to copy it')
    })
  })

  it('gets its Copy button without a diagram to zoom', () => {
    const article = document.createElement('article')
    article.innerHTML =
      '<aside class="figure-description"><p class="figure-description-label">Text description</p><div class="figure-description-body"><p>Words.</p></div></aside>'
    document.body.append(article)
    enhanceDiagrams(article)

    expect(article.querySelector('.figure-copy')).not.toBeNull()
  })
})
