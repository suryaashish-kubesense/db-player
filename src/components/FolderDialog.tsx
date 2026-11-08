import { useForm } from '@tanstack/react-form'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { errorMessage } from '~/lib/format'
import { folderInputSchema, type Folder, type FolderInput } from '~/lib/types'
import { useSidebarMutations } from '~/lib/mutations'
import { color } from '../tokens.stylex'
import { Button } from './ui/Button'
import { ColorSwatchPicker } from './ui/ColorSwatchPicker'
import { Dialog, DialogFooter } from './ui/Dialog'
import { Field } from './ui/Field'
import { Input } from './ui/Input'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 14 },
  error: { fontSize: 12, color: color.danger, wordBreak: 'break-word' },
})

export function FolderDialog({ folder, onClose }: { folder?: Folder; onClose: () => void }) {
  const m = useSidebarMutations()
  const [submitError, setSubmitError] = useState<string | null>(null)
  const form = useForm({
    defaultValues: { name: folder?.name ?? '', color: folder?.color ?? 'blue' } as FolderInput,
    validators: { onChange: folderInputSchema },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      try {
        if (folder) await m.updateFolder.mutateAsync({ data: { id: folder.id, input: value } })
        else await m.createFolder.mutateAsync({ data: value })
        onClose()
      } catch (error) {
        setSubmitError(errorMessage(error))
      }
    },
  })

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={folder ? 'Edit folder' : 'New folder'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
        {...stylex.props(styles.form)}
      >
        <form.Field name="name">
          {(field) => (
            <Field
              label="Name"
              error={field.state.meta.isTouched ? field.state.meta.errors[0]?.message : undefined}
            >
              <Input
                autoFocus
                name="name"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="color">
          {(field) => (
            <Field label="Color">
              <ColorSwatchPicker value={field.state.value} onValueChange={field.handleChange} />
            </Field>
          )}
        </form.Field>
        {submitError ? (
          <div role="alert" {...stylex.props(styles.error)}>
            {submitError}
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <form.Subscribe selector={(s) => s.canSubmit && !s.isSubmitting}>
            {(ok) => (
              <Button type="submit" variant="primary" disabled={!ok}>
                {folder ? 'Save' : 'Create folder'}
              </Button>
            )}
          </form.Subscribe>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
