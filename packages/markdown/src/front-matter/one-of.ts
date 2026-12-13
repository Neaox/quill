import { Type } from '@sinclair/typebox'
import type { TLiteral, TUnion } from '@sinclair/typebox'

/**
 * A string that is one of a fixed set, as a TypeBox union of literals rather
 * than `Type.Unsafe` over an `enum`: the validator interprets the schema with
 * TypeBox's `Value` (see `validate.ts`), which knows only TypeBox's own kinds.
 */
export function oneOf<const Value extends string>(
  values: readonly Value[],
): TUnion<TLiteral<Value>[]> {
  return Type.Union(values.map((value) => Type.Literal(value)))
}
