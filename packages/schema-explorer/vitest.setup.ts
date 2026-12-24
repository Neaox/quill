import { createRequire } from 'node:module'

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

// jsdom has no workers: ELK's own stand-in runs the same layout in this thread.
const stand: { Worker: new () => object } = createRequire(import.meta.url)(
  'elkjs/lib/elk-worker.js',
)
class LayoutWorker extends stand.Worker {
  addEventListener(): void {}
  terminate(): void {}
}
Object.defineProperty(globalThis, 'Worker', { value: LayoutWorker, writable: true })

await preloadOverlays()
