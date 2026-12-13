/**
 * The other names a document is known by (`aliases` in its front matter):
 * the words a reader may search for when the document's title uses another.
 * They are indexed with the title's weight, so a search for a synonym finds
 * the page as readily as a search for its name, and the result says which
 * name it was found by (`service/also-called.ts`). The page itself keeps
 * using its own word.
 *
 * The bounds are rules of the index, like the properties' (`properties.ts`):
 * changing one changes what an existing row holds.
 */

export const MAX_ALIASES = 20
/** A name longer than this is dropped, not cut: a name that is not whole is not a name. */
export const MAX_ALIAS_LENGTH = 200

/**
 * The aliases of a document from its whole front matter: a string or a list
 * of strings, each trimmed; empty, overlong and non-string entries dropped;
 * names that differ only in case kept once, as first written; at most
 * {@link MAX_ALIASES}, in written order.
 */
export function extractAliases(frontMatter: Readonly<Record<string, unknown>>): readonly string[] {
  const raw = frontMatter['aliases']
  const entries: readonly unknown[] = Array.isArray(raw) ? raw : [raw]
  const seen = new Set<string>()
  const aliases: string[] = []
  for (const entry of entries) {
    if (typeof entry !== 'string') continue
    const name = entry.trim()
    const folded = name.toLowerCase()
    if (name === '' || name.length > MAX_ALIAS_LENGTH || seen.has(folded)) continue
    seen.add(folded)
    aliases.push(name)
    if (aliases.length === MAX_ALIASES) break
  }
  return aliases
}
