import { useRenameDocument } from '../../lib/api/index.ts'
import { RenameDialog } from '../dialogs/rename-dialog.tsx'
import type { RenameDocumentControlProps } from './rename-document-control.tsx'

export interface RenameDocumentDialogProps extends RenameDocumentControlProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

/**
 * The same rename as a dialog, for a phone: the bar has no room for a field,
 * so "Rename…" is in the document's menu there and opens this instead.
 *
 * A module of its own, apart from the inline control, so the reading route
 * loads it only when a reader opens it (quill-plan.md section 31).
 */
export function RenameDocumentDialog({
  documentId,
  title,
  open,
  onOpenChange,
}: RenameDocumentDialogProps) {
  const rename = useRenameDocument()

  return (
    <RenameDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) rename.reset()
        onOpenChange(next)
      }}
      currentName={title}
      description="Its address follows the new title, and links to the old one still arrive here."
      isPending={rename.isPending}
      error={rename.error}
      onRename={(name) => {
        rename.mutate(
          { documentId, title: name },
          {
            onSuccess: () => {
              onOpenChange(false)
            },
          },
        )
      }}
    />
  )
}
