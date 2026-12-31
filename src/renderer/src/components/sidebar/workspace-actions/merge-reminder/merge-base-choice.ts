import type { ExecutionHostId } from '#shared/execution-host/execution-host'

/** A branch here, or one on a remote. */
export type MergeBase = { remote: string | null; branch: string }

export type MergeBaseChoice = ({ kind: 'branch' } & MergeBase) | { kind: 'never' }

const STORAGE_KEY = 'orca:merge-reminder-bases'

/** Until restart, so each workspace goes back to the branch it was created from. */
const picks = new Map<string, MergeBase>()

export function mergeProjectKey(hostId: ExecutionHostId, repoId: string): string {
  return `${hostId}|${repoId}`
}

function readAll(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? { ...saved } : {}
  } catch {
    return {}
  }
}

export function neverRemindsToMerge(projectKey: string): boolean {
  return readAll()[projectKey] === false
}

export function setNeverRemindsToMerge(projectKey: string, never: boolean): void {
  const { [projectKey]: _previous, ...others } = readAll()
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(never ? { ...others, [projectKey]: false } : others)
  )
}

export function pickedMergeBase(hostId: ExecutionHostId, worktreeId: string): MergeBase | null {
  return picks.get(`${hostId}|${worktreeId}`) ?? null
}

export function pickMergeBase(
  { hostId, worktreeId }: { hostId: ExecutionHostId; worktreeId: string },
  { remote, branch }: MergeBase
): void {
  picks.set(`${hostId}|${worktreeId}`, { remote, branch })
}

export function mergeBaseRef({ remote, branch }: MergeBase): string {
  return remote === null ? branch : `refs/remotes/${remote}/${branch}`
}

/** Reads a saved base; a commit or a tag cannot take in work, so neither is one. */
export function parseMergeBase(
  ref: string | null | undefined,
  localBranches: readonly string[]
): MergeBase | null {
  const name = ref?.trim().replace(/^refs\/heads\//, '') ?? ''
  if (localBranches.includes(name)) {
    return { remote: null, branch: name }
  }
  const [, remote, branch] = /^(?:refs\/remotes\/)?([^/]+)\/(.+)$/.exec(name) ?? []
  return remote && branch && remote !== 'refs' ? { remote, branch } : null
}
