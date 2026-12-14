import type { Emitter } from './emitter.ts'

/** Makes a store with the same name as the one in `emitter.ts`. */
export function createStore(): Set<string> {
  return new Set()
}

/**
 * Wires an emitter. See {@link createStore}, which two modules declare.
 *
 * @see Emitter.on
 */
export function wire(emitter: Emitter): void {
  emitter.on('a', () => undefined)
}
