import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

import '@testing-library/jest-dom/vitest'

import { preloadOverlays } from '@quill/ui'

afterEach(cleanup)

// The default second is too little on a machine running every suite at once.
configure({ asyncUtilTimeout: 10_000 })

// jsdom lays nothing out; these are the least the drawing and menus need to run.
class Observer {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
Object.defineProperty(globalThis, 'ResizeObserver', { value: Observer, writable: true })
class Matrix {
  m22 = 1
}
Object.defineProperty(globalThis, 'DOMMatrixReadOnly', { value: Matrix, writable: true })
for (const name of ['hasPointerCapture', 'setPointerCapture', 'releasePointerCapture'] as const) {
  Object.defineProperty(Element.prototype, name, { value: () => false, writable: true })
}
Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => {}, writable: true })
Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  value: () => null,
  writable: true,
  configurable: true,
})

await preloadOverlays()
