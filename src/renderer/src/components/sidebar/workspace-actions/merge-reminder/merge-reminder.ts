import { toast } from 'sonner'
import { formatAgentTypeLabel } from '#shared/agent-status/presentation/agent-type-label'
import { withTimeout } from '#shared/concurrency/promise-timeout-fallback'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import type { GitBranchCompareSummary } from '#shared/git/diff/git-diff-compare-types'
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
import { getRuntimeRepoBaseRefDefault } from '@/runtime/source-control/references/runtime-repo-client'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { findRepoOfTwinSafeWorktree } from '@/store/repos/repo-host-identity'
import {
  mergeBaseRef,
  mergeProjectKey,
  neverRemindsToMerge,
  parseMergeBase,
  pickedMergeBase,
  type MergeBase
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
  /** Reads these workspaces again after their branch changed; rejects when that fails. */
  recheck: (worktreeIds: readonly string[]) => Promise<readonly UnmergedWorkspace[]>
  /** Remote branches of one project whose names match, newest first. */
  searchRemote: (projectKey: string, query: string) => Promise<readonly MergeBase[]>
  settle: (answer: MergeReminderAnswer) => void
}

/** Git allows shell syntax in branch names, and a fetched branch's name is someone else's text; both reach the agent. */
function isPlainBranchName(name: string): boolean {
  return /^\w[\w./@#+-]*$/.test(name)
}

/** The user's pick, the branch the workspace was created from, then the project's own, as new workspaces use it. */
async function basesToCheck(
  worktree: Worktree,
  hostId: ExecutionHostId,
  current: string | null,
  localBranches: readonly string[]
): Promise<MergeBase[]> {
  const repo = findRepoOfTwinSafeWorktree(useAppStore.getState().repos, worktree)
  const parse = (ref: string | null | undefined) => parseMergeBase(ref, localBranches)
  const projectDefault = await getRuntimeRepoBaseRefDefault(hostId, worktree.repoId)
    .then(({ defaultBaseRef }) => parse(defaultBaseRef))
    .catch(() => null)
  // The default branch itself was created from nothing.
  const ofProject =
    projectDefault?.branch === current ? null : (parse(repo?.worktreeBaseRef) ?? projectDefault)
  return [pickedMergeBase(hostId, worktree.id), parse(worktree.baseRef), ofProject].filter(
    (base): base is MergeBase =>
      base !== null &&
      // A workspace opened on an existing branch records that branch.
      base.branch !== current &&
      isPlainBranchName(base.remote === null ? base.branch : `${base.remote}/${base.branch}`)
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
  if (neverRemindsToMerge(projectKey)) {
    return null
  }
  const repo = findRepoOfTwinSafeWorktree(repos, worktree)
  const local = await listRuntimeGitBranches(context)
  const { current, committedAt = {} } = local
  const branches = local.branches.filter(isPlainBranchName)
  const statusRead = getRuntimeGitStatus(context, {
    includeLineStats: false,
    includeUpstreamStatus: false
  })
  // Awaited after the comparison, which can fail first.
  statusRead.catch(() => undefined)
  const bases = await basesToCheck(worktree, hostId, current, local.branches)
  let checked: { base: MergeBase; summary: GitBranchCompareSummary } | null = null
  for (const base of bases) {
    const { summary } = await getRuntimeGitBranchCompare(
      context,
      mergeBaseRef(base),
      'interactive',
      true
    )
    checked = { base, summary }
    // A branch that is gone leaves the next one.
    if (summary.status !== 'invalid-base') {
      break
    }
  }
  if (!checked) {
    return null
  }
  const { base, summary } = checked
  if (summary.status !== 'ready') {
    throw new Error(summary.errorMessage ?? `Could not compare with ${mergeBaseRef(base)}`)
  }
  const status = await statusRead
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
    base: base.branch,
    remote: base.remote,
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
      recheck: async (worktreeIds) => {
        const rows = await Promise.all(
          worktrees
            .filter((worktree) => worktreeIds.includes(worktree.id))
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
