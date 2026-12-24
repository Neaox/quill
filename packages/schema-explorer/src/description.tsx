/** A catalog comment, with what it writes in backquotes set as code. */
export function Description({ text }: { readonly text: string }) {
  // Split on a captured pattern, the odd parts are what was inside the quotes.
  return text.split(/`([^`\n]+)`/).map((part, index) =>
    index % 2 === 0 ? (
      part
    ) : (
      // The parts of one string: their order is their identity.
      // oxlint-disable-next-line react/no-array-index-key
      <code key={index} className="font-mono text-[0.9em] text-foreground">
        {part}
      </code>
    ),
  )
}
