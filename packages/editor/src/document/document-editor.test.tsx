import { parseDocument, serializeDocument } from '@quill/markdown'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { expectNoAccessibilityViolations } from '../testing/axe.ts'
import { DocumentEditor } from './document-editor.tsx'
import type { DocumentEditorHandle } from './document-editor.tsx'
import { isPasteLanding } from './large-paste.ts'

const SOURCE = [
  '# Authentication architecture',
  '',
  'Every request carries a short-lived access token.',
  '',
  ':::wide',
  '| Endpoint | Purpose |',
  '| - | - |',
  '| /auth/token | Exchange credentials |',
  ':::',
  '',
  '```ts',
  "const token = 'abc'",
  '```',
  '',
  ':::guidance',
  'Keep the context short.',
  ':::',
  '',
  ':::optional{title="Alternatives considered"}',
  'What else was possible.',
  ':::',
  '',
].join('\n')

const NL = String.fromCharCode(10)

function open(source: string = SOURCE) {
  const ref = createRef<DocumentEditorHandle>()
  const onChange = vi.fn<(handle: DocumentEditorHandle) => void>()
  const result = render(
    <DocumentEditor ast={parseDocument(source).ast} ref={ref} onChange={onChange} />,
  )
  return { ref, onChange, ...result }
}

function markdown(handle: DocumentEditorHandle | null): string {
  if (handle === null) throw new Error('The editor did not expose a handle.')
  return serializeDocument({ frontMatter: {}, ast: handle.toMdast() })
}

describe('the document editor', () => {
  it('renders the document as an editable region with an accessible name', () => {
    open()
    const region = screen.getByRole('textbox', { name: 'Document' })
    expect(region).toHaveAttribute('aria-multiline', 'true')
    expect(region).toHaveAttribute('contenteditable', 'true')
  })

  it('renders every block of the document', () => {
    open()
    expect(screen.getByRole('heading', { name: 'Authentication architecture' })).toBeVisible()
    expect(screen.getByRole('table')).toBeVisible()
    expect(screen.getByRole('note', { name: 'Guidance' })).toBeVisible()
  })

  // A content security policy without `unsafe-inline` refuses a <style> element
  // the page did not ship; the base rules are in `@quill/ui/styles/editor.css`.
  it('injects no stylesheet of its own', () => {
    open()
    expect(document.querySelector('style[data-tiptap-style]')).toBeNull()
  })

  it('renders the whole document without an accessibility violation', async () => {
    const { container } = open()
    await expectNoAccessibilityViolations(container)
  })

  it('gives back the document it was given', () => {
    const { ref } = open()
    expect(markdown(ref.current)).toBe(serializeDocument(parseDocument(SOURCE)))
  })

  it('shows a block at its width rather than as a wrapper', () => {
    open()
    // On the table's block, which is the grid's child (ADR-040).
    expect(screen.getByRole('table').closest('[data-layout]')).toHaveAttribute(
      'data-layout',
      'wide',
    )
  })

  it('hosts the code block in a code editor with a language picker', () => {
    open()
    const picker = screen.getByRole('combobox', { name: 'Code block language' })
    expect(picker).toHaveValue('TypeScript')
  })

  it('reports a change as soon as one is made', async () => {
    const user = userEvent.setup()
    const { onChange, ref } = open('Hello\n')
    await user.click(screen.getByRole('textbox', { name: 'Document' }))
    await user.keyboard('!')
    expect(onChange).toHaveBeenCalled()
    expect(markdown(ref.current)).toContain('!')
  })

  it('reports a large paste once it has landed, never half pasted', async () => {
    const { onChange, ref } = open('Hello' + NL)
    const editor = ref.current?.editor
    if (editor === null || editor === undefined) throw new Error('No editor.')
    const lines = Array.from({ length: 600 }, (_, index) => `Line ${String(index)} of the paste.`)
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', lines.join(NL + NL))
    const seen: boolean[] = []
    onChange.mockImplementation(() => {
      seen.push(isPasteLanding(editor.state))
    })

    act(() => {
      editor.view.dom.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      )
    })
    await waitFor(() => {
      expect(isPasteLanding(editor.state)).toBe(false)
    })

    expect(markdown(ref.current)).toContain('Line 599 of the paste.')
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((landing) => !landing)).toBe(true)
  })

  it('shows a paragraph wrapped in the source as one line, as a reader sees it', () => {
    const { onChange } = open('How copies move between Rookwood\nand a branch’s catalogue.\n')
    const paragraph = screen.getByText(/How copies move/u)

    expect(paragraph.textContent).toBe('How copies move between Rookwood and a branch’s catalogue.')
    // Opening is not editing: nothing is saved until the author changes something.
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps a source-wrapped paragraph when a caller asks it to', () => {
    const ref = createRef<DocumentEditorHandle>()
    render(
      <DocumentEditor
        ast={parseDocument('One line\nwrapped here.\n').ast}
        ref={ref}
        softBreaks="preserve"
      />,
    )
    expect(markdown(ref.current)).toBe('One line\nwrapped here.\n')
  })

  it('does not reopen the document when a later AST arrives', () => {
    const { rerender, ref } = open('One\n')
    rerender(<DocumentEditor ast={parseDocument('Two\n').ast} ref={ref} />)
    expect(markdown(ref.current)).toBe('One\n')
  })
})
