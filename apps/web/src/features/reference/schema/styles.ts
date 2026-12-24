import { tv } from '@quill/ui'

/** The explorer's small pressable: a link or button that shows which choice is current. */
export const chipStyle = tv({
  base: 'inline-flex h-7 cursor-pointer items-center rounded-md border border-border bg-surface-raised px-2.5 text-2xs font-medium text-foreground hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring current:border-accent current:bg-accent-subtle aria-pressed:border-accent aria-pressed:bg-accent-subtle pointer-coarse:min-h-11',
  variants: {
    /** `bar` in a scrolling row; `row` a full-width choice with room for two lines. */
    shape: {
      bar: 'shrink-0',
      row: 'h-auto min-h-7 w-full justify-start gap-2 py-1.5 text-start',
    },
  },
})
