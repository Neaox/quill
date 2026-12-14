import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { expectNoAccessibilityViolations } from '@quill/ui/testing/axe'

import { SettingsSave, type SettingsSaveProps } from './settings-save.tsx'

/** The page bar, as a plain container: the real one is a portal into the frame. */
function Bar({ children }: { readonly children: ReactNode }) {
  return <header aria-label="Page bar">{children}</header>
}

function renderSave(props: Partial<SettingsSaveProps> = {}) {
  const onSave = vi.fn<() => void>()
  const onDiscard = vi.fn<() => void>()
  const view = render(
    <main>
      <SettingsSave
        label="Layout actions"
        compact={false}
        dirty={false}
        pending={false}
        onSave={onSave}
        onDiscard={onDiscard}
        slot={Bar}
        {...props}
      />
    </main>,
  )
  return { ...view, onSave, onDiscard }
}

describe('a settings screen’s Save', () => {
  it('stays in place with nothing to save, and says why rather than going inert', async () => {
    const { onSave } = renderSave()

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toHaveAttribute('aria-disabled', 'true')
    expect(save).toHaveAccessibleDescription('No changes to save')
    await userEvent.click(save)
    expect(onSave).not.toHaveBeenCalled()
    // Discarding nothing is not offered.
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull()
  })

  it('names what to fix when the form has a problem', () => {
    renderSave({ dirty: true, valid: false })

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toHaveAttribute('aria-disabled', 'true')
    expect(save).toHaveAccessibleDescription('Fix the marked fields to save')
  })

  it('saves and offers to discard once something has changed', async () => {
    const { onSave, onDiscard } = renderSave({ dirty: true })

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).not.toHaveAttribute('aria-disabled')
    await userEvent.click(save)
    expect(onSave).toHaveBeenCalledOnce()

    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(onDiscard).toHaveBeenCalledOnce()
  })

  it('on a phone, shows no bar until there is something to save', () => {
    const { rerender, onSave, onDiscard } = renderSave({ compact: true })

    expect(screen.queryByRole('region', { name: 'Layout actions' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

    rerender(
      <main>
        <SettingsSave
          label="Layout actions"
          compact
          dirty
          pending={false}
          onSave={onSave}
          onDiscard={onDiscard}
          slot={Bar}
        />
      </main>,
    )
    const bar = screen.getByRole('region', { name: 'Layout actions' })
    expect(bar).toHaveTextContent('Unsaved changes')
    expect(screen.getAllByRole('button', { name: 'Save' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Discard' })).toBeVisible()
  })

  it('has no accessibility violations in the page bar', async () => {
    const { container } = renderSave({ dirty: true })
    await expectNoAccessibilityViolations(container)
  })

  it('has no accessibility violations on a phone', async () => {
    const { container } = renderSave({ compact: true, dirty: true })
    await expectNoAccessibilityViolations(container)
  })
})
