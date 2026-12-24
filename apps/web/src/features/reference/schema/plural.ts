import { counted } from '../../../lib/text/plural.ts'

/** `1 table`, `2 tables`. */
export const plural = (count: number, noun: string, many = `${noun}s`): string =>
  counted(count, { one: noun, other: many })
