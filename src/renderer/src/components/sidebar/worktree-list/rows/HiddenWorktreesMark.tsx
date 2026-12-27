import React, { useState } from 'react'
import { EyeOff } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type {
  GroupHeaderRow,
  HiddenWorktreesNoticeRow
} from '../../../../../../shared/sidebar-list/row-types'
import type { ImportedWorktreeCardActionState } from '../listing/imported-worktrees-card-actions'
import type { NewExternalWorktreesInboxActionState } from '../listing/new-external-worktrees-inbox-actions'
import { stopNestedWorktreeCardBubble } from './header-event-guards'

const LazyImportedWorktreesVisibilityLine = lazyWithRetry(
  () => import('../listing/ImportedWorktreesVisibilityLine'),
  { reloadKey: 'imported-worktrees-visibility-line' }
)

const LazyNewExternalWorktreesInboxLine = lazyWithRetry(
  () => import('../listing/NewExternalWorktreesInboxLine'),
  { reloadKey: 'new-external-worktrees-inbox-line' }
)

export type HiddenWorktreesActions = {
  importedState: ReadonlyMap<string, ImportedWorktreeCardActionState>
  inboxState: ReadonlyMap<string, NewExternalWorktreesInboxActionState>
  onShow: (projectId: string) => void
  onKeepHidden: (projectId: string) => void
  onReview: (repo: Repo) => void
  onSuppress: (projectId: string) => void
}

function hiddenCountOf(notice: HiddenWorktreesNoticeRow): number {
  return notice.type === 'new-external-worktrees-inbox'
    ? notice.inboxWorktrees.length
    : notice.hiddenWorktrees.length
}

/** Compact tree: a project's hidden-worktree lines as one small count, with the lines behind a click. */
export function HiddenWorktreesMark({
  row,
  label,
  actions
}: {
  row: GroupHeaderRow
  label: string
  actions: HiddenWorktreesActions
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const notices = row.hiddenWorktreeNotices ?? []
  const count = notices.reduce((total, notice) => total + hiddenCountOf(notice), 0)
  if (count === 0) {
    return null
  }
  const noun = t(
    'auto.components.sidebar.NewExternalWorktreesInboxLine.hiddenWorktreesNoun',
    'hidden worktrees',
    { count, defaultValue_one: 'hidden worktree' }
  )
  const closeThen = (action: (repo: Repo) => void, repo: Repo) => () => {
    setOpen(false)
    action(repo)
  }
  return (
    // Why the stops: the popover's events bubble here through its portal and would fold or open the row.
    <span
      // Narrow rows show it on hover. Clipped rather than unmounted, so the keyboard can still reach it.
      className="inline-flex shrink-0 can-hover:@max-[300px]/card-body:w-0 can-hover:@max-[300px]/card-body:overflow-hidden can-hover:@max-[300px]/card-body:opacity-0 can-hover:@max-[300px]/card-body:group-hover:w-auto can-hover:@max-[300px]/card-body:group-hover:opacity-100 can-hover:@max-[300px]/card-body:group-hover/project-row:w-auto can-hover:@max-[300px]/card-body:group-hover/project-row:opacity-100 can-hover:@max-[300px]/card-body:has-[:focus-visible]:w-auto can-hover:@max-[300px]/card-body:has-[:focus-visible]:opacity-100 can-hover:@max-[300px]/card-body:has-[button[aria-expanded=true]]:w-auto can-hover:@max-[300px]/card-body:has-[button[aria-expanded=true]]:opacity-100"
      onClick={stopNestedWorktreeCardBubble}
      onDoubleClick={stopNestedWorktreeCardBubble}
      onPointerDown={stopNestedWorktreeCardBubble}
      onKeyDown={stopNestedWorktreeCardBubble}
      onContextMenu={stopNestedWorktreeCardBubble}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            title={`${count} ${noun}`}
            aria-label={t(
              'auto.components.sidebar.NewExternalWorktreesInboxLine.reviewHiddenWorktrees',
              'Review {{count}} hidden worktrees in {{scope}}',
              {
                count,
                scope: label,
                defaultValue_one: 'Review {{count}} hidden worktree in {{scope}}'
              }
            )}
            className="h-5 gap-0.5 rounded-[4px] px-1 text-3xs font-normal text-muted-foreground tabular-nums opacity-70 hover:opacity-100 has-[>svg]:px-1 aria-expanded:opacity-100"
          >
            <EyeOff className="size-3" aria-hidden="true" />
            {count}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" scrollable className="w-72 p-1">
          <React.Suspense fallback={null}>
            {notices.map((notice) => {
              const key = notice.repo.id
              if (notice.type === 'new-external-worktrees-inbox') {
                const state = actions.inboxState.get(key)
                return (
                  <LazyNewExternalWorktreesInboxLine
                    key={notice.key}
                    className="m-0"
                    repoDisplayName={notice.repo.displayName}
                    hostContextLabel={notice.hostContextLabel}
                    hostContextHostId={notice.hostContextHostId}
                    inboxCount={notice.inboxWorktrees.length}
                    pending={state?.pending ?? false}
                    error={state?.error ?? null}
                    onReview={closeThen(actions.onReview, notice.repo)}
                    onSuppress={closeThen(() => actions.onSuppress(notice.repo.id), notice.repo)}
                  />
                )
              }
              const state = actions.importedState.get(key)
              return (
                <LazyImportedWorktreesVisibilityLine
                  key={notice.key}
                  className="m-0"
                  defaultExpanded
                  repoDisplayName={notice.repo.displayName}
                  hostContextLabel={notice.hostContextLabel}
                  hostContextHostId={notice.hostContextHostId}
                  hiddenWorktrees={notice.hiddenWorktrees}
                  pending={state?.pending ?? false}
                  error={state?.error ?? null}
                  onShow={() => actions.onShow(notice.repo.id)}
                  onKeepHidden={
                    state?.forceVisible !== true
                      ? () => actions.onKeepHidden(notice.repo.id)
                      : undefined
                  }
                />
              )
            })}
          </React.Suspense>
        </PopoverContent>
      </Popover>
    </span>
  )
}
