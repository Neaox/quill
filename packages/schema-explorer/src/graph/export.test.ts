import { describe, expect, it } from 'vitest'

import { database } from '../testing/fixtures.ts'
import { toMermaid, toSvg, type PictureTable } from './export.ts'
import { allEdges } from './graph.ts'
import { cardinality, markAt } from './lines.ts'
import { roundedPath } from './route/path.ts'

const main = database()

const picture = (ids: readonly string[]): PictureTable[] =>
  ids.map((id, index) => {
    const table = main.byId.get(id)
    if (table === undefined) throw new Error(id)
    return {
      table,
      title: table.name,
      domain: 'a <domain>',
      tint: index === 0 ? 'oklch(0.6 0.1 20)' : undefined,
      x: index * 400,
      y: 0,
      width: 248,
      height: 120,
      columns: index === 0 ? table.columns : [],
      unlisted: index === 0 ? 2 : 0,
    }
  })

const between = allEdges(main).filter(
  (edge) => edge.from === 'public.booking' && edge.to === 'public.guest',
)

describe('the canvas as a picture', () => {
  it('draws the tables, their columns and the lines, with text escaped', () => {
    const route = [
      { x: 248, y: 80 },
      { x: 320, y: 80 },
      { x: 320, y: 900 },
      { x: 400, y: 900 },
    ]
    const { svg, width, height } = toSvg(
      main,
      picture(['public.booking', 'public.guest']),
      between,
      {
        background: 'white',
        surface: 'white',
        raised: 'white',
        border: 'black',
        text: 'black',
        muted: 'gray',
        accent: 'blue',
        onAccent: 'white',
        foreign: 'brown',
      },
      new Map(between.map((edge) => [edge.id, route])),
    )
    // The picture holds the lines as routed, however far they stray from the tables.
    expect(svg).toContain(roundedPath(route))
    expect(height).toBeGreaterThan(900)
    expect(width).toBeGreaterThan(600)
    expect(svg).toContain('>guest_id</text>')
    expect(svg).toContain('a &lt;domain&gt;')
    expect(svg).toContain('+ 2 more')
    expect(svg).toContain('<circle')
  })

  it('writes Mermaid with the columns listed and the cardinality of each key', () => {
    const text = toMermaid(main, picture(['public.booking', 'public.guest']), between)
    expect(text).toContain('public_booking {')
    expect(text).toContain('uuid guest_id FK')
    expect(text).toContain('public_guest ||--o{ public_booking : "guest_id"')
    expect(text).toContain('\n  public_guest\n')
  })
})

describe('cardinality', () => {
  it('says one for a distinct key and none allowed for a nullable one', () => {
    const made = database({
      tables: [
        { schema: 'public', name: 'a', columns: [{ name: 'id', type: 'int' }], primaryKey: ['id'] },
        {
          schema: 'public',
          name: 'b',
          columns: [{ name: 'a_id', type: 'int', nullable: true, unique: true }],
          foreignKeys: [{ columns: ['a_id'], references: { table: 'a', columns: ['id'] } }],
        },
      ],
    })
    const [edge] = allEdges(made)
    expect(edge && cardinality(made, edge)).toEqual({ source: 'zeroOne', target: 'zeroOne' })
    const end = { x: 0, y: 0, out: 1 } as const
    expect(markAt(end, 'exactlyOne').ring).toBeUndefined()
    expect(markAt(end, 'zeroMany').ring).toBeDefined()
    expect(markAt({ ...end, vertical: true }, 'zeroOne').ring).toEqual({
      x: end.x,
      y: end.y + end.out * 14,
    })
  })
})
