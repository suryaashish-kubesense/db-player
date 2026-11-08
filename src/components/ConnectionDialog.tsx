import { useForm, useStore } from '@tanstack/react-form'
import * as stylex from '@stylexjs/stylex'
import { useState } from 'react'
import { errorMessage } from '~/lib/format'
import { useSidebarMutations } from '~/lib/mutations'
import { parseRedisDb } from '~/lib/redis'
import {
  DB_KINDS,
  DB_KIND_INFO,
  connectionInputSchema,
  type ConnectionInput,
  type ConnectionSummary,
  type DbKind,
  type Folder,
  isRedisKind,
} from '~/lib/types'
import { color, font } from '../tokens.stylex'
import { Button } from './ui/Button'
import { Checkbox } from './ui/Checkbox'
import { Dialog, DialogFooter } from './ui/Dialog'
import { Field } from './ui/Field'
import { Input } from './ui/Input'
import { Select } from './ui/Select'

const styles = stylex.create({
  form: { display: 'flex', flexDirection: 'column', gap: 12 },
  pair: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 },
  hostPort: { display: 'grid', gridTemplateColumns: '1fr 100px', gap: 12 },
  test: { fontSize: 12, fontFamily: font.mono, wordBreak: 'break-word' },
  ok: { color: color.success },
  bad: { color: color.danger },
  spacer: { flex: 1 },
})

const UNGROUPED = '__ungrouped__'

type TestState = { ok: boolean; message: string } | null

export function ConnectionDialog({
  connection,
  folderId,
  folders,
  onClose,
}: {
  connection?: ConnectionSummary
  folderId?: string | null
  folders: Folder[]
  onClose: () => void
}) {
  const m = useSidebarMutations()
  const [test, setTest] = useState<TestState>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const defaults: ConnectionInput = connection
    ? { ...connection, password: '' }
    : {
        folderId: folderId ?? null,
        name: '',
        kind: 'mysql',
        host: '127.0.0.1',
        port: DB_KIND_INFO.mysql.defaultPort,
        user: '',
        password: '',
        database: null,
        secure: false,
      }

  const form = useForm({
    defaultValues: defaults,
    validators: { onChange: connectionInputSchema },
    onSubmit: async ({ value }) => {
      setSubmitError(null)
      try {
        if (connection)
          await m.updateConnection.mutateAsync({ data: { id: connection.id, input: value } })
        else await m.createConnection.mutateAsync({ data: value })
        onClose()
      } catch (error) {
        setSubmitError(errorMessage(error))
      }
    },
  })

  const redis = isRedisKind(useStore(form.store, (s) => s.values.kind))

  const runTest = async () => {
    setTest({ ok: true, message: 'Testing...' })
    try {
      const { version } = await m.testConnection.mutateAsync({
        data: { id: connection?.id ?? null, input: form.state.values },
      })
      setTest({ ok: true, message: `Connected. Server version ${version}` })
    } catch (error) {
      setTest({ ok: false, message: errorMessage(error) })
    }
  }

  const err = (meta: { isTouched: boolean; errors: ({ message: string } | undefined)[] }) =>
    meta.isTouched ? meta.errors[0]?.message : undefined

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={connection ? 'Edit connection' : 'New connection'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void form.handleSubmit()
        }}
        {...stylex.props(styles.form)}
      >
        <form.Field name="name">
          {(f) => (
            <Field label="Name" error={err(f.state.meta)}>
              <Input
                autoFocus
                name="name"
                value={f.state.value}
                onBlur={f.handleBlur}
                onChange={(e) => f.handleChange(e.target.value)}
              />
            </Field>
          )}
        </form.Field>
        <div {...stylex.props(styles.pair)}>
          <form.Field name="kind">
            {(f) => (
              <Field label="Type">
                <Select<DbKind>
                  ariaLabel="Type"
                  value={f.state.value}
                  options={DB_KINDS.map((k) => ({ value: k, label: DB_KIND_INFO[k].label }))}
                  onValueChange={(kind) => {
                    const previousDefault = DB_KIND_INFO[f.state.value].defaultPort
                    f.handleChange(kind)
                    if (form.getFieldValue('port') === previousDefault) {
                      form.setFieldValue('port', DB_KIND_INFO[kind].defaultPort)
                    }
                    const database = form.getFieldValue('database')
                    if (isRedisKind(kind) && !database) form.setFieldValue('database', '0')
                    if (!isRedisKind(kind) && database !== null && parseRedisDb(database) !== null)
                      form.setFieldValue('database', null)
                  }}
                />
              </Field>
            )}
          </form.Field>
          <form.Field name="folderId">
            {(f) => (
              <Field label="Folder">
                <Select
                  ariaLabel="Folder"
                  value={f.state.value ?? UNGROUPED}
                  options={[
                    { value: UNGROUPED, label: 'Ungrouped' },
                    ...folders.map((x) => ({ value: x.id, label: x.name })),
                  ]}
                  onValueChange={(v) => f.handleChange(v === UNGROUPED ? null : v)}
                />
              </Field>
            )}
          </form.Field>
        </div>
        <div {...stylex.props(styles.hostPort)}>
          <form.Field name="host">
            {(f) => (
              <Field label="Host" error={err(f.state.meta)}>
                <Input
                  name="host"
                  value={f.state.value}
                  onBlur={f.handleBlur}
                  onChange={(e) => f.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>
          <form.Field name="port">
            {(f) => (
              <Field label="Port" error={err(f.state.meta)}>
                <Input
                  name="port"
                  mono
                  inputMode="numeric"
                  value={String(f.state.value)}
                  onBlur={f.handleBlur}
                  onChange={(e) => f.handleChange(Number(e.target.value.replace(/\D/g, '')))}
                />
              </Field>
            )}
          </form.Field>
        </div>
        <div {...stylex.props(styles.pair)}>
          <form.Field name="user">
            {(f) => (
              <Field label={redis ? 'Username (optional)' : 'User'} error={err(f.state.meta)}>
                <Input
                  name="user"
                  value={f.state.value}
                  onBlur={f.handleBlur}
                  onChange={(e) => f.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>
          <form.Field name="password">
            {(f) => (
              <Field label="Password">
                <Input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder={connection?.hasPassword ? 'Unchanged' : ''}
                  value={f.state.value}
                  onBlur={f.handleBlur}
                  onChange={(e) => f.handleChange(e.target.value)}
                />
              </Field>
            )}
          </form.Field>
        </div>
        <form.Field name="database">
          {(f) => (
            <Field
              label={redis ? 'Database index' : 'Default database (optional)'}
              error={err(f.state.meta)}
            >
              <Input
                name="database"
                mono={redis}
                inputMode={redis ? 'numeric' : undefined}
                placeholder={redis ? '0' : ''}
                value={f.state.value ?? ''}
                onBlur={f.handleBlur}
                onChange={(e) =>
                  f.handleChange(
                    (redis ? e.target.value.replace(/\D/g, '') : e.target.value) || null,
                  )
                }
              />
            </Field>
          )}
        </form.Field>
        <form.Field name="secure">
          {(f) => (
            <Checkbox label="Use TLS" checked={f.state.value} onCheckedChange={f.handleChange} />
          )}
        </form.Field>

        {test ? (
          <div role="status" {...stylex.props(styles.test, test.ok ? styles.ok : styles.bad)}>
            {test.message}
          </div>
        ) : null}
        {submitError ? <div {...stylex.props(styles.test, styles.bad)}>{submitError}</div> : null}

        <DialogFooter>
          <Button type="button" onClick={runTest} disabled={m.testConnection.isPending}>
            Test connection
          </Button>
          <div {...stylex.props(styles.spacer)} />
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <form.Subscribe selector={(s) => s.canSubmit && !s.isSubmitting}>
            {(ok) => (
              <Button type="submit" variant="primary" disabled={!ok}>
                {connection ? 'Save' : 'Create connection'}
              </Button>
            )}
          </form.Subscribe>
        </DialogFooter>
      </form>
    </Dialog>
  )
}
