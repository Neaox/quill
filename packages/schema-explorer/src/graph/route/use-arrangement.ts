import { useEffect, useMemo, useState } from 'react'

import type { ArrangeInput, Arrangement } from './arrange.ts'
import { arrange, keyOf, known } from './engine.ts'

/** The layout of a graph, or nothing while it is being worked out. */
export function useArrangement(input: ArrangeInput): Arrangement | undefined {
  const key = useMemo(() => keyOf(input), [input])
  const [, setArrived] = useState('')
  const ready = known(key)
  // Synchronises with the layout worker.
  useEffect(() => {
    if (ready !== undefined || input.boxes.length === 0) return
    let wanted = true
    void arrange(input, key).then(() => {
      if (wanted) setArrived(key)
    })
    return () => {
      wanted = false
    }
  }, [input, key, ready])
  return ready
}
