import {
  useLoadedOrganisationSettings,
  useSaveOrganisationSettings,
  type OrganisationSettings,
} from '../../lib/api/index.ts'
import { COMPACT_EDITOR_QUERY, useMediaQuery } from '../layout/use-media-query.ts'
import { SearchPropertiesEditor } from './search-properties-editor.tsx'
import {
  cleanedSearchProperties,
  hasSearchPropertyProblems,
  searchPropertyProblems,
  withSearchProperties,
  type SearchPropertyDeclaration,
} from './search-properties-model.ts'
import { SettingsSection } from './settings-frame.tsx'
import { SettingsFormFeedback } from './settings-form-feedback.tsx'
import { SettingsSave } from './settings-save.tsx'
import { UnsavedChangesGuard } from './unsaved-changes-guard.tsx'
import { useSettingsDraft } from './use-settings-draft.ts'

/** A list of declarations as a conflict's summary names them. */
export function describeSearchProperties(
  properties: readonly SearchPropertyDeclaration[] | undefined,
): string {
  const declared = properties ?? []
  return declared.length === 0
    ? 'none'
    : declared.map(({ name, label }) => `${label} (${name})`).join(', ')
}

/**
 * The organisation's declared search properties (ADR-010, amendment of
 * 2026-12-14): the front-matter keys every workspace's search box reads as
 * filters by their own name, and which of them are counted beside the
 * results. A workspace can add its own on its settings page; it cannot
 * relabel or re-count one declared here.
 *
 * One draft of the whole organisation document and one compare-and-swap, as
 * on every organisation screen, so a concurrent save elsewhere is caught here.
 */
export function SearchSettingsPage() {
  const compact = useMediaQuery(COMPACT_EDITOR_QUERY)
  const loaded = useLoadedOrganisationSettings()
  const save = useSaveOrganisationSettings()
  const draft = useSettingsDraft<OrganisationSettings>(loaded.data.settings, loaded.data.revision)

  const settings = draft.value
  const properties = settings.searchProperties ?? []
  const valid = !hasSearchPropertyProblems(searchPropertyProblems(properties))

  function submit() {
    save.mutate(
      {
        settings: withSearchProperties(settings, cleanedSearchProperties(properties)),
        expectedRevision: draft.revision,
        changeNote: 'Search properties',
      },
      { onSuccess: (saved) => draft.reset(saved.settings, saved.revision) },
    )
  }

  return (
    <>
      <UnsavedChangesGuard dirty={draft.dirty} what="search settings" />
      <SettingsSave
        label="Search settings actions"
        compact={compact}
        dirty={draft.dirty}
        valid={valid}
        pending={save.isPending}
        onSave={submit}
        onDiscard={() => {
          draft.reset(loaded.data.settings, loaded.data.revision)
          save.reset()
        }}
      />

      <SettingsSection
        title="Search"
        description="Front-matter keys people can filter search by in every workspace. Workspaces can add their own; these apply everywhere."
        wide
      >
        <SettingsFormFeedback
          error={save.error}
          noun="search settings"
          conflictSummary={
            <ul>
              <li>Declared: {describeSearchProperties(loaded.data.settings.searchProperties)}</li>
            </ul>
          }
          onReload={() => {
            draft.reset(loaded.data.settings, loaded.data.revision)
            save.reset()
          }}
          onReplace={() => {
            draft.adoptRevision(loaded.data.revision)
            save.reset()
          }}
        />

        <SearchPropertiesEditor
          properties={properties}
          onPropertiesChange={(next) => {
            draft.change(withSearchProperties(settings, next))
          }}
        />
      </SettingsSection>
    </>
  )
}
