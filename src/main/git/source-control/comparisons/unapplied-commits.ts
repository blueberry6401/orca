import { GIT_FETCH_SKIP_AUTO_MAINTENANCE_CONFIG_ARGS } from '#shared/git/fetch/git-fetch-auto-maintenance'
import { isSafeGitRefName } from '#shared/git/status/git-status-upstream-ref'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import {
  gitOptionsForWorktree,
  type GitRuntimeOptions
} from '../../command-runner/git-runtime-options'

const REMOTE_PREFIX = 'refs/remotes/'
const FETCH_TIMEOUT_MS = 5_000
const MAX_EARLIER_TIPS = 10

async function gitLines(
  worktreePath: string,
  args: string[],
  options: GitRuntimeOptions
): Promise<string[]> {
  const { stdout } = await gitExecFileAsync(args, gitOptionsForWorktree(worktreePath, options))
  return stdout.split(/\r?\n/).filter(Boolean)
}

/** Fetches one remote branch by name, since a clone's refspecs can leave it out. Offline, the last fetch stands. */
export async function refreshRemoteBase(
  worktreePath: string,
  baseRef: string,
  options: GitRuntimeOptions
): Promise<void> {
  if (!baseRef.startsWith(REMOTE_PREFIX) || !isSafeGitRefName(baseRef)) {
    return
  }
  try {
    const name = baseRef.slice(REMOTE_PREFIX.length)
    const remote = (await gitLines(worktreePath, ['remote'], options))
      .filter((candidate) => name.startsWith(`${candidate}/`))
      .sort((left, right) => right.length - left.length)[0]
    if (!remote) {
      return
    }
    await gitExecFileAsync(
      [
        ...GIT_FETCH_SKIP_AUTO_MAINTENANCE_CONFIG_ARGS,
        'fetch',
        '--no-tags',
        '--no-recurse-submodules',
        remote,
        `+refs/heads/${name.slice(remote.length + 1)}:${baseRef}`
      ],
      {
        ...gitOptionsForWorktree(worktreePath, options),
        useConfiguredSshCommandForNetwork: true,
        timeout: FETCH_TIMEOUT_MS
      }
    )
  } catch (error) {
    console.warn(`Could not fetch ${baseRef} before comparing:`, error)
  }
}

/**
 * Commits whose changes the base never held, under any commit id. A remote branch that is rebuilt on
 * each release rewrites what it took in, so its earlier tips count too.
 */
export async function countUnappliedCommits(
  worktreePath: string,
  { baseRef, baseOid, headOid }: { baseRef: string; baseOid: string; headOid: string },
  options: GitRuntimeOptions
): Promise<number> {
  const missingFrom = (tip: string) =>
    gitLines(
      worktreePath,
      ['rev-list', '--cherry-pick', '--right-only', `${tip}...${headOid}`],
      options
    )
  let missing = await missingFrom(baseOid)
  if (missing.length === 0 || !baseRef.startsWith(REMOTE_PREFIX)) {
    return missing.length
  }
  const tips = await gitLines(
    worktreePath,
    ['log', '-g', '--format=%H', `--max-count=${MAX_EARLIER_TIPS}`, baseRef, '--'],
    options
  ).catch(() => [])
  for (const tip of new Set(tips)) {
    if (missing.length === 0) {
      break
    }
    if (tip !== baseOid) {
      const alsoMissing = new Set(await missingFrom(tip))
      missing = missing.filter((oid) => alsoMissing.has(oid))
    }
  }
  return missing.length
}
