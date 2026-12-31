import type { ExecutionHostId } from '#shared/execution-host/execution-host'

/** What a project's work is checked against: its usual branch, one the user picked, or nothing. */
export type MergeBaseChoice =
  | { kind: 'automatic' }
  | { kind: 'branch'; branch: string }
  | { kind: 'never' }

const STORAGE_KEY = 'orca:merge-reminder-bases'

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

export function readMergeBaseChoice(projectKey: string): MergeBaseChoice {
  const saved = readAll()[projectKey]
  if (saved === false) {
    return { kind: 'never' }
  }
  return typeof saved === 'string' ? { kind: 'branch', branch: saved } : { kind: 'automatic' }
}

export function saveMergeBaseChoice(projectKey: string, choice: MergeBaseChoice): void {
  const { [projectKey]: _previous, ...others } = readAll()
  const saved = choice.kind === 'never' ? false : choice.kind === 'branch' ? choice.branch : null
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify(saved === null ? others : { ...others, [projectKey]: saved })
  )
}
