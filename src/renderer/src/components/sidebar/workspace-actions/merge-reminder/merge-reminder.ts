import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import { withTimeout } from '#shared/concurrency/promise-timeout-fallback'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import type { Worktree } from '#shared/worktree/types'
import {
  deriveNotesSendAgentTargets,
  type NotesSendAgentTarget
} from '@/lib/agent-session/messaging/notes-send-agent-targets'
import { catalogRemovalHostId } from '@/lib/workspace/ownership/worktree-operation-route'
import { getStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { listRuntimeGitBranches } from '@/runtime/source-control/git/runtime-git-branch-client'
import { getRuntimeGitBranchCompare } from '@/runtime/source-control/git/runtime-git-diff-client'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { useAppStore } from '@/store'
import { isFolderWorkspaceDelete } from '../deletion/delete-worktree-dialog-copy'
import { resolveDeleteTargetGitContext } from '../deletion/use-delete-worktree-status-hydration'

const CHECK_TIMEOUT_MS = 10_000

/** Who gets the merge request. A blocked session is open but waits on the user, so nothing new starts beside it. */
export type MergeSession =
  | { kind: 'open'; target: NotesSendAgentTarget['messageTarget']; label: string }
  | { kind: 'new' }
  | { kind: 'blocked' }

export type UnmergedWorkspace = {
  worktreeId: string
  hostId: ExecutionHostId
  name: string
  branch: string | null
  base: string
  commits: number
  uncommittedFiles: number
  session: MergeSession
}

export type MergeReminderModalData = {
  action: 'done' | 'delete'
  workspaces: readonly UnmergedWorkspace[]
  /** True continues the Done or delete; false leaves everything as it is. */
  settle: (proceed: boolean) => void
}

function localMainBranch(
  branches: readonly string[],
  committedAt: Record<string, number> = {}
): string | undefined {
  return ['main', 'master']
    .filter((name) => branches.includes(name))
    .sort((left, right) => (committedAt[right] ?? 0) - (committedAt[left] ?? 0))[0]
}

function sessionToAsk(worktreeId: string, paneKeys: readonly string[]): MergeSession {
  const state = useAppStore.getState()
  const open = deriveNotesSendAgentTargets(state, worktreeId, getStructuredChatTabNames()).filter(
    (target) => target.disabledReason !== 'Terminal is no longer available'
  )
  if (open.length === 0) {
    return { kind: 'new' }
  }
  const usable = open.filter((target) => target.status === 'eligible')
  const lastActive = (target: NotesSendAgentTarget): number =>
    state.agentStatusByPaneKey.get(target.paneKey)?.updatedAt ?? 0
  const agent =
    usable.find((target) => paneKeys.includes(target.paneKey)) ??
    usable.toSorted((left, right) => lastActive(right) - lastActive(left))[0]
  return agent
    ? { kind: 'open', target: agent.messageTarget, label: formatAgentTypeLabel(agent.agentType) }
    : { kind: 'blocked' }
}

async function readUnmerged(
  worktree: Worktree,
  paneKeys: readonly string[]
): Promise<UnmergedWorkspace | null> {
  const { repos } = useAppStore.getState()
  const context =
    worktree.taskFolderRoot || isFolderWorkspaceDelete(repos, worktree)
      ? null
      : resolveDeleteTargetGitContext(worktree, repos)
  if (!context) {
    return null
  }
  const { current, branches, committedAt } = await listRuntimeGitBranches(context)
  const base = localMainBranch(branches, committedAt)
  if (!base || current === base) {
    return null
  }
  const [{ summary }, status] = await Promise.all([
    getRuntimeGitBranchCompare(context, base),
    getRuntimeGitStatus(context, { includeLineStats: false, includeUpstreamStatus: false })
  ])
  const commits = summary.commitsAhead ?? 0
  const uncommittedFiles = new Set(status.entries.map((entry) => entry.path)).size
  if (commits === 0 && uncommittedFiles === 0) {
    return null
  }
  return {
    worktreeId: worktree.id,
    hostId: catalogRemovalHostId({ repos }, worktree) ?? LOCAL_EXECUTION_HOST_ID,
    name: worktree.displayName,
    branch: current,
    base,
    commits,
    uncommittedFiles,
    session: sessionToAsk(worktree.id, paneKeys)
  }
}

/** Asks about work main lacks before a Done or delete. */
export async function confirmLeavingUnmerged(
  action: MergeReminderModalData['action'],
  worktrees: readonly Worktree[],
  paneKeys: readonly string[] = []
): Promise<'nothing-unmerged' | 'confirmed' | 'confirmed-losing-files' | 'cancelled'> {
  const checks = worktrees.map((worktree) =>
    withTimeout(
      readUnmerged(worktree, paneKeys).catch((error: unknown) => {
        // A broken checkout must stay deletable.
        console.warn('Could not check a workspace for unmerged work:', error)
        return null
      }),
      CHECK_TIMEOUT_MS,
      null
    )
  )
  const workspaces = (await Promise.all(checks)).filter((row) => row !== null)
  if (workspaces.length === 0) {
    return 'nothing-unmerged'
  }
  const confirmed = workspaces.some((workspace) => workspace.uncommittedFiles > 0)
    ? 'confirmed-losing-files'
    : 'confirmed'
  return new Promise((resolve) => {
    const data: MergeReminderModalData = {
      action,
      workspaces,
      settle: (proceed) => resolve(proceed ? confirmed : 'cancelled')
    }
    useAppStore.getState().openModal('merge-reminder', data)
  })
}

export function mergeRequestPrompt({
  branch,
  base,
  uncommittedFiles
}: Pick<UnmergedWorkspace, 'branch' | 'base' | 'uncommittedFiles'>): string {
  // Git allows shell syntax in branch names, and a fetched branch's name is someone else's text.
  const source =
    branch && /^\w[\w./-]*$/.test(branch) ? `branch ${branch}` : 'the commit checked out here'
  return `${uncommittedFiles > 0 ? 'Commit the uncommitted work in this workspace, then merge' : 'Merge'} ${source} into ${base}. Tell me when ${base} has it, or what is blocking the merge.`
}
