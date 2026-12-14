import { describe, expect, it } from 'vitest'

import {
  DEFAULT_DOCUMENT_LIST_QUERY,
  documentListSlotKey,
  documentListViewerQuery,
  formatDocumentListSort,
  isFiltered,
  NO_VIEWER,
  parseDocumentListColumns,
  parseDocumentListLimit,
  parseDocumentListSlotKey,
  parseDocumentListSort,
  parseDocumentListViewer,
} from './slot-key.ts'
import type { DocumentListQuery } from './slot-key.ts'

const FULL: DocumentListQuery = {
  type: 'decision',
  tag: 'area/docs',
  columns: ['number', 'title', 'state'],
  sort: { key: 'number', descending: true },
  limit: 20,
  noun: 'decision',
  filters: true,
}

describe('the key a list slot carries', () => {
  it('names every option and reads back to the same query', () => {
    const key = documentListSlotKey(FULL)
    expect(key).toBe(
      'documents?columns=number,title,state&sort=-number&limit=20&type=decision&tag=area/docs&noun=decision&filters',
    )
    expect(parseDocumentListSlotKey(key)).toEqual(FULL)
  })

  it('leaves out an option the block does not set', () => {
    const key = documentListSlotKey(DEFAULT_DOCUMENT_LIST_QUERY)
    expect(key).toBe('documents?columns=title,updated&sort=-updated&limit=12')
    expect(parseDocumentListSlotKey(key)).toEqual(DEFAULT_DOCUMENT_LIST_QUERY)
  })

  it('reads a key that names a slot of another kind, or no options, as no query', () => {
    expect(parseDocumentListSlotKey('children?limit=3')).toBeUndefined()
    expect(parseDocumentListSlotKey('documents?')).toBeUndefined()
  })

  it('ignores a part with no name or no value, and refuses what that leaves short', () => {
    expect(
      parseDocumentListSlotKey('documents?=x&columns=title&sort=updated&limit=3&stray'),
    ).toBeUndefined()
    expect(parseDocumentListSlotKey('documents?columns=title&limit=3')).toBeUndefined()
  })

  it('refuses a key whose options are not each readable', () => {
    const base = 'documents?columns=title&sort=updated&limit=3'
    expect(parseDocumentListSlotKey(`${base}&type=Not A Word`)).toBeUndefined()
    expect(parseDocumentListSlotKey(`${base}&tag=%`)).toBeUndefined()
    expect(parseDocumentListSlotKey(`${base}&noun=Two1`)).toBeUndefined()
    expect(parseDocumentListSlotKey('documents?columns=Title&sort=updated&limit=3')).toBeUndefined()
    expect(parseDocumentListSlotKey('documents?columns=title&sort=%&limit=3')).toBeUndefined()
    expect(
      parseDocumentListSlotKey('documents?columns=title&sort=updated&limit=99'),
    ).toBeUndefined()
  })

  it('refuses a key that is not written the way the block writes it', () => {
    expect(parseDocumentListSlotKey('documents?sort=updated&columns=title&limit=3')).toBeUndefined()
    expect(parseDocumentListSlotKey('documents?columns=title&sort=updated&limit=3')).toMatchObject({
      limit: 3,
    })
  })
})

describe('the options a list reads', () => {
  it('reads columns once each, and none at all when any is not a key', () => {
    expect(parseDocumentListColumns('title, Title,updated')).toEqual(['title', 'updated'])
    expect(parseDocumentListColumns('title,')).toBeUndefined()
    expect(parseDocumentListColumns('')).toBeUndefined()
  })

  it('reads the highest first from a leading dash', () => {
    expect(parseDocumentListSort('-decided')).toEqual({ key: 'decided', descending: true })
    expect(parseDocumentListSort('decided')).toEqual({ key: 'decided', descending: false })
    expect(parseDocumentListSort('-')).toBeUndefined()
    expect(formatDocumentListSort({ key: 'decided', descending: true })).toBe('-decided')
  })

  it('takes a page size from one to fifty and nothing else', () => {
    expect(parseDocumentListLimit('1')).toBe(1)
    expect(parseDocumentListLimit('50')).toBe(50)
    expect(parseDocumentListLimit('0')).toBeUndefined()
    expect(parseDocumentListLimit('51')).toBeUndefined()
    expect(parseDocumentListLimit('1e1')).toBeUndefined()
  })
})

const read = (search: string) => parseDocumentListViewer(new URLSearchParams(search))

describe('what the reader chose in the address', () => {
  it('reads every choice and writes them back in a fixed order', () => {
    const viewer = read('sort=-title&q=%20pdf%20&state=current&area=docs&decided=30d&after=abc_-1')
    expect(viewer).toEqual({
      text: 'pdf',
      state: 'current',
      area: 'docs',
      decided: '30d',
      sort: { key: 'title', descending: true },
      after: 'abc_-1',
      before: undefined,
    })
    expect(documentListViewerQuery(viewer)).toBe(
      '?q=pdf&state=current&area=docs&decided=30d&sort=-title&after=abc_-1',
    )
  })

  it('takes an empty or unreadable value as a choice not made', () => {
    expect(read('q=&state=&area=&decided=forever&sort=%&after=a%20b&before=!')).toEqual(NO_VIEWER)
    expect(read('')).toEqual(NO_VIEWER)
    expect(documentListViewerQuery(NO_VIEWER)).toBe('')
  })

  it('keeps the page before only when no page after was asked for', () => {
    expect(read('before=xyz').before).toBe('xyz')
    expect(read('before=xyz&after=abc').before).toBeUndefined()
    expect(documentListViewerQuery({ ...NO_VIEWER, before: 'xyz' })).toBe('?before=xyz')
  })

  it('cuts a search to a hundred characters', () => {
    expect(read(`q=${'a'.repeat(150)}`).text).toHaveLength(100)
  })

  it('counts a list as filtered once any of text, state, area or period is set', () => {
    expect(isFiltered(NO_VIEWER)).toBe(false)
    expect(isFiltered({ ...NO_VIEWER, text: 'a' })).toBe(true)
    expect(isFiltered({ ...NO_VIEWER, state: 'current' })).toBe(true)
    expect(isFiltered({ ...NO_VIEWER, area: 'docs' })).toBe(true)
    expect(isFiltered({ ...NO_VIEWER, decided: '7d' })).toBe(true)
    expect(isFiltered({ ...NO_VIEWER, sort: { key: 'title', descending: false } })).toBe(false)
  })
})
