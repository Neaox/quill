/** The canvas as a picture or as Mermaid, drawn from the same geometry as the screen. */
import { entity } from '../export.ts'
import { KEY_GLYPHS, KEY_NAMES, keysOf } from '../keys.ts'
import type { Database, Table } from '../model.ts'
import { HEADER_HEIGHT, ROW_HEIGHT, type Placed } from './geometry.ts'
import type { Edge } from './graph.ts'
import { cardinality, endOf, markAt } from './lines.ts'
import { roundedPath, type Route } from './route/path.ts'

export interface PictureTable extends Placed {
  readonly table: Table
  readonly title: string
  readonly domain: string
  /** A colour for the table's domain, or none when domains are not coloured. */
  readonly tint: string | undefined
  readonly unlisted: number
}

export interface PictureColours {
  readonly background: string
  readonly surface: string
  readonly raised: string
  readonly border: string
  readonly text: string
  readonly muted: string
  readonly accent: string
  readonly onAccent: string
  /** The ink of a foreign key's mark. */
  readonly foreign: string
}

const escape = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

/** A picture's text cannot wrap or clip itself, so it is cut to what fits. */
const cut = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text

const MARGIN = 48

export function toSvg(
  database: Database,
  tables: readonly PictureTable[],
  edges: readonly Edge[],
  colours: PictureColours,
  /** The lines as they are drawn on the canvas. */
  routes: ReadonlyMap<string, Route>,
): { readonly svg: string; readonly width: number; readonly height: number } {
  const points = [...routes.values()].flat()
  const left = Math.min(0, ...tables.map((t) => t.x), ...points.map((p) => p.x)) - MARGIN
  const top = Math.min(0, ...tables.map((t) => t.y), ...points.map((p) => p.y)) - MARGIN
  const width =
    Math.max(0, ...tables.map((t) => t.x + t.width), ...points.map((p) => p.x)) + MARGIN - left
  const height =
    Math.max(0, ...tables.map((t) => t.y + t.height), ...points.map((p) => p.y)) + MARGIN - top

  const lines = edges.flatMap((edge) => {
    const route = routes.get(edge.id) ?? []
    const [first, second] = route
    const last = route.at(-1)
    const before = route.at(-2)
    if (!first || !second || !last || !before) return []
    const kinds = cardinality(database, edge)
    const marks = [
      markAt(endOf(first, second), kinds.source),
      markAt(endOf(last, before), kinds.target),
    ].map((mark) => {
      const ring =
        mark.ring === undefined
          ? ''
          : `<circle cx="${mark.ring.x}" cy="${mark.ring.y}" r="3.5" fill="${colours.background}"/>`
      return `<path d="${mark.lines}"/>${ring}`
    })
    return [
      `<g fill="none" stroke="${colours.muted}" stroke-width="1.25"><path d="${roundedPath(route)}"/>${marks.join('')}</g>`,
    ]
  })

  const boxes = tables.map((item) => {
    const text = (x: number, y: number, value: string, extra = `fill="${colours.text}"`) =>
      `<text x="${x}" y="${y}" ${extra}>${escape(value)}</text>`
    const chars = Math.floor((item.width - 24) / 7)
    const rows = item.columns.map((column, index) => {
      const y = item.y + HEADER_HEIGHT + 19 + index * ROW_HEIGHT
      // Where the screen puts them: a filled square for one, an open circle for the other.
      const marks = keysOf(item.table, column).map((kind, place) => {
        const x = item.x + 10 + place * 18
        const shape =
          kind === 'pk'
            ? `<rect x="${x}" y="${y - 12}" width="16" height="16" rx="3" fill="${colours.accent}"/>`
            : `<circle cx="${x + 8}" cy="${y - 4}" r="7.25" fill="none" stroke="${colours.foreign}" stroke-width="1.5"/>`
        const ink = kind === 'pk' ? colours.onAccent : colours.foreign
        return `${shape}<g transform="translate(${x + 3} ${y - 9}) scale(0.83)" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><title>${KEY_NAMES[kind]}</title><path d="${KEY_GLYPHS[kind]}"/></g>`
      })
      const type = cut(`${column.type}${column.nullable ? '?' : ''}`, 16)
      return [
        ...marks,
        text(item.x + 48, y, cut(column.name, chars - type.length - 8)),
        text(item.x + item.width - 10, y, type, `fill="${colours.muted}" text-anchor="end"`),
      ].join('')
    })
    if (item.unlisted > 0) {
      const y = item.y + HEADER_HEIGHT + 19 + item.columns.length * ROW_HEIGHT
      rows.push(text(item.x + 48, y, `+ ${item.unlisted} more`, `fill="${colours.muted}"`))
    }
    return [
      `<rect x="${item.x}" y="${item.y}" width="${item.width}" height="${item.height}" rx="8" fill="${colours.raised}" stroke="${colours.border}"/>`,
      item.tint === undefined
        ? ''
        : `<rect x="${item.x + 8}" y="${item.y}" width="${item.width - 16}" height="4" rx="2" fill="${item.tint}"/>`,
      text(
        item.x + 10,
        item.y + 21,
        cut(item.title, chars),
        `fill="${colours.text}" font-weight="700"`,
      ),
      text(
        item.x + 10,
        item.y + 37,
        cut(item.domain, chars),
        `fill="${colours.muted}" font-size="10"`,
      ),
      rows.length === 0
        ? ''
        : `<path d="M${item.x} ${item.y + HEADER_HEIGHT}h${item.width}" stroke="${colours.border}"/>`,
      ...rows,
    ].join('')
  })

  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${left} ${top} ${width} ${height}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="11"><rect x="${left}" y="${top}" width="${width}" height="${height}" fill="${colours.background}"/>${lines.join('')}${boxes.join('')}</svg>`,
  }
}

const word = (type: string): string => type.replaceAll(/[^\w[\]]+/g, '_') || 'unknown'

export function toMermaid(
  database: Database,
  tables: readonly Pick<PictureTable, 'table' | 'columns'>[],
  edges: readonly Edge[],
): string {
  const entities = tables.flatMap(({ table, columns }) => {
    if (columns.length === 0) return [`  ${entity(table.id)}`]
    return [
      `  ${entity(table.id)} {`,
      ...columns.map((column) => {
        const kinds = keysOf(table, column).map((kind) => kind.toUpperCase())
        const mark = kinds.length === 0 ? '' : ` ${kinds.join(', ')}`
        return `    ${word(column.type)} ${column.name.replaceAll(/\W/g, '_')}${mark}`
      }),
      '  }',
    ]
  })
  const relations = edges.map((edge) => {
    const kinds = cardinality(database, edge)
    const left = kinds.target === 'zeroOne' ? '|o' : '||'
    const right = kinds.source === 'zeroOne' ? 'o|' : 'o{'
    return `  ${entity(edge.to)} ${left}--${right} ${entity(edge.from)} : "${edge.columns.join(', ')}"`
  })
  return ['erDiagram', ...entities, ...relations].join('\n')
}

export function download(name: string, blob: Blob): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  // After the browser has started reading it.
  setTimeout(() => URL.revokeObjectURL(link.href), 0)
}

/** Twice the size, so text stays sharp when the picture is scaled into a document. */
export async function toPng(svg: string, width: number, height: number): Promise<Blob> {
  const image = new Image()
  // A data URL, the one image source besides our own that the server's policy allows.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()
  // Browsers refuse a canvas much past this.
  const scale = Math.min(2, 8192 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('no drawing surface')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob === null ? reject(new Error('no image')) : resolve(blob)))
  })
}
