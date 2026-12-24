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
export const TIME_LIMIT = 20_000

interface Started {
  readonly elk: ELK
  readonly failed: Promise<never>
}

let current: Started | undefined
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
  const next = compute(input).then(({ arrangement, fallback }) => {
    running.delete(key)
    // Rows stand in for a layout that failed, which is asked for again next time.
    if (fallback) return arrangement
    done.set(key, arrangement)
    const [oldest] = done.keys()
    if (done.size > KEPT && oldest !== undefined) done.delete(oldest)
    return arrangement
  })
  running.set(key, next)
  return next
}

/**
 * A worker and a promise that rejects if it dies. `elk-api` hears only the
 * worker's messages: a script that cannot be fetched would leave every layout
 * waiting for good.
 */
function start(): Started {
  const dead = Promise.withResolvers<never>()
  dead.promise.catch(() => {})
  const elk = new Elk({
    workerFactory: () => {
      const worker = new Worker(workerUrl)
      worker.addEventListener('error', () => dead.reject(new Error('The layout worker failed.')))
      return worker
    },
  })
  return { elk, failed: dead.promise }
}

async function compute(
  input: ArrangeInput,
): Promise<{ readonly arrangement: Arrangement; readonly fallback: boolean }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    current ??= start()
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The layout took too long.')), TIME_LIMIT)
    })
    const result = await Promise.race([current.elk.layout(toElk(input)), current.failed, late])
    return { arrangement: fromElk(input, result), fallback: false }
  } catch {
    // A worker that could not be fetched or has died is started afresh next time.
    current?.elk.terminateWorker()
    current = undefined
    return { arrangement: inRows(input), fallback: true }
  } finally {
    clearTimeout(timer)
  }
}
