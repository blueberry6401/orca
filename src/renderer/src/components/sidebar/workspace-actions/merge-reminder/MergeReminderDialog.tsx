import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError, DialogWarning } from '@/components/ui/dialog-parts'
import { TruncatedSidebarLabel } from '@/components/ui/truncated-sidebar-label'
import { useTranslate } from '@/i18n/use-translate'
import { sendMessageToAgent } from '@/lib/agent-session/messaging/agent-message-send'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { startThread } from '../../threads/start-thread'
import { MergeBasePicker } from './MergeBasePicker'
import { saveMergeBaseChoice, type MergeBase, type MergeBaseChoice } from './merge-base-choice'
import {
  mergeRequestPrompt,
  type MergeReminderModalData,
  type UnmergedWorkspace
} from './merge-reminder'

async function requestMerge(workspace: UnmergedWorkspace): Promise<boolean> {
  const { worktreeId, hostId, session } = workspace
  const prompt = mergeRequestPrompt(workspace)
  try {
    if (session.kind === 'open') {
      const { status } = await sendMessageToAgent({ worktreeId, target: session.target, prompt })
      return status === 'sent'
    }
    return await startThread({ id: worktreeId, hostId }, () => false, {
      inBackground: true,
      launch: { prompt }
    })
  } catch (error) {
    console.warn('Could not ask an agent to merge:', error)
    return false
  }
}

/** `base` is null while the project is never checked. */
type CheckedProject = UnmergedWorkspace['project'] & {
  base: MergeBase | null
  branches: readonly string[]
}

function projectsOf(workspaces: readonly UnmergedWorkspace[]): CheckedProject[] {
  const byKey = new Map<string, CheckedProject>()
  for (const { project, base, remote, branches } of workspaces) {
    byKey.set(project.key, { ...project, base: { remote, branch: base }, branches })
  }
  return [...byKey.values()]
}

export default function MergeReminderDialog(): JSX.Element {
  const t = useTranslate()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: confirmLeavingUnmerged is the only opener of 'merge-reminder'.
  const data = useAppStoreKey('modalData') as MergeReminderModalData
  const { action, settle } = data
  const [workspaces, setWorkspaces] = useState(data.workspaces)
  const [checking, setChecking] = useState(false)
  const [checkFailed, setCheckFailed] = useState(false)
  // From the first reading, so a project keeps its picker once nothing is left in it.
  const [projects, setProjects] = useState(() => projectsOf(data.workspaces))
  const [sending, setSending] = useState(false)
  const [asked, setAsked] = useState<readonly string[]>([])
  const [failed, setFailed] = useState(false)
  const base = [...new Set(workspaces.map((workspace) => workspace.base))].join(' / ')
  const losingFiles = workspaces.filter((workspace) => workspace.uncommittedFiles > 0)
  const busy = sending || checking
  const askable = workspaces.filter(({ session }) => session.kind !== 'blocked')
  const blocked = workspaces.filter(({ session }) => session.kind === 'blocked')
  const startsNew = workspaces.filter(({ session }) => session.kind === 'new')
  const names = (rows: readonly UnmergedWorkspace[]): string =>
    rows.map((workspace) => workspace.name).join(', ')

  const finish = (proceed: boolean): void => {
    appStoreActions.closeModal()
    settle(proceed ? { losingFiles } : 'cancelled')
  }
  const chooseBase = async (projectKey: string, choice: MergeBaseChoice): Promise<void> => {
    saveMergeBaseChoice(projectKey, choice)
    const chosen = choice.kind === 'branch' ? choice : null
    setProjects((rows) =>
      rows.map((row) => (row.key === projectKey ? { ...row, base: chosen } : row))
    )
    setChecking(true)
    setCheckFailed(false)
    const rows = await data.recheck(projectKey).catch((error: unknown) => {
      console.warn('Could not check against the chosen branch:', error)
      return null
    })
    setChecking(false)
    if (!rows) {
      setCheckFailed(true)
      return
    }
    setWorkspaces((shown) => [
      ...shown.filter((workspace) => workspace.project.key !== projectKey),
      ...rows
    ])
  }
  const askAgents = async (): Promise<void> => {
    setSending(true)
    setFailed(false)
    const pending = askable.filter(({ worktreeId }) => !asked.includes(worktreeId))
    const sent = await Promise.all(pending.map(requestMerge))
    setSending(false)
    if (sent.includes(false)) {
      setAsked([...asked, ...pending.filter((_, i) => sent[i]).map((row) => row.worktreeId)])
      setFailed(true)
      return
    }
    appStoreActions.closeModal()
    settle('asked')
    toast.success(
      askable.length > 1
        ? t('mergeReminder.askedSeveral', 'Asked {{count}} agents to merge', {
            count: askable.length
          })
        : askable[0].session.kind === 'open'
          ? t('mergeReminder.asked', 'Asked {{agent}} to merge into {{base}}', {
              agent: askable[0].session.label,
              base: askable[0].base
            })
          : t('mergeReminder.startedNew', 'Started a new session to merge into {{base}}', {
              base: askable[0].base
            }),
      {
        description:
          action === 'done'
            ? t('mergeReminder.thenDone', 'The thread is marked done once it has merged.')
            : t('mergeReminder.thenDelete', 'Nothing was deleted. Delete once it has merged.')
      }
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !sending && finish(false)}>
      <DialogContent size="confirm" scrollable initialFocus="cancel">
        <DialogHeader>
          <DialogTitle>
            {workspaces.length > 0
              ? t('mergeReminder.title', 'Merge into {{base}} first?', { base })
              : t('mergeReminder.nothingLeft', 'Nothing left to merge')}
          </DialogTitle>
          <DialogDescription>
            {workspaces.length > 0
              ? t(
                  'mergeReminder.description',
                  'This work is not in {{base}} yet, so new branches will start without it.',
                  { base }
                )
              : action === 'delete'
                ? t('mergeReminder.canDelete', 'You can delete now.')
                : t('mergeReminder.canDone', 'You can mark the thread done now.')}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1 text-[13px] empty:hidden">
          {workspaces.map((workspace) => (
            <li key={workspace.worktreeId} className="flex items-baseline justify-between gap-3">
              <TruncatedSidebarLabel
                text={workspace.branch ?? workspace.name}
                className="font-medium"
                tooltipSide="top"
                tooltipSideOffset={4}
              />
              <span className="shrink-0 text-muted-foreground">
                {[
                  workspace.commits > 0 &&
                    t('mergeReminder.commits', '{{count}} unmerged commits', {
                      count: workspace.commits,
                      defaultValue_one: '{{count}} unmerged commit'
                    }),
                  workspace.uncommittedFiles > 0 &&
                    t('mergeReminder.files', '{{count}} uncommitted files', {
                      count: workspace.uncommittedFiles,
                      defaultValue_one: '{{count}} uncommitted file'
                    })
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
        {projects.map((project) => (
          <div key={project.key} className="flex min-w-0 items-center gap-2 text-[13px]">
            <span className="min-w-0 truncate text-muted-foreground">
              {t('mergeReminder.checkAgainst', 'Check {{project}} against', {
                project: project.name
              })}
            </span>
            <MergeBasePicker
              base={project.base}
              branches={project.branches}
              searchRemote={(query) => data.searchRemote(project.key, query)}
              disabled={busy}
              onChoose={(choice) => void chooseBase(project.key, choice)}
            />
          </div>
        ))}
        {checkFailed ? (
          <DialogError>
            {t('mergeReminder.checkFailed', 'Could not check against that branch.')}
          </DialogError>
        ) : null}
        {action === 'delete' && losingFiles.length > 0 ? (
          <DialogWarning>
            {t('mergeReminder.filesLost', 'Deleting now loses the uncommitted files.')}
          </DialogWarning>
        ) : null}
        {startsNew.length > 0 ? (
          <p className="text-[13px] text-muted-foreground">
            {t(
              'mergeReminder.startsNew',
              'No session is open in {{names}}, so a new one will do the merge.',
              { names: names(startsNew) }
            )}
          </p>
        ) : null}
        {blocked.length > 0 ? (
          <DialogWarning>
            {t(
              'mergeReminder.blocked',
              'The agent in {{names}} is waiting for you. Answer it before asking it to merge.',
              { names: names(blocked) }
            )}
          </DialogWarning>
        ) : null}
        {failed ? (
          <DialogError>
            {t(
              'mergeReminder.sendFailed',
              'Could not confirm the agent got the request. Check its chat before trying again.'
            )}
          </DialogError>
        ) : null}
        <DialogFooter>
          <DialogCancel disabled={busy} />
          <Button
            size="sm"
            variant={action === 'delete' ? 'destructive' : 'outline'}
            disabled={busy}
            onClick={() => finish(true)}
          >
            {workspaces.length === 0
              ? action === 'delete'
                ? t('common.delete', 'Delete')
                : t('threads.markDone', 'Mark as done')
              : action === 'delete'
                ? t('mergeReminder.deleteAnyway', 'Delete anyway')
                : t('mergeReminder.doneAnyway', 'Mark done anyway')}
          </Button>
          {askable.length > 0 ? (
            <Button size="sm" disabled={busy} onClick={() => void askAgents()}>
              {t('mergeReminder.ask', 'Ask agent to merge')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
