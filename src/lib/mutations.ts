import { useMutation, useQueryClient } from '@tanstack/react-query'
import { workspaceQuery } from './queries'
import {
  createConnection,
  createFolder,
  deleteConnection,
  deleteFolder,
  moveConnection,
  testConnection,
  updateConnection,
  updateFolder,
} from '~/server/fns'

export function useSidebarMutations() {
  const qc = useQueryClient()
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['folders'] }),
      qc.invalidateQueries({ queryKey: ['connections'] }),
    ])
  return {
    createFolder: useMutation({ mutationFn: createFolder, onSuccess: refresh }),
    updateFolder: useMutation({ mutationFn: updateFolder, onSuccess: refresh }),
    deleteFolder: useMutation({ mutationFn: deleteFolder, onSuccess: refresh }),
    createConnection: useMutation({ mutationFn: createConnection, onSuccess: refresh }),
    updateConnection: useMutation({
      mutationFn: updateConnection,
      onSuccess: async (_d, vars) => {
        await refresh()
        await qc.invalidateQueries({ queryKey: ['databases', vars.data.id] })
        await qc.invalidateQueries({ queryKey: ['tables', vars.data.id] })
        await qc.invalidateQueries({ queryKey: ['sqlSchema', vars.data.id] })
        await qc.invalidateQueries({ queryKey: ['schema', vars.data.id] })
        await qc.invalidateQueries({ queryKey: ['rows', vars.data.id] })
      },
    }),
    moveConnection: useMutation({ mutationFn: moveConnection, onSuccess: refresh }),
    deleteConnection: useMutation({
      mutationFn: deleteConnection,
      onSuccess: async (workspace, vars) => {
        qc.setQueryData(workspaceQuery().queryKey, workspace)
        qc.removeQueries({ queryKey: ['databases', vars.data.id] })
        await refresh()
      },
    }),
    testConnection: useMutation({ mutationFn: testConnection }),
  }
}
