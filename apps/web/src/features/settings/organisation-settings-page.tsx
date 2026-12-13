import { InfoPopover, Input } from '@quill/ui'

import {
  useLoadedOrganisationSettings,
  useSaveOrganisationSettings,
  type OrganisationSettings,
} from '../../lib/api/index.ts'
import { menuIsValid } from './public-menu/menu-model.ts'
import { PublicMenuEditor } from './public-menu/public-menu-editor.tsx'
import { COMPACT_EDITOR_QUERY, useMediaQuery } from '../layout/use-media-query.ts'
import { SettingsGroup, SettingsSection } from './settings-frame.tsx'
import { SettingsFormFeedback } from './settings-form-feedback.tsx'
import { SettingsSave } from './settings-save.tsx'
import { ToggleField } from './toggle-field.tsx'
import { UnsavedChangesGuard } from './unsaved-changes-guard.tsx'
import { useSettingsDraft } from './use-settings-draft.ts'

const MAX_NAME_LENGTH = 120

/**
 * The organisation: its name, its mark, the links on its public site, and the
 * three policies that apply to every workspace in it (ADR-034).
 *
 * Everything on this screen is the organisation's to decide and every
 * workspace's to inherit — ADR-028's "who decides what" table, the top three
 * rows — which is why none of it appears in workspace settings.
 *
 * Saving states the revision the **draft** was forked from, not whatever the
 * cache holds now: the server treats it as the expected value of a
 * compare-and-swap over the file's own bytes, so a write whose file has
 * changed underneath is refused rather than merged, and the refusal is a state
 * on this screen rather than an error toast.
 */
export function OrganisationSettingsPage() {
  const compact = useMediaQuery(COMPACT_EDITOR_QUERY)
  const loaded = useLoadedOrganisationSettings()
  const save = useSaveOrganisationSettings()
  const draft = useSettingsDraft<OrganisationSettings>(loaded.data.settings, loaded.data.revision)

  const settings = draft.value
  const server = loaded.data.settings
  const menuValid = menuIsValid(settings.publicMenu)
  const nameValid = settings.name.trim() !== '' && settings.name.length <= MAX_NAME_LENGTH
  const valid = menuValid && nameValid

  function update(next: Partial<OrganisationSettings>) {
    draft.change({ ...settings, ...next })
  }

  function submit() {
    save.mutate(
      { settings, expectedRevision: draft.revision, changeNote: 'Organisation' },
      { onSuccess: (saved) => draft.reset(saved.settings, saved.revision) },
    )
  }

  return (
    <>
      <UnsavedChangesGuard dirty={draft.dirty} what="organisation settings" />
      <SettingsSave
        label="Organisation actions"
        compact={compact}
        dirty={draft.dirty}
        valid={valid}
        pending={save.isPending}
        onSave={submit}
        onDiscard={() => {
          draft.reset(server, loaded.data.revision)
          save.reset()
        }}
      />

      <SettingsSection
        title="Organisation"
        description="Your organisation’s name, its public menu, and what every workspace may do."
      >
        <SettingsFormFeedback
          error={save.error}
          noun="organisation settings"
          conflictSummary={<OrganisationSummary settings={server} />}
          onReload={() => {
            draft.reset(server, loaded.data.revision)
            save.reset()
          }}
          onReplace={() => {
            draft.adoptRevision(loaded.data.revision)
            save.reset()
          }}
        />

        <Input
          label="Organisation name"
          value={settings.name}
          maxLength={MAX_NAME_LENGTH}
          description="Shown in the top bar and on the public site."
          {...(nameValid ? {} : { error: 'Give the organisation a name.' })}
          onChange={(event) => {
            update({ name: event.target.value })
          }}
        />

        <LogoField settings={settings} />
      </SettingsSection>

      <SettingsSection
        title="Public menu"
        description="The links in the public site’s header. Links to documents and collections follow them when they are renamed or moved."
        level={2}
        wide
      >
        <PublicMenuEditor
          menu={settings.publicMenu}
          siteName={settings.name}
          onMenuChange={(publicMenu) => {
            update({ publicMenu: [...publicMenu] })
          }}
        />
      </SettingsSection>

      <SettingsSection
        title="Policies"
        description="What every workspace in this organisation may do."
        level={2}
      >
        <SettingsGroup>
          <ToggleField
            label="Allow share links"
            description="People who manage a document can share it with someone who has no account."
            checked={settings.policies.shareLinksAllowed}
            onCheckedChange={(checked) => {
              update({ policies: { ...settings.policies, shareLinksAllowed: checked } })
            }}
          />
          <ToggleField
            label="Allow publishing to the public web"
            description="Collections can be published to a public site that anyone can read."
            checked={settings.policies.publicPublishingAllowed}
            onCheckedChange={(checked) => {
              update({ policies: { ...settings.policies, publicPublishingAllowed: checked } })
            }}
          />
          <ToggleField
            label="Enforce AA text contrast"
            description="Flag themes whose text falls below AA contrast as needing attention. The theme doctor never blocks a save."
            help={<ContrastHelp />}
            checked={settings.policies.contrastEnforcement === 'enforced'}
            onCheckedChange={(checked) => {
              update({
                policies: {
                  ...settings.policies,
                  contrastEnforcement: checked ? 'enforced' : 'advisory',
                },
              })
            }}
          />
        </SettingsGroup>
      </SettingsSection>
    </>
  )
}

/**
 * The organisation's mark.
 *
 * A logo is a reference to a blob — a SHA-256 and a media type — and nothing
 * stores or serves one for an organisation, so there is no upload control
 * here: a control that cannot do what it offers teaches people not to trust
 * the next one (`docs/design/feedback.md`). Attachments landed, but they are
 * per *document*: a logo belongs to no document, its route would have to be
 * anonymous, and the upload allowlist refuses the SVG this schema allows.
 * What is shown is the reference itself when a settings file already carries
 * one, which is what an administrator restoring an export needs to see.
 *
 * TODO(M3): replace this readout with an upload when an organisation-scoped
 * blob route exists; the field, its `hash`/`mediaType`/`alt` shape and the
 * settings document are already in place for it.
 */
function LogoField({ settings }: { readonly settings: OrganisationSettings }) {
  // With no logo and no way to add one, there is nothing to show: a row that
  // explains an upload that does not exist yet is a control that is not built.
  if (settings.logo === undefined) return undefined
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium text-foreground">Logo</p>
      <p className="text-xs text-muted">
        <code>{settings.logo.mediaType}</code>, stored as{' '}
        <code>{settings.logo.hash.slice(0, 12)}…</code>, described as “{settings.logo.alt}”.
      </p>
    </div>
  )
}

/** What is on the server now, for the conflict notice: the values, not a diff. */
function OrganisationSummary({ settings }: { readonly settings: OrganisationSettings }) {
  return (
    <ul>
      <li>Name: {settings.name}</li>
      <li>
        Public menu:{' '}
        {settings.publicMenu.length === 0
          ? 'no links'
          : `${settings.publicMenu.length} ${settings.publicMenu.length === 1 ? 'item' : 'items'}`}
      </li>
      <li>Share links: {settings.policies.shareLinksAllowed ? 'allowed' : 'not allowed'}</li>
      <li>
        Public publishing: {settings.policies.publicPublishingAllowed ? 'allowed' : 'not allowed'}
      </li>
      <li>Contrast enforcement: {settings.policies.contrastEnforcement}</li>
    </ul>
  )
}

/** The W3C's own explanation of the AA contrast minimum (WCAG 2.2, success criterion 1.4.3). */
const CONTRAST_MINIMUM_GUIDANCE =
  'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html'

/**
 * What "AA" means, for the many people who have never met WCAG: the setting
 * assumes it, so the explanation sits beside it rather than in a manual.
 */
function ContrastHelp() {
  return (
    <InfoPopover
      label="About AA text contrast"
      title="What AA text contrast means"
      learnMore={{ href: CONTRAST_MINIMUM_GUIDANCE, label: 'Read the W3C guidance' }}
    >
      <p>
        Text needs to stand out enough from what is behind it to be read by people with low vision,
        on a dim or glaring screen, or in sunlight.
      </p>
      <p className="mt-2">
        AA is the level of the Web Content Accessibility Guidelines that most organisations and many
        laws ask for: a contrast ratio of at least 4.5 to 1 for body text, and 3 to 1 for large
        text.
      </p>
    </InfoPopover>
  )
}
