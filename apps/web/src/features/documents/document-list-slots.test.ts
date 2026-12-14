import { documentListSlotKey, parseDocumentListSlotKey } from '@quill/markdown/document-list-slot'
import { renderDocumentList } from '@quill/markdown'
import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  DOCUMENT_LIST_UNAVAILABLE,
  fillDocumentListSlots,
  type DocumentListSlotsOptions,
} from './document-list-slots.ts'

const KEY =
  'documents?columns=number,title,state&sort=-decided&limit=12&type=decision&noun=decision&filters'
const query = parseDocumentListSlotKey(KEY)
if (query === undefined) throw new Error('the test key does not parse')

const SLOT = `<section class="live-block document-list" data-live-block="documents" data-live-key="${KEY}" aria-label="Documents"><p class="document-list-fallback">The matching documents are listed here.</p></section>`

const LISTING = {
  rows: [
    {
      id: 'a',
      title: 'Webhook retries',
      href: '/d/a',
      updated: '2026-12-04T00:00:00Z',
      properties: { number: ['0175'], state: ['current'] },
    },
  ],
  matched: 5,
  total: 5,
  first: 1,
  next: 'c',
  previous: undefined,
  states: [{ value: 'current', count: 5 }],
  areas: [],
  today: '2026-12-13',
}
const html = (viewer = {}) =>
  renderDocumentList(
    LISTING,
    query,
    {
      text: undefined,
      state: undefined,
      area: undefined,
      decided: undefined,
      sort: undefined,
      after: undefined,
      before: undefined,
      ...viewer,
    },
    'Decisions',
  )

function mount(): HTMLElement {
  document.body.innerHTML = `<main><article class="prose">${SLOT}</article></main>`
  const article = document.querySelector('article')
  if (article === null) throw new Error('no article')
  return article
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
})

describe('filling document list slots', () => {
  it('asks for the options the key names and the choices in the address, and draws the table', async () => {
    window.history.replaceState(null, '', '/w/x/d/y?state=current&q=hook')
    const article = mount()
    const load = vi.fn<DocumentListSlotsOptions['load']>(async () => ({ html: html(), count: 1 }))
    const stop = fillDocumentListSlots(article, { load })
    const slot = article.querySelector('section')
    expect(slot?.getAttribute('aria-busy')).toBe('true')
    expect(documentListSlotKey(load.mock.calls[0]?.[0] ?? query)).toBe(KEY)
    expect(load.mock.calls[0]?.[1].get('state')).toBe('current')
    expect(load.mock.calls[0]?.[1].get('q')).toBe('hook')
    await settle()
    expect(slot?.hasAttribute('aria-busy')).toBe(false)
    expect(slot?.querySelector('.document-list-fallback')).toBeNull()
    expect(slot?.querySelector('table th[scope="col"]')).not.toBeNull()
    await expectNoAccessibilityViolations(document.body)
    stop()
  })

  it('follows a link in the table by changing the address and asking again', async () => {
    const article = mount()
    const load = vi.fn<DocumentListSlotsOptions['load']>(async () => ({ html: html(), count: 1 }))
    fillDocumentListSlots(article, { load })
    await settle()
    article.querySelector<HTMLAnchorElement>('nav.document-list-pager a')?.click()
    await settle()
    expect(window.location.search).toBe('?after=c')
    expect(load).toHaveBeenCalledTimes(2)
    expect(load.mock.calls[1]?.[1].get('after')).toBe('c')
  })

  it('submits the filter form without a page load, leaving out what is empty', async () => {
    const article = mount()
    const load = vi.fn<DocumentListSlotsOptions['load']>(async () => ({ html: html(), count: 1 }))
    fillDocumentListSlots(article, { load })
    await settle()
    const box = article.querySelector<HTMLInputElement>('input[name="q"]')
    if (box === null) throw new Error('no box')
    box.value = 'hook'
    article.querySelector('form')?.requestSubmit()
    await settle()
    expect(window.location.search).toBe('?q=hook')
  })

  it('says so when the list cannot be loaded, and leaves the page alone', async () => {
    const article = mount()
    fillDocumentListSlots(article, {
      load: async () => {
        throw new Error('down')
      },
    })
    await settle()
    expect(article.querySelector('.document-list-fallback')?.textContent).toBe(
      DOCUMENT_LIST_UNAVAILABLE,
    )
  })

  it('does nothing in a body with no slot', () => {
    document.body.innerHTML = '<article><p>x</p></article>'
    const load = vi.fn<DocumentListSlotsOptions['load']>()
    fillDocumentListSlots(document.body, { load })()
    expect(load).not.toHaveBeenCalled()
  })
})
