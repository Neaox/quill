/**
 * Writes text to the clipboard and says whether it did. The clipboard is absent
 * outside a secure context, where this fails like any other refusal.
 */
export const writeClipboard = (text: () => string): Promise<boolean> =>
  Promise.resolve()
    .then(() => navigator.clipboard.writeText(text()))
    .then(
      () => true,
      () => false,
    )
