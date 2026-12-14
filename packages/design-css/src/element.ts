/** A new element of `tag` with its class, the first two lines of nearly every part built here. */
export function make<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag)
  element.className = className
  return element
}

/** A `type="button"` button with its class. */
export function makeButton(doc: Document, className: string): HTMLButtonElement {
  const button = make(doc, 'button', className)
  button.type = 'button'
  return button
}

/** An element with its class that assistive technology skips: decoration, or a copy of something. */
export function makeHidden<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const element = make(doc, tag, className)
  element.setAttribute('aria-hidden', 'true')
  return element
}
