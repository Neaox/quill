/**
 * ELK, run in a web worker whose script is fetched the first time a graph is
 * laid out. elkjs is used as published, under the Eclipse Public License 2.0.
 * Each answer is kept, so going back to a graph is immediate and draws the
 * same lines.
 */
import type { ELK } from 'elkjs/lib/elk-api.js'
import Elk from 'elkjs/lib/elk-api.js'
import workerUrl from 'elkjs/lib/elk-worker.min.js?url'

import { fromElk, inRows, toElk, type ArrangeInput, type Arrangement } from './arrange.ts'

const KEPT = 24

let elk: ELK | undefined
const done = new Map<string, Arrangement>()
const running = new Map<string, Promise<Arrangement>>()

/** Everything a layout depends on, and nothing else. */
export const keyOf = ({ boxes, edges, down }: ArrangeInput): string =>
  JSON.stringify([
    down,
    boxes
      .map(({ id, width, height, columns, group }) => [
        id,
        width,
        height,
        group,
        columns.map((column) => column.name),
      ])
      .toSorted(),
    edges.map((edge) => [edge.id, edge.from, edge.to]).toSorted(),
  ])

export const known = (key: string): Arrangement | undefined => done.get(key)

/** The layouts worked out so far, the latest first. */
export const recent = (): readonly Arrangement[] => [...done.values()].toReversed()

export function arrange(input: ArrangeInput, key = keyOf(input)): Promise<Arrangement> {
  const ready = done.get(key)
  if (ready !== undefined) return Promise.resolve(ready)
  const started = running.get(key)
  if (started !== undefined) return started
  const next = compute(input).then((arrangement) => {
    running.delete(key)
    done.set(key, arrangement)
    const [oldest] = done.keys()
    if (done.size > KEPT && oldest !== undefined) done.delete(oldest)
    return arrangement
  })
  running.set(key, next)
  return next
}

async function compute(input: ArrangeInput): Promise<Arrangement> {
  try {
    elk ??= new Elk({ workerUrl })
    return fromElk(input, await elk.layout(toElk(input)))
  } catch {
    // A worker that could not be fetched or has died is started afresh next time.
    elk?.terminateWorker()
    elk = undefined
    return inRows(input)
  }
}
