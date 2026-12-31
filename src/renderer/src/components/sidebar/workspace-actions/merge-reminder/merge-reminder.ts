import { toast } from 'sonner'
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import { withTimeout } from '#shared/concurrency/promise-timeout-fallback'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import type { RuntimeGitLocalBranches } from '#shared/worktree/catalog/runtime-worktree-contracts'
import type { Worktree } from '#shared/worktree/types'
import {
  deriveNotesSendAgentTargets,
  type NotesSendAgentTarget
} from '@/lib/agent-session/messaging/notes-send-agent-targets'
import { catalogRemovalHostId } from '@/lib/workspace/ownership/worktree-operation-route'
import { getStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import {
  listRuntimeGitBranches,
  searchRuntimeRemoteBranches
} from '@/runtime/source-control/git/runtime-git-branch-client'
import { getRuntimeGitBranchCompare } from '@/runtime/source-control/git/runtime-git-diff-client'
import { getRuntimeGitStatus } from '@/runtime/source-control/git/runtime-git-status-client'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { findRepoOfTwinSafeWorktree } from '@/store/repos/repo-host-identity'
import {
  mergeBaseRef,
  mergeProjectKey,
  readMergeBaseChoice,
  type MergeBase,
  type MergeBaseChoice
} from './merge-base-choice'
import { mergedAfterAsking, readAgentTurns, stopWaitingForMerge } from './merged-after-asking'
import { isFolderWorkspaceDelete } from '../deletion/delete-worktree-dialog-copy'
import { resolveDeleteTargetGitContext } from '../deletion/use-delete-worktree-status-hydration'

const CHECK_TIMEOUT_MS = 15_000

/** Who gets the merge request. A blocked session is open but waits on the user, so nothing new starts beside it. */
export type MergeSession =
  | { kind: 'open'; target: NotesSendAgentTarget['messageTarget']; label: string }
  | { kind: 'new' }
  | { kind: 'blocked' }

export type UnmergedWorkspace = {
  worktreeId: string
  hostId: ExecutionHostId
  project: { key: string; name: string }
  name: string
  branch: string | null
  base: string
  /** Where the base is; null for a branch on this computer. */
  remote: string | null
  /** Local branches it can be checked against, newest first. */
  branches: readonly string[]
  commits: number
  uncommittedFiles: number
  session: MergeSession
}

/** A confirmation names the workspaces whose uncommitted files it showed. */
type MergeReminderAnswer = 'cancelled' | 'asked' | { losingFiles: readonly UnmergedWorkspace[] }

export type MergeReminderModalData = {
  action: 'done' | 'delete'
  workspaces: readonly UnmergedWorkspace[]
  /** Reads one project's workspaces again after its branch changed; rejects when that fails. */
  recheck: (projectKey: string) => Promise<readonly UnmergedWorkspace[]>
  /** Remote branches of one project whose names match, newest first. */
  searchRemote: (projectKey: string, query: string) => Promise<readonly MergeBase[]>
  settle: (answer: MergeReminderAnswer) => void
}

/** Git allows shell syntax in branch names, and a fetched branch's name is someone else's text; both reach the agent. */
function isPlainBranchName(name: string): boolean {
  return /^\w[\w./@#+-]*$/.test(name)
}

/** The user's pick, else where the project's new workspaces start, else main or master. */
function baseBranch(
  choice: MergeBaseChoice,
  { branches, committedAt = {} }: Pick<RuntimeGitLocalBranches, 'branches' | 'committedAt'>,
  worktreeBaseRef = ''
): string | undefined {
  const configured = [
    worktreeBaseRef.replace(/^refs\/heads\//, ''),
    worktreeBaseRef.replace(/^(refs\/remotes\/)?[^/]+\//, '')
  ]
  return (
    (choice.kind === 'branch' && choice.remote === null && branches.includes(choice.branch)
      ? choice.branch
      : undefined) ??
    configured.find((name) => branches.includes(name)) ??
    ['main', 'master']
      .filter((name) => branches.includes(name))
      .sort((left, right) => (committedAt[right] ?? 0) - (committedAt[left] ?? 0))[0]
  )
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
  const hostId = catalogRemovalHostId({ repos }, worktree) ?? LOCAL_EXECUTION_HOST_ID
  const projectKey = mergeProjectKey(hostId, worktree.repoId)
  const choice = readMergeBaseChoice(projectKey)
  if (choice.kind === 'never') {
    return null
  }
  const repo = findRepoOfTwinSafeWorktree(repos, worktree)
  const local = await listRuntimeGitBranches(context)
  const { current, committedAt = {} } = local
  const branches = local.branches.filter(isPlainBranchName)
  const compare = async (ref: string) =>
    (await getRuntimeGitBranchCompare(context, ref, 'interactive', true)).summary
  const remoteSummary =
    choice.kind === 'branch' && choice.remote !== null ? await compare(mergeBaseRef(choice)) : null
  // A remote branch that is gone leaves the project on its usual one.
  const remotePick = choice.kind === 'branch' && remoteSummary?.status === 'ready' ? choice : null
  const base =
    remotePick?.branch ?? baseBranch(choice, { branches, committedAt }, repo?.worktreeBaseRef)
  if (!base || (!remotePick && current === base)) {
    return null
  }
  const [summary, status] = await Promise.all([
    remotePick && remoteSummary ? remoteSummary : compare(base),
    getRuntimeGitStatus(context, { includeLineStats: false, includeUpstreamStatus: false })
  ])
  if (summary.status !== 'ready') {
    throw new Error(summary.errorMessage ?? `Could not compare with ${base}`)
  }
  const commits = summary.commitsUnapplied ?? summary.commitsAhead ?? 0
  const uncommittedFiles = new Set(status.entries.map((entry) => entry.path)).size
  if (commits === 0 && uncommittedFiles === 0) {
    return null
  }
  return {
    worktreeId: worktree.id,
    hostId,
    project: { key: projectKey, name: repo?.displayName ?? worktree.displayName },
    name: worktree.displayName,
    branch: current,
    base,
    remote: remotePick?.remote ?? null,
    branches: branches
      .filter((name) => name !== current)
      .toSorted((left, right) => (committedAt[right] ?? 0) - (committedAt[left] ?? 0)),
    commits,
    uncommittedFiles,
    session: sessionToAsk(worktree.id, paneKeys)
  }
}

/** Asks about work its base branch lacks before a Done or delete. */
export async function confirmLeavingUnmerged(
  action: MergeReminderModalData['action'],
  worktrees: readonly Worktree[],
  paneKeys: readonly string[] = []
): Promise<'nothing-unmerged' | Exclude<MergeReminderAnswer, 'asked'>> {
  worktrees.forEach(stopWaitingForMerge)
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
  // Fetching a remote branch can take seconds.
  let notice: string | number | undefined
  const slow = setTimeout(() => {
    notice = toast.loading(translate('mergeReminder.checking', 'Checking for unmerged work…'))
  }, 500)
  const workspaces = (await Promise.all(checks)).filter((row) => row !== null)
  clearTimeout(slow)
  if (notice !== undefined) {
    toast.dismiss(notice)
  }
  if (workspaces.length === 0) {
    return 'nothing-unmerged'
  }
  const turns = new Map(worktrees.map((worktree) => [worktree.id, readAgentTurns(worktree)]))
  const answer = await new Promise<MergeReminderAnswer>((settle) => {
    const data: MergeReminderModalData = {
      action,
      workspaces,
      settle,
      recheck: async (projectKey) => {
        const shown = new Set(
          workspaces.filter((row) => row.project.key === projectKey).map((row) => row.worktreeId)
        )
        const rows = await Promise.all(
          worktrees
            .filter((worktree) => shown.has(worktree.id))
            .map((worktree) => readUnmerged(worktree, paneKeys))
        )
        return rows.filter((row) => row !== null)
      },
      searchRemote: async (projectKey, query) => {
        const { repos } = useAppStore.getState()
        const shown = workspaces.find((row) => row.project.key === projectKey)
        const worktree = worktrees.find(({ id }) => id === shown?.worktreeId)
        const context = worktree && resolveDeleteTargetGitContext(worktree, repos)
        if (!context) {
          return []
        }
        const { refDetails = [] } = await searchRuntimeRemoteBranches(
          context,
          worktree.repoId,
          query
        )
        return refDetails.flatMap(({ refName, localBranchName: branch }) => {
          const name = refName.replace(/^refs\/remotes\//, '')
          const remote = name.slice(0, -branch.length - 1)
          return name === `${remote}/${branch}` && isPlainBranchName(name)
            ? [{ remote, branch }]
            : []
        })
      }
    }
    useAppStore.getState().openModal('merge-reminder', data)
  })
  if (answer !== 'asked') {
    return answer
  }
  if (action === 'delete') {
    return 'cancelled'
  }
  const merged = await Promise.all(
    worktrees.map((worktree) =>
      mergedAfterAsking(
        worktree,
        turns.get(worktree.id) ?? new Map(),
        async () => (await readUnmerged(worktree, paneKeys)) === null
      )
    )
  )
  if (merged.includes(false)) {
    return 'cancelled'
  }
  toast.success(translate('mergeReminder.closed', 'Merged, so the thread is marked done'))
  return { losingFiles: [] }
}

export function mergeRequestPrompt({
  branch,
  base,
  remote,
  uncommittedFiles
}: Pick<UnmergedWorkspace, 'branch' | 'base' | 'remote' | 'uncommittedFiles'>): string {
  const source =
    branch && isPlainBranchName(branch) ? `branch ${branch}` : 'the commit checked out here'
  return `${uncommittedFiles > 0 ? 'Commit the uncommitted work in this workspace, then merge' : 'Merge'} ${source} into ${base}${remote === null ? '' : ` on the remote ${remote}, the way this project updates it`}. Tell me when ${base} has it, or what is blocking the merge.`
}
