import type { Worktree } from '#shared/worktree/types'
import type { WorktreeRemovalTarget } from '#shared/worktree/removal/removal'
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
  return runWorktreeDeletesInParallel(
    targets,
    // Only a reminder that showed uncommitted files may discard them without a Force Delete prompt.
    answer === 'confirmed-losing-files' ? { force: true, ...options } : options,
    lineageParentIdentityByIdentity
  )
}
