import { FormatRegistry } from '@sinclair/typebox'
import { ValueErrorType } from '@sinclair/typebox/errors'
import { Value } from '@sinclair/typebox/value'
import type { TSchema } from '@sinclair/typebox'
import type { ValueError } from '@sinclair/typebox/errors'

import { CoreFrontMatterSchema } from './core-schema.ts'

/*
 * Validation interprets the schema with TypeBox's `Value` rather than compiling
 * it with Ajv. The editor validates in the browser, under a content security
 * policy with no `unsafe-eval`, and Ajv compiles its validators with
 * `new Function` (the same reason block props are read by an interpreter,
 * ADR-060). Every schema validated here is a TypeBox schema, so the interpreter
 * that already ships with TypeBox covers them with no code generation.
 */

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** An RFC 3339 full-date that names a day the month has, as Ajv's `date` format did. */
function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match === null) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = month === 2 && !leap ? 28 : DAYS_IN_MONTH[month - 1]
  return days !== undefined && day >= 1 && day <= days
}

const UUID = /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

// TypeBox's registry is process-wide; these are the formats front matter uses.
FormatRegistry.Set('date', isCalendarDate)
FormatRegistry.Set('uuid', (value) => UUID.test(value))

export interface FrontMatterIssue {
  /** Dotted path to the offending value, such as `review.interval` or `owners[0]`. */
  readonly path: string
  readonly keyword: string
  readonly message: string
}

export interface FrontMatterValidation {
  readonly valid: boolean
  readonly issues: readonly FrontMatterIssue[]
}

export type FrontMatterValidator = (value: unknown) => FrontMatterValidation

/** The JSON Schema keyword each TypeBox error stands for; anything else is a `type` mismatch. */
const KEYWORDS: Partial<Record<ValueErrorType, string>> = {
  [ValueErrorType.ObjectRequiredProperty]: 'required',
  [ValueErrorType.ObjectAdditionalProperties]: 'additionalProperties',
  [ValueErrorType.StringPattern]: 'pattern',
  [ValueErrorType.StringFormat]: 'format',
  [ValueErrorType.StringFormatUnknown]: 'format',
  [ValueErrorType.StringMinLength]: 'minLength',
  [ValueErrorType.StringMaxLength]: 'maxLength',
  [ValueErrorType.NumberMinimum]: 'minimum',
  [ValueErrorType.NumberMaximum]: 'maximum',
  [ValueErrorType.IntegerMinimum]: 'minimum',
  [ValueErrorType.IntegerMaximum]: 'maximum',
  [ValueErrorType.ArrayMinItems]: 'minItems',
  [ValueErrorType.ArrayMaxItems]: 'maxItems',
  [ValueErrorType.Literal]: 'const',
  [ValueErrorType.Union]: 'anyOf',
}

/** Turns a validation error into an issue an editor form can show against a field. */
export function toFrontMatterIssue(error: ValueError): FrontMatterIssue {
  return {
    path: toDottedPath(error.path),
    keyword: KEYWORDS[error.type] ?? 'type',
    message: error.message,
  }
}

function toDottedPath(pointer: string): string {
  let path = ''
  for (const raw of pointer.split('/')) {
    if (raw.length === 0) continue
    const segment = raw.replaceAll('~1', '/').replaceAll('~0', '~')
    if (/^\d+$/.test(segment)) path += `[${segment}]`
    else if (path.length === 0) path = segment
    else path += `.${segment}`
  }
  return path
}

/**
 * Builds a validator for a schema that reports rather than throws. Validation
 * warns and never discards (ADR-005): an invalid field is still a field, and the
 * document still opens.
 */
export function createFrontMatterValidator(schema: TSchema): FrontMatterValidator {
  return (value: unknown): FrontMatterValidation => {
    if (Value.Check(schema, value)) return { valid: true, issues: [] }
    return { valid: false, issues: [...Value.Errors(schema, value)].map(toFrontMatterIssue) }
  }
}

/** The core schema's validator. */
export const validateFrontMatter: FrontMatterValidator =
  createFrontMatterValidator(CoreFrontMatterSchema)
