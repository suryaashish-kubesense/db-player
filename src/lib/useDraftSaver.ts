import { useDebouncer } from '@tanstack/react-pacer'
import { useEffect } from 'react'
import type { Tab } from './types'
import { useWorkspaceActions } from './workspace'

const DRAFT_SAVE_MS = 500

/**
 * Saves a tab's editor draft shortly after the last edit, and at once when the page is hidden or
 * the editor unmounts. Call the returned function with the new text on every change.
 */
export function useDraftSaver(tab: Pick<Tab, 'id'>): (sql: string) => void {
  const actions = useWorkspaceActions()
  const saveDraft = useDebouncer((sql: string) => void actions.saveDraft(tab.id, sql), {
    wait: DRAFT_SAVE_MS,
    onUnmount: (debouncer) => debouncer.flush(),
  })

  useEffect(() => {
    const flush = () => saveDraft.flush()
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', flush)
    }
  }, [saveDraft])

  return saveDraft.maybeExecute
}
