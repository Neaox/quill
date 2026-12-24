/**
 * Which column of the drawing each table is in: the referenced to the right of
 * what references them, and a column too long to read cut into several.
 */
interface Box {
  readonly id: string
  /** Its length along a column. */
  readonly size: number
}

interface Link {
  readonly from: string
  readonly to: string
}

export function layersOf(
  boxes: readonly Box[],
  links: readonly Link[],
  { longest, gap }: { readonly longest: number; readonly gap: number },
): ReadonlyMap<string, number> {
  const next = Map.groupBy(
    links.filter((link) => link.from !== link.to),
    (link) => link.from,
  )
  // Steps to the furthest table referenced; a cycle is cut where it is met again.
  const height = new Map<string, number>()
  const open = new Set<string>()
  const measure = (id: string): number => {
    const known = height.get(id)
    if (known !== undefined) return known
    if (open.has(id)) return -1
    open.add(id)
    const most = (next.get(id) ?? []).reduce((max, link) => Math.max(max, measure(link.to) + 1), 0)
    open.delete(id)
    height.set(id, most)
    return most
  }
  for (const box of boxes) measure(box.id)

  const layers = new Map<string, number>()
  let layer = 0
  const ranks = [...Map.groupBy(boxes, (box) => height.get(box.id) ?? 0)].toSorted(
    ([left], [right]) => right - left,
  )
  for (const [, members] of ranks) {
    const total = members.reduce((sum, box) => sum + box.size + gap, 0)
    const columns = Math.max(1, Math.ceil(total / longest))
    let filled = 0
    for (const box of members) {
      layers.set(
        box.id,
        layer + Math.min(columns - 1, Math.floor((filled + box.size / 2) / (total / columns))),
      )
      filled += box.size + gap
    }
    layer += columns
  }
  return layers
}
