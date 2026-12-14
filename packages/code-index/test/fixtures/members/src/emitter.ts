/** Calls a listener for each event it hears. */
export class Emitter {
  /** Listens for `a`. */
  on(event: 'a', listener: () => void): void
  /** Listens for `b`. */
  on(event: 'b', listener: () => void): void
  on(event: string, listener: () => void): void {
    this.listeners.set(event, listener)
  }

  private readonly listeners = new Map<string, () => void>()
}

/** Makes a store here. */
export function createStore(): Map<string, string> {
  return new Map()
}
