/**
 * The marks of a primary and a foreign key, told apart by shape and glyph as
 * well as colour: a solid square holding a key, an outlined circle holding an
 * arrow out. A column that is both wears both.
 */
import { cx } from '@quill/ui'

import { KEY_GLYPHS, KEY_NAMES, type KeyKind } from './keys.ts'

const SHAPES: Readonly<Record<KeyKind, string>> = {
  pk: 'rounded-xs bg-accent text-accent-foreground',
  fk: 'rounded-full border-[1.5px] border-warning-ink text-warning-ink',
}

export function KeyMark({ kind }: { readonly kind: KeyKind }) {
  return (
    <span
      data-key={kind}
      title={KEY_NAMES[kind]}
      className={cx('inline-flex size-4 shrink-0 items-center justify-center', SHAPES[kind])}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-2.5"
      >
        <path d={KEY_GLYPHS[kind]} />
      </svg>
      <span className="sr-only">{KEY_NAMES[kind]}</span>
    </span>
  )
}
