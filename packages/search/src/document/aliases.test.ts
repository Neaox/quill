import { describe, expect, it } from 'vitest'

import { extractAliases, MAX_ALIAS_LENGTH, MAX_ALIASES } from './aliases.ts'

describe('extractAliases', () => {
  it('reads the other names a document is known by, trimmed, in written order', () => {
    expect(extractAliases({ aliases: [' Channel manager ', 'OTA sync'] })).toEqual([
      'Channel manager',
      'OTA sync',
    ])
  })

  it('reads a single name written without a list', () => {
    expect(extractAliases({ aliases: 'Front desk' })).toEqual(['Front desk'])
  })

  it('has none when the front matter names none', () => {
    expect(extractAliases({})).toEqual([])
    expect(extractAliases({ aliases: null })).toEqual([])
  })

  it('keeps one of the names that differ only in case, the first written', () => {
    expect(extractAliases({ aliases: ['PMS', 'pms', 'Property system'] })).toEqual([
      'PMS',
      'Property system',
    ])
  })

  it('drops what is not a name: empty text, numbers, objects, overlong names', () => {
    expect(
      extractAliases({
        aliases: ['', '   ', 42, { name: 'x' }, 'a'.repeat(MAX_ALIAS_LENGTH + 1), 'Kept'],
      }),
    ).toEqual(['Kept'])
  })

  it(`keeps at most ${MAX_ALIASES}`, () => {
    const many = Array.from({ length: MAX_ALIASES + 5 }, (_, index) => `name ${index}`)
    expect(extractAliases({ aliases: many })).toHaveLength(MAX_ALIASES)
  })
})
