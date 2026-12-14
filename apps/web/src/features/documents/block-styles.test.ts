import { describe, expect, it } from 'vitest'

import { blockStylesToLoad } from './block-styles.ts'

function blocks(html: string): readonly Node[] {
  const template = document.createElement('template')
  template.innerHTML = html
  return [...template.content.childNodes]
}

describe('the stylesheets a body waits for before it is drawn', () => {
  it('waits for nothing when the body holds none of the blocks', () => {
    expect(blockStylesToLoad(blocks('<h1>Title</h1><p>Words <a href="/x">link</a></p>'))).toEqual(
      [],
    )
  })

  it('waits for one stylesheet per kind of block, however many of it (the sheets are fetched once, so a later body has none to wait for)', async () => {
    const waits = blockStylesToLoad(
      blocks(
        '<div class="table-block"><table></table></div><ol class="qb-timeline"></ol><table></table>',
      ),
    )
    expect(waits).toHaveLength(2)
    await Promise.all(waits)
  })

  it('finds a block that is the top of the body as well as one inside it', async () => {
    const waits = blockStylesToLoad(blocks('<a class="link-chip" href="/y">Y</a>'))
    expect(waits).toHaveLength(1)
    await Promise.all(waits)
  })
})
