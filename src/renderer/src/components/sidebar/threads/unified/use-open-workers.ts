import { useMemo } from 'react'
import { unifiedSidebarView } from '#shared/settings/unified-sidebar-view'
import { getTerminalTabOwners } from '@/store/terminals/ownership/terminal-tab-owner-index'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { representedThread } from '../sidebar-threads'
import type { SidebarThread } from '../thread-record'
import type { useThreadsEngine } from '../use-threads-engine'

/** Adds the workers whose tabs are open. A worker the list already holds keeps its own row. */
export function useOpenWorkers(
  threads: readonly SidebarThread[],
  { history: { workers }, storeData, isBotWorkspace }: ReturnType<typeof useThreadsEngine>
): readonly SidebarThread[] {
  const { tabsByWorktree } = storeData
  const shown = useAppStoreKey('settings', (settings) => {
    const view = unifiedSidebarView(settings)
    return view?.workspaces === false && view.workerThreads
  })
  return useMemo(() => {
    if (!shown || workers.length === 0) {
      return threads
    }
    const owners = getTerminalTabOwners(tabsByWorktree)
    const listed = new Set(threads.map((thread) => thread.paneKey))
    const added = workers.filter(
      (worker) =>
        !listed.has(worker.paneKey) &&
        !worker.worktree.isArchived &&
        !worker.worktree.botOwner &&
        !isBotWorkspace(worker.worktree) &&
        representedThread(worker, owners)
    )
    return added.length > 0 ? [...threads, ...added] : threads
  }, [threads, workers, tabsByWorktree, isBotWorkspace, shown])
}
