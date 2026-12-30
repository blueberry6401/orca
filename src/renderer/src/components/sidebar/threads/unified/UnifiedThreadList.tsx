import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode
} from 'react'
import { createPortal } from 'react-dom'
import { VirtualizedList } from '@/components/ui/virtualized-list'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { openHeaderCreateComposer } from '@/lib/workspace/creation/header-create-workspace-target'
import { selectWorktreeCreationSurfaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import { useShallow } from '@/store/shallow'
import {
  useAppStoreFields,
  useAppStoreFieldsWhen,
  useAppStoreKey
} from '@/store/use-app-store-keys'
import {
  AppStateViewContext,
  createPausedAppStateView,
  type AppStateView
} from '@/store/retained-views/app-state-view'
import { selectDrawsWorktreeCardTree } from '@/store/appearance/worktree-card-style'
import { selectWorkspaceListOpen } from '@/components/app-rail/app-rail-layout'
import {
  getWorktreeExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '#shared/execution-host/execution-host'
import { isThreadHomeWorktree } from '#shared/folder-workspaces/thread-home-worktree'
import { getWorktreeHostIdentity } from '#shared/worktree/host-qualified-identity'
import { unifiedSidebarView, type UnifiedSidebarView } from '#shared/settings/unified-sidebar-view'
import {
  handleOpenRepoSettings,
  handleOpenWorktreeVisibility,
  handleRemoveProject
} from '../../worktree-list/rows/project-header-commands'
import { ProjectsCollapseAllButton } from '../../worktree-list/controls/ProjectsCollapseAllButton'
import { getWorktreeCardSurfaceInset } from '../../worktree-list/rows/indentation'
import { LineageGuides } from '../../worktree-list/rows/lineage-guides'
import { PendingWorktreeRow } from '../../worktree-list/rows/PendingWorktreeRow'
import HiddenProjectsSection from '../../hidden-projects/HiddenProjectsSection'
import { SidebarWorktreeListDialogs } from '../../worktree-list/rows/ProjectGroupDialogs'
import { useProjectGroupDialogs } from '../../worktree-list/rows/use-project-group-dialogs'
import { useRepoHeaderProjectActions } from '../../worktree-list/viewport/use-repo-header-project-actions'
import { SidebarLoadingStatus } from '../../SidebarLoadingStatus'
import { finishCustomSnooze } from '../snooze/custom-snooze-request'
import { CustomSnoozeDialogHost } from '../snooze/CustomSnoozeDialog'
import { useAdvanceAfterSnooze } from '../snooze/use-advance-after-snooze'
import { THREAD_TREE_GAP_PX, THREAD_TREE_ROW_HEIGHT_PX, threadTreeSlots } from './thread-tree-rows'
import { ThreadListMotion } from './ThreadListMotion'
import { UnifiedThreadGroupHeader } from './UnifiedThreadGroupHeader'
import { UnifiedThreadRow } from './UnifiedThreadRow'
import { ThreadListMoreLine, ThreadListWorkspaceRow } from './UnifiedThreadListLines'
import {
  splitSectionRows,
  workspaceRowKey,
  type ThreadListHeader,
  type ThreadListRow
} from './unified-thread-rows'
import { useUnifiedThreadActions, type UnifiedThreadActions } from './unified-threads-store'
import { threadTitleWraps, useListedThreads } from './use-listed-threads'
import { useThreadListCollapse } from './use-thread-list-collapse'
import { useThreadListReveal } from './use-thread-list-reveal'
import { useThreadListRows } from './use-thread-list-rows'
import { useThreadFocus, useThreadListShortcuts } from './use-thread-list-shortcuts'
import { useThreadsViewTelemetry } from './use-threads-view-telemetry'
import { useVisibleThreadReviews } from './use-visible-thread-reviews'

const HEADING_HEIGHT_PX = 30
const LINE_HEIGHT_PX = {
  gap: 8,
  more: 28,
  pending: 38,
  header: HEADING_HEIGHT_PX,
  workspace: HEADING_HEIGHT_PX
}
const SCROLLER_CLASS_NAME =
  'worktree-sidebar-scrollbar min-h-0 overflow-x-hidden overflow-y-auto pl-1'
// oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: React passes custom properties through.
const TREE_TITLE_CENTER = { '--worktree-lineage-title-center': '14px' } as CSSProperties
const rowKey = (row: ThreadListRow) => row.key
const noInboxActions = new Map<string, never>()
const nothing = () => {}

export default function UnifiedThreadList({
  visible = true,
  collapseTarget,
  onRevealReady
}: {
  /** Where the section's heading takes the collapse-all button. */
  collapseTarget?: HTMLElement | null
  visible?: boolean
  onRevealReady?: () => void
}): React.JSX.Element | null {
  const [paused] = useState(createPausedAppStateView)
  // Keep scroll and dialogs mounted. A reveal must still be able to unfold Projects.
  const revealing = useAppStoreFieldsWhen(
    !visible,
    ['pendingRevealWorktree', 'pendingRevealSidebarRow'],
    (state) => Boolean(state.pendingRevealWorktree || state.pendingRevealSidebarRow),
    false
  )
  const listOpen = useAppStoreFields(
    ['activeView', 'appRailIntroStage', 'settings', 'sidebarOpen'],
    selectWorkspaceListOpen
  )
  const actions = useUnifiedThreadActions()
  const view = useAppStoreKey('settings', useShallow(unifiedSidebarView))
  const drawn = visible || revealing
  return actions && view ? (
    // Folded, the list still answers "Reveal current" and the number keys, so only its rows pause.
    <AppStateViewContext.Provider value={drawn || listOpen ? null : paused}>
      <Threads
        actions={actions}
        visible={visible}
        rowsView={drawn ? null : paused}
        view={view}
        collapseTarget={collapseTarget}
        onRevealReady={onRevealReady}
      />
    </AppStateViewContext.Provider>
  ) : (
    <SidebarLoadingStatus section="workspaces" />
  )
}

/** Hidden rows keep their last drawing. */
const DrawnRows = memo(
  function DrawnRows({ view, children }: { view: AppStateView | null; children: ReactNode }) {
    return <AppStateViewContext.Provider value={view}>{children}</AppStateViewContext.Provider>
  },
  (previous, next) => next.view !== null && previous.view === next.view
)

const rowHeightEstimate =
  ({ projectName, workspaceName, threadGroupBy }: UnifiedSidebarView, tree: boolean) =>
  (row: ThreadListRow): number => {
    if (tree && row.kind !== 'pending') {
      return row.kind === 'gap' ? THREAD_TREE_GAP_PX : THREAD_TREE_ROW_HEIGHT_PX
    }
    if (row.kind !== 'thread') {
      return LINE_HEIGHT_PX[row.kind]
    }
    const { worktree, repo } = row.thread
    const above = projectName && (threadGroupBy !== 'repo' || row.archived || row.snoozed)
    const below =
      (workspaceName && !isThreadHomeWorktree(worktree)) ||
      getWorktreeExecutionHostId(worktree, repo ?? undefined) !== LOCAL_EXECUTION_HOST_ID
    // With no place under the title, the marks move up beside it.
    const marksBesideTitle = above && !below
    const height = marksBesideTitle ? 64 : above ? 84 : 60
    return height + (threadTitleWraps(row.thread, above && !marksBesideTitle) ? 20 : 0)
  }

// oxlint-disable-next-line max-lines-per-function -- one virtualized list whose rows, reveal and shortcuts share an order.
function Threads({
  visible,
  rowsView,
  actions,
  view,
  collapseTarget,
  onRevealReady
}: ComponentProps<typeof UnifiedThreadList> & {
  rowsView: AppStateView | null
  actions: UnifiedThreadActions
  view: UnifiedSidebarView
}): React.JSX.Element {
  const t = useTranslate()
  const profile = useAppStoreKey('activeOrcaProfileId')
  useLayoutEffect(() => () => finishCustomSnooze(null), [profile])
  const byProject = view.threadGroupBy === 'repo'
  const treeCards = useAppStoreFields(
    ['settings', 'worktreeCardsIntroChoice'],
    selectDrawsWorktreeCardTree
  )
  const tree = view.compactTree ?? treeCards
  const estimateRowHeightPx = useMemo(() => rowHeightEstimate(view, tree), [view, tree])
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  useThreadsViewTelemetry(visible && !view.workspaces ? scroller : null)
  const [snoozedScroller, setSnoozedScroller] = useState<HTMLDivElement | null>(null)
  const [doneScroller, setDoneScroller] = useState<HTMLDivElement | null>(null)
  const list = useListedThreads(view.threadGroupBy, view.projectName)
  const { repos, projectGroups, repoMap, repoOf, namesHomeHosts, currentWorkspace } = list
  const { rows, build, folded, frontKey, toggleMore } = useThreadListRows(list, view)
  const { listed, sections } = useMemo(() => {
    const { listed, snoozed, done } = splitSectionRows(rows)
    const section = ([heading, ...threads]: ThreadListRow[], all: ThreadListRow[]) =>
      heading && { heading, threads, rows: all }
    return { listed, sections: { snoozed: section(snoozed, snoozed), done: section(done, done) } }
  }, [rows])
  const treeSlots = useMemo(
    () => (tree && byProject ? threadTreeSlots(listed) : null),
    [tree, byProject, listed]
  )
  const settings = useAppStoreKey(
    'settings',
    useShallow((value) => ({
      worktreeVisibilityDefaults: value?.worktreeVisibilityDefaults
    }))
  )
  const groupDialogs = useProjectGroupDialogs({ repos, repoMap, projectGroups })
  const projectActions = useRepoHeaderProjectActions(
    {
      handleOpenRepoSettings,
      handleOpenWorktreeVisibility,
      handleCreateGroupFromRepo: groupDialogs.handleCreateGroupFromRepo,
      handleMoveProjectToGroup: groupDialogs.handleMoveProjectToGroup,
      handleRemoveProjectFromGroup: groupDialogs.handleRemoveProjectFromGroup,
      handleRemoveProject,
      handleCreateForRepo: openHeaderCreateComposer
    },
    settings
  )
  const headings = useMemo(
    () =>
      new Set(listed.flatMap((row) => (row.kind === 'header' && row.depth === 0 ? [row.key] : []))),
    [listed]
  )
  const collapse = useThreadListCollapse(rows, build)
  const { revealedKey, mountedKey } = useThreadListReveal({
    visibleRows: rows,
    build,
    groupBy: view.threadGroupBy,
    folded,
    frontKey,
    scroller,
    snoozedScroller,
    doneScroller,
    list
  })
  // Only a list that is listening may take a reveal asked for before it loaded.
  useEffect(() => onRevealReady?.(), [onRevealReady])
  // The start page or a workspace being created takes the mark from the row behind it.
  const startCoversWorkspace = useAppStoreFields(
    ['activeView', 'activePendingCreationId', 'pendingWorktreeCreations', 'startPages'],
    selectWorktreeCreationSurfaceShown
  )
  const marksCurrent =
    useAppStoreKey('activeView', (activeView) => activeView === 'terminal') && !startCoversWorkspace
  const steppable = useMemo(
    () =>
      rows.flatMap((row) =>
        row.kind === 'thread' && !row.archived && !row.snoozed && !row.thread.saved
          ? [row.thread]
          : []
      ),
    [rows]
  )
  useThreadListShortcuts({
    scroller,
    threads: steppable,
    selectedKey: frontKey,
    open: actions.open
  })
  const rowActions = useThreadFocus(
    rows,
    useAdvanceAfterSnooze(actions, steppable, marksCurrent ? frontKey : undefined)
  )
  // Lanes need each review's state even when the rows do not show it.
  const byReview = view.threadGroupBy === 'pr-status'
  useVisibleThreadReviews(
    scroller,
    snoozedScroller,
    doneScroller,
    visible && (view.reviews || byReview) ? rows : null
  )
  const renderLine = (row: Exclude<ThreadListRow, ThreadListHeader>): React.ReactNode => {
    const onRail = treeSlots?.guides.has(row.key) === true
    switch (row.kind) {
      case 'gap':
        return <div className={tree ? 'h-1' : 'h-2'} />
      case 'more':
        return (
          <div className={cn(tree && 'pb-0.5')}>
            <ThreadListMoreLine row={row} tree={onRail} onToggle={() => toggleMore(row.key)} />
          </div>
        )
      case 'pending':
        return (
          <div
            className={cn('pb-1', onRail ? 'pl-5.5' : view.threadGroupBy !== 'none' && 'pl-2.5')}
          >
            <PendingWorktreeRow
              layout="threads"
              creationId={row.creationId}
              repoName={repoMap.get(row.repoId)?.displayName ?? null}
            />
          </div>
        )
      case 'workspace':
        return (
          <ThreadListWorkspaceRow
            worktree={row.worktree}
            repo={repoOf(row.worktree)}
            namesHomeHosts={namesHomeHosts}
            selected={marksCurrent && row.worktree === currentWorkspace}
            revealed={row.key === revealedKey}
            ungrouped={!byProject}
            tree={onRail}
          />
        )
      case 'thread':
        return (
          <UnifiedThreadRow
            thread={row.thread}
            archived={row.archived}
            snoozed={row.snoozed}
            namesHomeHosts={namesHomeHosts}
            actions={rowActions}
            selected={row.key === frontKey && marksCurrent}
            revealed={row.key === revealedKey}
            tree={tree}
            view={view}
          />
        )
    }
  }
  const renderRow = (row: ThreadListRow): React.ReactNode => {
    const guides = treeSlots?.guides.get(row.key)
    return row.kind === 'header' ? (
      <UnifiedThreadGroupHeader
        key={row.key}
        row={row}
        projectGroups={projectGroups}
        projectActions={projectActions}
        groupDialogs={groupDialogs}
        bare={treeSlots?.bare.has(row.key)}
        onToggleAll={collapse.toggle}
      />
    ) : (
      <div
        key={row.key}
        data-thread-list-row={row.key}
        data-thread-workspace-identity={
          row.kind === 'thread'
            ? getWorktreeHostIdentity(row.thread.worktree)
            : row.kind === 'workspace'
              ? getWorktreeHostIdentity(row.worktree)
              : undefined
        }
        data-review-worktree={
          byReview && row.kind === 'thread' ? row.thread.worktree.id : undefined
        }
        className={guides && 'relative'}
        style={{
          paddingLeft: getWorktreeCardSurfaceInset({ isGrouped: true, groupDepth: row.depth }),
          ...(guides ? TREE_TITLE_CENTER : undefined)
        }}
      >
        {guides ? <LineageGuides guides={guides} before={0} hidden={false} /> : null}
        {renderLine(row)}
      </div>
    )
  }
  const renderRows = (
    shown: readonly ThreadListRow[],
    scrollElement: HTMLDivElement | null
  ): React.ReactNode => (
    <VirtualizedList
      rows={shown}
      getRowKey={rowKey}
      activeRowKey={
        mountedKey ?? frontKey ?? (currentWorkspace && workspaceRowKey(currentWorkspace))
      }
      revealActiveRowOnKeyChangeOnly
      scrollElement={scrollElement}
      estimateRowHeightPx={estimateRowHeightPx}
      stickyRowKeys={headings}
      stickyRowHeightPx={HEADING_HEIGHT_PX}
      renderRow={renderRow}
    />
  )
  const motionSnoozes = sections.snoozed?.threads.length
    ? list.snoozed.rows()
    : list.snoozed.visible
  const renderSection = (
    section: (typeof sections)['done'] | undefined,
    scrollElement: HTMLDivElement | null,
    ref: (element: HTMLDivElement | null) => void,
    hook: Record<`data-${string}`, string>
  ): React.ReactNode =>
    section ? (
      // Its heading and rows are rows of the grid; focus and tests still find the section.
      <div className="contents" {...hook}>
        <div className="pl-1">{renderRow(section.heading)}</div>
        <div
          ref={ref}
          data-thread-workspaces=""
          className={cn(SCROLLER_CLASS_NAME, section.threads.length > 0 && 'pb-2')}
        >
          <ThreadListMotion
            scroller={scrollElement}
            rows={section.rows}
            active={list.active}
            snoozed={motionSnoozes}
            archived={list.archived}
          >
            {renderRows(section.threads, scrollElement)}
          </ThreadListMotion>
        </div>
      </div>
    ) : null
  return (
    <>
      <CustomSnoozeDialogHost />
      {collapseTarget && collapse.toggle
        ? createPortal(
            <ProjectsCollapseAllButton
              allCollapsed={collapse.allCollapsed}
              onToggle={collapse.toggle}
            />,
            collapseTarget
          )
        : null}
      <SidebarWorktreeListDialogs
        dialogs={groupDialogs}
        repos={repos}
        suppressExternalWorktreeInboxRepoKey={null}
        setSuppressExternalWorktreeInboxRepoKey={nothing}
        newExternalWorktreeInboxActionState={noInboxActions}
        onConfirmSuppressExternalWorktreeInbox={nothing}
        onOpenWorktreeVisibility={handleOpenWorktreeVisibility}
      />
      <DrawnRows view={rowsView}>
        <div
          ref={setScroller}
          data-unified-thread-list=""
          data-thread-workspaces=""
          // A row focused by key stops under the pinned heading.
          className={cn(SCROLLER_CLASS_NAME, 'flex-1 scroll-pt-7.5 pb-2')}
        >
          <ThreadListMotion
            scroller={scroller}
            rows={listed}
            active={list.active}
            snoozed={motionSnoozes}
            archived={list.archived}
          >
            {rows.length === 0 ? (
              <p className="py-1.5 pr-4 pl-3 text-[11px] text-muted-foreground">
                {t('threads.none', 'No threads yet. Start an agent in a workspace to see it here.')}
              </p>
            ) : null}
            {renderRows(listed, scroller)}
          </ThreadListMotion>
          <HiddenProjectsSection />
        </div>
        {sections.snoozed || sections.done ? (
          // Each open section gets its share of the height, and what one leaves goes to the other.
          <div className="grid max-h-1/2 shrink-0 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,auto)_auto_minmax(0,auto)] border-t border-worktree-sidebar-section-divider pt-1">
            {renderSection(sections.snoozed, snoozedScroller, setSnoozedScroller, {
              'data-thread-list-snoozed': ''
            })}
            {renderSection(sections.done, doneScroller, setDoneScroller, {
              'data-thread-list-done': ''
            })}
          </div>
        ) : null}
      </DrawnRows>
    </>
  )
}
