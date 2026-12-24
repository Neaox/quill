/** `1 table`, `2 tables`. */
export const plural = (count: number, noun: string, many = `${noun}s`): string =>
  `${new Intl.NumberFormat('en').format(count)} ${count === 1 ? noun : many}`
