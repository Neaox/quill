/**
 * Which of a document's aliases a query found it by, so a result can say
 * "Also called …" when its title holds none of the words searched for
 * (`document/aliases.ts`). Without it, a reader who searched for a synonym
 * sees a page whose name does not match and cannot tell why it is there.
 *
 * Words are compared as search compares them, roughly: case is ignored, and
 * two words match when they are equal or one begins the other and both are at
 * least {@link MIN_STEM_LENGTH} letters, which covers plurals and the like
 * without stretching `ota` into `otago`.
 */

const MIN_STEM_LENGTH = 4

function words(text: string): readonly string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
}

function sameWord(left: string, right: string): boolean {
  if (left === right) return true
  if (Math.min(left.length, right.length) < MIN_STEM_LENGTH) return false
  return left.startsWith(right) || right.startsWith(left)
}

function holds(haystack: readonly string[], word: string): boolean {
  return haystack.some((candidate) => sameWord(candidate, word))
}

/**
 * The alias holding the most of the query's words that the title does not
 * hold, the first written on a tie; null when the title explains the match
 * or no alias holds a word.
 */
export function alsoCalled(
  terms: readonly string[],
  title: string,
  aliases: readonly string[],
): string | null {
  const titleWords = words(title)
  const wanted = terms.flatMap(words).filter((word) => !holds(titleWords, word))
  let best: { readonly alias: string; readonly held: number } | null = null
  for (const alias of aliases) {
    const aliasWords = words(alias)
    const held = wanted.filter((word) => holds(aliasWords, word)).length
    if (held > 0 && (best === null || held > best.held)) best = { alias, held }
  }
  return best?.alias ?? null
}
