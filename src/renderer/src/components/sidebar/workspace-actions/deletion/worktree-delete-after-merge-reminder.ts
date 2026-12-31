import type { Worktree } from '#shared/worktree/types'
import type { WorktreeRemovalTarget } from '#shared/worktree/removal/removal'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { catalogRemovalHostId } from '@/lib/workspace/ownership/worktree-operation-route'
import { useAppStore } from '@/store'
import { confirmLeavingUnmerged } from '../merge-reminder/merge-reminder'
import { runWorktreeDeletesInParallel } from './worktree-delete-execution'

type DeleteArgs = Parameters<typeof runWorktreeDeletesInParallel>

/** Every delete a person starts; automatic cleanup and the CLI have nobody to ask. */
export async function runWorktreeDeletesAfterMergeReminder(
  targets: readonly Worktree[],
  options?: DeleteArgs[1],
  lineageParentIdentityByIdentity?: DeleteArgs[2]
): Promise<WorktreeRemovalTarget[]> {
  const answer = await confirmLeavingUnmerged('delete', targets)
  if (answer === 'cancelled') {
    return []
  }
  if (answer === 'nothing-unmerged' || answer.losingFiles.length === 0) {
    return runWorktreeDeletesInParallel(targets, options, lineageParentIdentityByIdentity)
  }
  const { losingFiles } = answer
  const { repos } = useAppStore.getState()
  return runWorktreeDeletesInParallel(
    targets,
    {
      force: true,
      ...options,
      // Only a reminder that showed a workspace's uncommitted files may discard them without a Force Delete prompt.
      mayForce: (target) => {
        const hostId = catalogRemovalHostId({ repos }, target) ?? LOCAL_EXECUTION_HOST_ID
        return (
          losingFiles.some((row) => row.worktreeId === target.id && row.hostId === hostId) ||
          (options?.mayForce?.(target) ?? false)
        )
      }
    },
    lineageParentIdentityByIdentity
  )
}
