import { getRouteApi } from '@tanstack/react-router'
import { useId } from 'react'

import { Callout, tv } from '@quill/ui'

import {
  useLoadedWorkspace,
  useLoadedWorkspaceSettings,
  useOrganisationSettings,
  useSaveWorkspaceSettings,
  type LayoutSettings,
  type WorkspaceSettingsDocument,
} from '../../lib/api/index.ts'
import { COMPACT_EDITOR_QUERY, useMediaQuery } from '../layout/use-media-query.ts'
import { ShellActions } from '../workspaces/shell-slots.tsx'
import { choiceCardStyles, describeLayout, LayoutChoices } from './layout-choices.tsx'
import {
  OrganisationSearchProperties,
  SearchPropertiesEditor,
} from './search-properties-editor.tsx'
import {
  cleanedSearchProperties,
  hasSearchPropertyProblems,
  sameSearchProperties,
  searchPropertyProblems,
  withSearchProperties,
  type SearchPropertyDeclaration,
} from './search-properties-model.ts'
import { describeSearchProperties } from './search-settings-page.tsx'
import { SettingsSection } from './settings-frame.tsx'
import { SettingsFormFeedback } from './settings-form-feedback.tsx'
import { SettingsEmpty } from './settings-notes.tsx'
import { SettingsSave } from './settings-save.tsx'
import { UnsavedChangesGuard } from './unsaved-changes-guard.tsx'
import { useSettingsDraft } from './use-settings-draft.ts'

const routeApi = getRouteApi('/_authenticated/w/$workspaceSlug/settings')

const NO_PROPERTIES: readonly SearchPropertyDeclaration[] = []

const pageStyles = tv({
  slots: {
    // The workspace shell gives its pages no gutter of their own; this is the
    // settings frame's, at the same widths, so the two settings areas align.
    root: 'mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10 lg:px-8 lg:py-12',
    note: 'text-xs text-muted',
  },
})

/** Two layouts are the same arrangement when every axis agrees; absence is inheriting. */
function sameLayout(left: LayoutSettings | undefined, right: LayoutSettings | undefined): boolean {
  if (left === undefined || right === undefined) return left === right
  const axes = new Map(Object.entries(right))
  return Object.entries(left).every(([axis, value]) => axes.get(axis) === value)
}

/** What a revision says it was for: the parts of the document that differ from what was read. */
function changeNoteFor(layoutChanged: boolean, propertiesChanged: boolean): string {
  if (layoutChanged && propertiesChanged) return 'Workspace layout and search properties'
  if (propertiesChanged) return 'Workspace search properties'
  return 'Workspace layout'
}

/**
 * A workspace's own settings: its layout (ADR-028's amendment) and the search
 * properties it declares (ADR-010, amendment of 2026-12-14).
 *
 * Identity — the theme, the type pairing, the seeds — is the organisation's
 * and a workspace may not change it, so it is not offered here and not
 * explained away either: what this screen says is what this workspace
 * decides. Layout is the one thing it owns, and it owns it *unless* the
 * organisation locked it.
 *
 * The lock is shown, not hidden. A locked workspace sees the arrangement it
 * has, the organisation named as the thing that decided it, and the radio
 * groups disabled — which is more use than an empty panel, and is the rule in
 * `docs/design/feedback.md`: a control that cannot act is disabled with its
 * reason beside it, never silently inert. The same is true when the lock is
 * turned on *while* this page is open: the server answers `409
 * workspace_layout_locked` and that becomes a state on the page.
 *
 * "Inherit" is the **absence** of `layout` in the document, not a copy of the
 * organisation's values, so a workspace that inherits keeps inheriting when
 * the organisation's default changes.
 *
 * The lock is the layout's alone. Search properties are saved while it is on,
 * and then the document is saved without `layout`, which the server refuses
 * under a lock and which would not apply while the lock holds anyway.
 */
export function WorkspaceSettingsPage() {
  const compact = useMediaQuery(COMPACT_EDITOR_QUERY)
  const styles = pageStyles()
  const choices = choiceCardStyles()
  const sourceId = useId()
  const { workspaceSlug } = routeApi.useParams()
  const workspace = useLoadedWorkspace(workspaceSlug).data
  const loaded = useLoadedWorkspaceSettings(workspaceSlug)
  const save = useSaveWorkspaceSettings(workspaceSlug)
  const draft = useSettingsDraft<WorkspaceSettingsDocument>(
    loaded.data.settings,
    loaded.data.revision,
  )

  const settings = draft.value
  const server = loaded.data.settings
  const effective = loaded.data.effective
  const locked = effective.layoutLocked
  const overriding = settings.layout !== undefined
  const properties = settings.searchProperties ?? NO_PROPERTIES
  const valid = !hasSearchPropertyProblems(searchPropertyProblems(properties))
  // The organisation's declarations, read from its settings rather than from
  // `GET /api/search/properties`: that answers the declarations in effect,
  // the organisation's and this workspace's *saved* ones merged, which would
  // show the list being edited back to the person editing it. The
  // organisation's document says exactly whose each one is, and this page is
  // only offered to instance administrators, who may read it. The route
  // prefetches it; it is not awaited, so a failure to read it costs this
  // section a sentence, not the page.
  const organisation = useOrganisationSettings()
  const organisationProperties = organisation.data?.settings.searchProperties ?? NO_PROPERTIES

  function setOverride(layout: LayoutSettings | undefined) {
    if (layout === undefined) {
      const next = { ...settings }
      delete next.layout
      draft.change(next)
      return
    }
    draft.change({ ...settings, layout })
  }

  function submit() {
    const cleaned = withSearchProperties(settings, cleanedSearchProperties(properties))
    const { layout: _refusedUnderLock, ...unlocked } = cleaned
    save.mutate(
      {
        settings: locked ? unlocked : cleaned,
        expectedRevision: draft.revision,
        changeNote: changeNoteFor(
          !locked && !sameLayout(settings.layout, server.layout),
          !sameSearchProperties(settings.searchProperties, server.searchProperties),
        ),
      },
      { onSuccess: (saved) => draft.reset(saved.settings, saved.revision) },
    )
  }

  return (
    <div className={styles.root()}>
      <UnsavedChangesGuard dirty={draft.dirty} what="workspace settings" />
      <SettingsSave
        label="Workspace settings actions"
        compact={compact}
        dirty={draft.dirty}
        valid={valid}
        pending={save.isPending}
        onSave={submit}
        onDiscard={() => {
          draft.reset(server, loaded.data.revision)
          save.reset()
        }}
        slot={ShellActions}
      />

      <SettingsSection
        title={`${workspace.name} settings`}
        description="Layout and search for this workspace. The theme comes from the organisation."
      />

      <SettingsFormFeedback
        error={save.error}
        noun="workspace settings"
        conflictSummary={
          <ul>
            <li>
              {server.layout === undefined
                ? 'Inheriting the organisation’s default'
                : describeLayout(server.layout)}
            </li>
            <li>Search properties: {describeSearchProperties(server.searchProperties)}</li>
          </ul>
        }
        onReload={() => {
          draft.reset(server, loaded.data.revision)
          save.reset()
        }}
        onReplace={() => {
          draft.adoptRevision(loaded.data.revision)
          save.reset()
        }}
      />

      <SettingsSection level={2} title="Layout">
        {locked ? (
          <Callout tone="info" title="The organisation decides the layout">
            Every workspace here uses the same arrangement: {describeLayout(effective.layout)}. An
            instance administrator can unlock it in the organisation’s layout settings.
            {server.layout === undefined
              ? undefined
              : ' The arrangement this workspace chose before is not used while the lock is on, and saving this page drops it.'}
          </Callout>
        ) : undefined}

        <fieldset className={choices.root()} disabled={locked}>
          <legend className={choices.legend()}>Where the layout comes from</legend>
          <div className={choices.list()}>
            <LayoutSource
              id={`${sourceId}-follow`}
              label="Follow the organisation’s default"
              description="Changes when the organisation changes its default."
              checked={!overriding}
              onChoose={() => {
                setOverride(undefined)
              }}
            />
            <LayoutSource
              id={`${sourceId}-own`}
              label="Choose for this workspace"
              description="Keeps its own arrangement, whatever the default."
              checked={overriding}
              onChoose={() => {
                setOverride(effective.layout)
              }}
            />
          </div>
          {overriding ? undefined : (
            <p className={styles.note()}>Today that is {describeLayout(effective.layout)}.</p>
          )}
        </fieldset>

        {overriding && settings.layout !== undefined ? (
          <LayoutChoices
            groupPrefix="workspace-layout"
            layout={settings.layout}
            disabled={locked}
            onLayoutChange={setOverride}
          />
        ) : undefined}
      </SettingsSection>

      <SettingsSection
        level={2}
        title="Search properties"
        description="Front-matter keys people can filter search by in this workspace, as well as the organisation’s."
      >
        {organisation.isError ? (
          <p className={styles.note()}>
            The organisation’s declarations could not be read, so they are not listed here. They
            still apply.
          </p>
        ) : organisation.data === undefined ? undefined : organisationProperties.length === 0 ? (
          <SettingsEmpty title="The organisation declares none." />
        ) : (
          <OrganisationSearchProperties properties={organisationProperties} />
        )}
        <SearchPropertiesEditor
          properties={properties}
          organisation={organisationProperties}
          onPropertiesChange={(next) => {
            draft.change(withSearchProperties(settings, next))
          }}
        />
      </SettingsSection>
    </div>
  )
}

interface LayoutSourceProps {
  readonly id: string
  readonly label: string
  readonly description: string
  readonly checked: boolean
  readonly onChoose: () => void
}

/** One answer to "where the layout comes from", drawn as the layout choices' cards are. */
function LayoutSource({ id, label, description, checked, onChoose }: LayoutSourceProps) {
  const styles = choiceCardStyles()
  const descriptionId = `${id}-description`
  return (
    <div className={styles.option()}>
      <input
        type="radio"
        id={id}
        name="workspace-layout-source"
        className={styles.input()}
        checked={checked}
        // Named by its title alone; the sentence under it is its description.
        aria-labelledby={`${id}-name`}
        aria-describedby={descriptionId}
        onChange={onChoose}
      />
      <label htmlFor={id} className={styles.label({ class: 'flex-col gap-0.5' })}>
        <span id={`${id}-name`} className={styles.name()}>
          {label}
        </span>
        <span id={descriptionId} className={styles.description()}>
          {description}
        </span>
      </label>
    </div>
  )
}
