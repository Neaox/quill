import { describe, expect, it } from 'vitest'

import { buildCodeIndex } from './build.ts'

const root = process.cwd()
const scope = 'packages/code-index/test/fixtures/members'

function build() {
  return buildCodeIndex({
    root,
    scopes: [scope],
    files: [`${scope}/src/emitter.ts`, `${scope}/src/build.ts`],
    tool: 'test',
    generatedAt: '2026-11-12T12:00:00.000Z',
  })
}

describe('class members and doc links', () => {
  it('keeps one symbol for an overloaded method, as it does for a function', () => {
    const symbols = build().files[`${scope}/src/emitter.ts`]?.symbols ?? []
    const on = symbols.filter((symbol) => symbol.name === 'on')

    expect(on).toHaveLength(1)
    expect(on[0]).toMatchObject({ kind: 'method', parent: { name: 'Emitter' } })
    const monikers = symbols.map((symbol) => symbol.moniker)
    expect(new Set(monikers).size).toBe(monikers.length)
  })

  it('leaves a bare name two symbols share unresolved, and resolves a qualified member', () => {
    const wire = build().files[`${scope}/src/build.ts`]?.symbols.find(
      (symbol) => symbol.name === 'wire',
    )

    expect(wire?.seeAlso?.find((reference) => reference.name === 'createStore')).toEqual({
      name: 'createStore',
    })
    expect(wire?.seeAlso?.find((reference) => reference.name === 'on')?.moniker).toMatch(
      /emitter\.ts#Emitter\.on$/,
    )
  })
})
