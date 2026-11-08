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
import type { DbKind, SqlSchemaResult } from '~/lib/types'

export type SqlCodeEditorHandle = {
  /** The selection when there is one, else the whole buffer. */
  runnableText: () => string
}

export type EditorStatus = { empty: boolean; hasSelection: boolean }

type Props = {
  ref?: Ref<SqlCodeEditorHandle>
  kind: DbKind
  schema: SqlSchemaResult | undefined
  onStatus: (status: EditorStatus) => void
  onRun: () => void
}

const styles = stylex.create({ host: { height: '100%' } })

const languageSlot = new Compartment()

function statusOf(state: EditorState): EditorStatus {
  return { empty: state.doc.length === 0, hasSelection: !state.selection.main.empty }
}

export function SqlCodeEditor({ ref, kind, schema, onStatus, onRun }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const latest = useRef({ onStatus, onRun })

  useEffect(() => {
    latest.current = { onStatus, onRun }
  })

  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const editor = new EditorView({
      parent,
      state: EditorState.create({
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
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap]),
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
            if (update.docChanged || update.selectionSet)
              latest.current.onStatus(statusOf(update.state))
          }),
        ],
      }),
    })
    view.current = editor
    return () => {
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
