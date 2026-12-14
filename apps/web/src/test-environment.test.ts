import { describe, expect, it } from 'vitest'

/*
 * The web suite's jsdom, as `testing/browser-shims.ts` leaves it. jsdom
 * reports each API it does not implement, once per call, on a console of its
 * own (Vitest exposes the instance as `globalThis.jsdom`): a full run printed
 * some 1,200 such lines, which buried the warnings that mean something. These
 * two are quietly what jsdom already does.
 */

interface JsdomConsole {
  on(event: 'jsdomError', listener: (error: Error) => void): void
  off(event: 'jsdomError', listener: (error: Error) => void): void
}

function isJsdomConsole(value: unknown): value is JsdomConsole {
  return typeof value === 'object' && value !== null && 'on' in value && 'off' in value
}

/** What jsdom reported as unimplemented while `act` ran. */
function reportedDuring(act: () => void): readonly string[] {
  const holder: unknown = Reflect.get(globalThis, 'jsdom')
  const virtualConsole: unknown =
    typeof holder === 'object' && holder !== null ? Reflect.get(holder, 'virtualConsole') : null
  if (!isJsdomConsole(virtualConsole)) throw new Error('This suite expects Vitest’s jsdom')
  const reported: string[] = []
  const listen = (error: Error): void => {
    reported.push(error.message)
  }
  virtualConsole.on('jsdomError', listen)
  try {
    act()
  } finally {
    virtualConsole.off('jsdomError', listen)
  }
  return reported
}

describe('the test environment', () => {
  it('answers a canvas context with null, as jsdom does, without reporting it', () => {
    let context: unknown
    const reported = reportedDuring(() => {
      context = document.createElement('canvas').getContext('2d')
    })

    expect(context).toBeNull()
    expect(reported).toEqual([])
  })

  it('scrolls the window nowhere, as jsdom does, without reporting it', () => {
    const reported = reportedDuring(() => {
      window.scrollTo(0, 100)
      window.scrollTo({ top: 0 })
    })

    expect(window.scrollY).toBe(0)
    expect(reported).toEqual([])
  })
})
