import { useEffect, useMemo, useState } from 'react'

import type { ArrangeInput, Arrangement } from './arrange.ts'
import { arrange, keyOf, known } from './engine.ts'

/** The layout of a graph, or nothing while it is being worked out. */
export function useArrangement(input: ArrangeInput): Arrangement | undefined {
  const key = useMemo(() => keyOf(input), [input])
  // Held here too, as a fallback layout is not kept by the engine.
  const [arrived, setArrived] = useState<{ key: string; arrangement: Arrangement }>()
  const ready = known(key) ?? (arrived?.key === key ? arrived.arrangement : undefined)
  // Synchronises with the layout worker.
  useEffect(() => {
    if (ready !== undefined || input.boxes.length === 0) return
    let wanted = true
    void arrange(input, key).then((arrangement) => {
      if (wanted) setArrived({ key, arrangement })
    })
    return () => {
      wanted = false
    }
  }, [input, key, ready])
  return ready
}
