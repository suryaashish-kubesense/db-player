import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { bracketMatching, indentOnInput } from '@codemirror/language'
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, Prec } from '@codemirror/state'
import { EditorView, drawSelection, keymap, placeholder } from '@codemirror/view'
import * as stylex from '@stylexjs/stylex'
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { sqlLanguage } from '~/lib/sqlDialects'
import { sqlEditorTheme } from '~/lib/sqlEditorTheme'
import type { SqlKind, SqlSchemaResult } from '~/lib/types'

export type SqlCodeEditorHandle = {
  /** The selection when there is one, else the whole buffer. */
  runnableText: () => string
}

export type EditorStatus = { empty: boolean; hasSelection: boolean }

type Props = {
  ref?: Ref<SqlCodeEditorHandle>
  kind: SqlKind
  schema: SqlSchemaResult | undefined
  /** Only read when the editor first mounts. */
  initialDoc: string
  onStatus: (status: EditorStatus) => void
  onDocChange: (doc: string) => void
  onRun: () => void
}

/** What an editor needs to come back as it was after its tab is hidden and shown again. */
type Parked = { state: EditorState; scrollTop: number; focused: boolean }

const styles = stylex.create({ host: { height: '100%' } })

const languageSlot = new Compartment()

function statusOf(state: EditorState): EditorStatus {
  return { empty: state.doc.length === 0, hasSelection: !state.selection.main.empty }
}

export function SqlCodeEditor({
  ref,
  kind,
  schema,
  initialDoc,
  onStatus,
  onDocChange,
  onRun,
}: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const parked = useRef<Parked | null>(null)
  const initial = useRef(initialDoc)
  const latest = useRef({ onStatus, onDocChange, onRun })

  useEffect(() => {
    latest.current = { onStatus, onDocChange, onRun }
  })

  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const restored = parked.current
    const editor = new EditorView({
      parent,
      state:
        restored?.state ??
        EditorState.create({
          doc: initial.current,
          extensions: [
            Prec.highest(
              keymap.of([
                {
                  key: 'Mod-Enter',
                  run: () => {
                    latest.current.onRun()
                    return true
                  },
                },
              ]),
            ),
            languageSlot.of([]),
            autocompletion({ icons: true, maxRenderedOptions: 80 }),
            history(),
            drawSelection(),
            indentOnInput(),
            bracketMatching(),
            closeBrackets(),
            highlightSelectionMatches(),
            keymap.of([
              ...closeBracketsKeymap,
              ...defaultKeymap,
              ...searchKeymap,
              ...historyKeymap,
            ]),
            EditorView.lineWrapping,
            EditorView.contentAttributes.of({
              'aria-label': 'SQL',
              spellcheck: 'false',
              autocapitalize: 'off',
              autocorrect: 'off',
            }),
            placeholder('SELECT * FROM …'),
            sqlEditorTheme,
            EditorView.updateListener.of((update) => {
              if (update.docChanged) latest.current.onDocChange(update.state.doc.toString())
              if (update.docChanged || update.selectionSet)
                latest.current.onStatus(statusOf(update.state))
            }),
          ],
        }),
    })
    view.current = editor
    if (restored) {
      editor.scrollDOM.scrollTop = restored.scrollTop
      if (restored.focused) editor.focus()
    }
    return () => {
      parked.current = {
        state: editor.state,
        scrollTop: editor.scrollDOM.scrollTop,
        focused: editor.hasFocus,
      }
      editor.destroy()
      view.current = null
    }
  }, [])

  useEffect(() => {
    view.current?.dispatch({ effects: languageSlot.reconfigure(sqlLanguage(kind, schema)) })
  }, [kind, schema])

  useImperativeHandle(ref, () => ({
    runnableText: () => {
      const state = view.current?.state
      if (!state) return ''
      const { from, to, empty } = state.selection.main
      return empty ? state.doc.toString() : state.sliceDoc(from, to)
    },
  }))

  return <div ref={host} {...stylex.props(styles.host)} />
}
