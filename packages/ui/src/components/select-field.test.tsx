import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { expectNoAccessibilityViolations } from '../../testing/axe.ts'
import { SelectField } from './select-field.tsx'

describe('SelectField', () => {
  it('names the control by its label and describes it', async () => {
    const { container } = render(
      <SelectField label="Theme" description="How pages look." defaultValue="dark">
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </SelectField>,
    )

    const field = screen.getByLabelText('Theme')
    expect(field).toHaveValue('dark')
    expect(field).toHaveAccessibleDescription('How pages look.')
    await expectNoAccessibilityViolations(container)
  })

  it('has no description where none is given', () => {
    render(
      <SelectField label="Theme">
        <option value="light">Light</option>
      </SelectField>,
    )

    expect(screen.getByLabelText('Theme')).not.toHaveAttribute('aria-describedby')
  })
})
