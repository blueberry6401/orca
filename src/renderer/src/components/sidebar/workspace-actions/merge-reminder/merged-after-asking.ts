import type { Worktree } from '#shared/worktree/types'
import { useAppStore } from '@/store'
import { workspaceAgentPaneKeys } from '@/store/slices/workspace-attention/workspace-agent-pane-index'
import type { AppState } from '@/store/types'

/** When each agent of a workspace entered its current state; a new turn changes it. */
export type AgentTurns = ReadonlyMap<string, number>

const waits = new Map<string, () => void>()

export function readAgentTurns(worktree: Worktree): AgentTurns {
  const state = useAppStore.getState()
  return new Map(
    workspaceAgentPaneKeys(state, worktree.id).map((paneKey) => [
      paneKey,
      state.agentStatusByPaneKey.get(paneKey)?.stateStartedAt ?? 0
    ])
  )
}

/** Identifies the turns that ended since the request, or null while an agent is still at work. */
function endedTurns(state: AppState, worktree: Worktree, before: AgentTurns): string | null {
  const ended: string[] = []
  for (const paneKey of workspaceAgentPaneKeys(state, worktree.id)) {
    const entry = state.agentStatusByPaneKey.get(paneKey)
    if (entry && entry.state !== 'done') {
      return null
    }
    if (entry && entry.stateStartedAt !== before.get(paneKey)) {
      ended.push(`${paneKey}@${entry.stateStartedAt}`)
    }
  }
  return ended.length > 0 ? ended.join() : null
}

export function stopWaitingForMerge(worktree: Worktree): void {
  waits.get(worktree.id)?.()
}

/** Checks after each finished turn until the work is merged. False once the user acts on the workspace again. */
export function mergedAfterAsking(
  worktree: Worktree,
  before: AgentTurns,
  isMerged: () => Promise<boolean>
): Promise<boolean> {
  stopWaitingForMerge(worktree)
  return new Promise((resolve) => {
    let checked: string | null = null
    let checking = false
    const stop = (merged: boolean): void => {
      unsubscribe()
      waits.delete(worktree.id)
      resolve(merged)
    }
    const check = async (): Promise<void> => {
      const turns = endedTurns(useAppStore.getState(), worktree, before)
      if (checking || !turns || turns === checked) {
        return
      }
      checking = true
      checked = turns
      const merged = await isMerged().catch(() => false)
      checking = false
      if (waits.get(worktree.id) !== cancel) {
        return
      }
      // Work that started during the check may have changed the answer.
      if (merged && endedTurns(useAppStore.getState(), worktree, before) === turns) {
        stop(true)
        return
      }
      void check()
    }
    const cancel = (): void => stop(false)
    const unsubscribe = useAppStore.subscribe((state, previous) => {
      if (state.agentStatusByPaneKey !== previous.agentStatusByPaneKey) {
        void check()
      }
    })
    waits.set(worktree.id, cancel)
    void check()
  })
}
