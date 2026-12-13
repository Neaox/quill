import { describe, expect, it } from 'vitest'

import { alsoCalled } from './also-called.ts'

describe('alsoCalled', () => {
  const aliases = ['Channel manager', 'OTA sync']

  it('names the alias a query found a document by, when its title does not hold the words', () => {
    expect(alsoCalled(['channel', 'manager'], 'Peers and adapters', aliases)).toBe(
      'Channel manager',
    )
  })

  it('matches a word as search matches it: case and a plural do not matter', () => {
    expect(alsoCalled(['Managers'], 'Peers and adapters', aliases)).toBe('Channel manager')
  })

  it('matches a quoted phrase word by word', () => {
    expect(alsoCalled(['ota sync'], 'Peers and adapters', aliases)).toBe('OTA sync')
  })

  it('says nothing when the title already explains the match', () => {
    expect(alsoCalled(['adapters'], 'Peers and adapters', ['Adapters and peers'])).toBeNull()
  })

  it('says nothing when no alias holds a word of the query', () => {
    expect(alsoCalled(['bookings'], 'Peers and adapters', aliases)).toBeNull()
    expect(alsoCalled([], 'Peers and adapters', aliases)).toBeNull()
  })

  it('does not stretch a short word into a longer one', () => {
    expect(alsoCalled(['ota'], 'Sync', ['Otago office'])).toBeNull()
  })

  it('names the alias that holds the most of the query', () => {
    expect(
      alsoCalled(['channel', 'sync'], 'Peers', ['Channel manager', 'Channel sync', 'Sync']),
    ).toBe('Channel sync')
  })
})
