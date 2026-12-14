import { useId, useRef } from 'react'
import { flushSync } from 'react-dom'

import { Button, Input, tv } from '@quill/ui'

import { SettingsEmpty } from './settings-notes.tsx'

import {
  MAX_PROPERTY_FACETS,
  MAX_SEARCH_PROPERTIES,
  MAX_SEARCH_PROPERTY_LABEL_LENGTH,
  searchPropertyProblems,
  uncountedFacets,
  type SearchPropertyDeclaration,
} from './search-properties-model.ts'

const editorStyles = tv({
  slots: {
    root: '@container flex flex-col gap-3',
    intro: 'max-w-(--layout-content) text-xs leading-normal text-muted',
    list: 'm-0 flex list-none flex-col gap-2 p-0',
    item: 'rounded-lg border border-border bg-surface-raised p-3',
    // One column on a narrow screen; name, label, the checkbox and Remove
    // in a row once there is room for two fields at a readable width.
    fields: [
      'm-0 grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-0 p-0',
      '@xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]',
    ],
    legend: 'sr-only',
    // The name is a front-matter key, so it reads as code.
    name: '[&_input]:font-mono',
    // Down by the height of a field's label, so the row's controls line up.
    facet: 'flex min-h-8 items-center gap-2 text-sm text-foreground @xl:mt-5 @xl:h-8',
    checkbox: 'size-4 accent-accent',
    remove: 'justify-self-start @xl:mt-5',
    note: 'text-xs leading-normal text-muted',
    adder: 'flex flex-wrap items-center gap-3',
  },
})

export interface SearchPropertiesEditorProps {
  readonly properties: readonly SearchPropertyDeclaration[]
  readonly onPropertiesChange: (properties: readonly SearchPropertyDeclaration[]) => void
  /**
   * The organisation's declarations, when this list is a workspace's: a name
   * the organisation declares keeps the organisation's label and counting,
   * and its counted properties are counted first.
   */
  readonly organisation?: readonly SearchPropertyDeclaration[]
}

const NONE: readonly SearchPropertyDeclaration[] = []
const BLANK: SearchPropertyDeclaration = { name: '', label: '', facet: false }

/**
 * One list of declared search properties (ADR-010, amendment of 2026-12-14),
 * as the organisation and each workspace write it: the front-matter key, what
 * people see it called, and whether results are counted by it.
 *
 * Each problem is named beside its field as it is typed, by the checks the
 * server applies (`search-properties-model.ts`), so a list that shows none is
 * a list the server saves.
 */
export function SearchPropertiesEditor({
  properties,
  onPropertiesChange,
  organisation = NONE,
}: SearchPropertiesEditorProps) {
  const styles = editorStyles()
  const fullId = useId()
  const listRef = useRef<HTMLUListElement>(null)
  // `Button` takes no ref, so Add is found by its id.
  const addId = useId()
  const problems = searchPropertyProblems(properties)
  const uncounted = uncountedFacets(organisation, properties)
  const organisationNames = new Set(organisation.map((property) => property.name))
  const full = properties.length >= MAX_SEARCH_PROPERTIES

  function update(index: number, change: Partial<SearchPropertyDeclaration>) {
    onPropertiesChange(
      properties.map((property, at) => (at === index ? { ...property, ...change } : property)),
    )
  }

  // Focus follows the row: into the name of the one just added, and to Add
  // once a row has gone, so it is never left on a control that no longer
  // exists. The change is flushed first so the element to focus is there.
  function add() {
    flushSync(() => {
      onPropertiesChange([...properties, BLANK])
    })
    listRef.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus()
  }

  function remove(index: number) {
    flushSync(() => {
      onPropertiesChange(properties.filter((_, at) => at !== index))
    })
    document.getElementById(addId)?.focus()
  }

  return (
    <div className={styles.root()}>
      <p className={styles.intro()}>
        Searching <code>state:proposed</code> finds documents whose front matter has{' '}
        <code>state: proposed</code>. Counted properties are listed beside the results with how many
        documents hold each value.
      </p>

      {properties.length === 0 ? (
        <SettingsEmpty title="None declared yet.">
          Add a property to let people search by a front-matter key.
        </SettingsEmpty>
      ) : (
        <ul ref={listRef} className={styles.list()} aria-label="Declared properties">
          {properties.map((property, index) => {
            const problem = problems[index]
            const shadowed = organisationNames.has(property.name)
            return (
              // A row's name is what is being edited, so its place is its identity.
              // oxlint-disable-next-line react/no-array-index-key
              <li key={index} className={styles.item()}>
                <fieldset className={styles.fields()}>
                  <legend className={styles.legend()}>Property {index + 1}</legend>
                  <Input
                    label="Name"
                    className={styles.name()}
                    value={property.name}
                    spellCheck={false}
                    autoCapitalize="off"
                    autoComplete="off"
                    {...(shadowed
                      ? {
                          description: `The organisation declares “${property.name}”, so its label and counting apply.`,
                        }
                      : {})}
                    {...(problem?.name === undefined ? {} : { error: problem.name })}
                    onChange={(event) => {
                      update(index, { name: event.target.value.trim().toLowerCase() })
                    }}
                  />
                  <Input
                    label="Label"
                    value={property.label}
                    maxLength={MAX_SEARCH_PROPERTY_LABEL_LENGTH}
                    {...(problem?.label === undefined ? {} : { error: problem.label })}
                    onChange={(event) => {
                      update(index, { label: event.target.value })
                    }}
                  />
                  <label className={styles.facet()}>
                    <input
                      type="checkbox"
                      className={styles.checkbox()}
                      checked={property.facet}
                      onChange={(event) => {
                        update(index, { facet: event.target.checked })
                      }}
                    />
                    Count in search results
                  </label>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={styles.remove()}
                    aria-label={`Remove the property ${property.name === '' ? 'with no name' : property.name}`}
                    onClick={() => {
                      remove(index)
                    }}
                  >
                    Remove
                  </Button>
                </fieldset>
              </li>
            )
          })}
        </ul>
      )}

      {uncounted.length === 0 ? undefined : (
        <p className={styles.note()}>
          A search counts at most {MAX_PROPERTY_FACETS} properties, the organisation’s first, so
          these are not counted:{' '}
          {uncounted.map((name, index) => (
            <span key={name}>
              {index === 0 ? '' : ', '}
              <code>{name}</code>
            </span>
          ))}
          .
        </p>
      )}

      <div className={styles.adder()}>
        <Button
          id={addId}
          size="sm"
          variant="secondary"
          disabled={full}
          aria-describedby={full ? fullId : undefined}
          onClick={add}
        >
          Add property
        </Button>
        {full ? (
          <p id={fullId} className={styles.note()}>
            A list holds at most {MAX_SEARCH_PROPERTIES} properties. Remove one to add another.
          </p>
        ) : undefined}
      </div>
    </div>
  )
}

const declaredStyles = tv({
  slots: {
    table: 'w-full max-w-(--layout-content) border-collapse text-sm',
    caption: 'mb-2 text-start text-sm font-medium text-foreground',
    head: 'border-b border-border px-2 py-1.5 text-start text-xs font-medium text-muted',
    name: 'border-b border-border px-2 py-1.5 text-start font-mono font-normal text-foreground',
    cell: 'border-b border-border px-2 py-1.5 text-foreground',
  },
})

/**
 * The organisation's declarations as a workspace's settings show them: read
 * only, because they are the organisation's, and shown because they apply in
 * this workspace and win over a declaration of the same name here.
 */
export function OrganisationSearchProperties({
  properties,
}: {
  readonly properties: readonly SearchPropertyDeclaration[]
}) {
  const styles = declaredStyles()
  return (
    <table className={styles.table()}>
      <caption className={styles.caption()}>Declared by the organisation</caption>
      <thead>
        <tr>
          <th scope="col" className={styles.head()}>
            Name
          </th>
          <th scope="col" className={styles.head()}>
            Label
          </th>
          <th scope="col" className={styles.head()}>
            In search results
          </th>
        </tr>
      </thead>
      <tbody>
        {properties.map((property) => (
          <tr key={property.name}>
            <th scope="row" className={styles.name()}>
              {property.name}
            </th>
            <td className={styles.cell()}>{property.label}</td>
            <td className={styles.cell()}>{property.facet ? 'Counted' : 'Not counted'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
