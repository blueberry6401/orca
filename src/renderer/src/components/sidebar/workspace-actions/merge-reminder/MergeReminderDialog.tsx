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
import { useTranslate } from '@/i18n/use-translate'
import { sendMessageToAgent } from '@/lib/agent-session/messaging/agent-message-send'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { startThread } from '../../threads/start-thread'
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

export default function MergeReminderDialog(): JSX.Element {
  const t = useTranslate()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: confirmLeavingUnmerged is the only opener of 'merge-reminder'.
  const { action, workspaces, settle } = useAppStoreKey('modalData') as MergeReminderModalData
  const [sending, setSending] = useState(false)
  const [asked, setAsked] = useState<readonly string[]>([])
  const [failed, setFailed] = useState(false)
  const base = [...new Set(workspaces.map((workspace) => workspace.base))].join(' / ')
  const askable = workspaces.filter(({ session }) => session.kind !== 'blocked')
  const blocked = workspaces.filter(({ session }) => session.kind === 'blocked')
  const startsNew = workspaces.filter(({ session }) => session.kind === 'new')
  const names = (rows: readonly UnmergedWorkspace[]): string =>
    rows.map((workspace) => workspace.name).join(', ')

  const finish = (proceed: boolean): void => {
    appStoreActions.closeModal()
    settle(proceed)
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
    finish(false)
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
            ? t('mergeReminder.thenDone', 'Mark the thread done once it has merged.')
            : t('mergeReminder.thenDelete', 'Nothing was deleted. Delete once it has merged.')
      }
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !sending && finish(false)}>
      <DialogContent size="confirm" scrollable initialFocus="cancel">
        <DialogHeader>
          <DialogTitle>
            {t('mergeReminder.title', 'Merge into {{base}} first?', { base })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'mergeReminder.description',
              'This work is not in {{base}} yet, so new branches will start without it.',
              { base }
            )}
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-1 text-[13px]">
          {workspaces.map((workspace) => (
            <li key={workspace.worktreeId} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate font-medium">
                {workspace.branch ?? workspace.name}
              </span>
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
        {action === 'delete' && workspaces.some((workspace) => workspace.uncommittedFiles > 0) ? (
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
          <DialogCancel disabled={sending} />
          <Button
            size="sm"
            variant={action === 'delete' ? 'destructive' : 'outline'}
            disabled={sending}
            onClick={() => finish(true)}
          >
            {action === 'delete'
              ? t('mergeReminder.deleteAnyway', 'Delete anyway')
              : t('mergeReminder.doneAnyway', 'Mark done anyway')}
          </Button>
          {askable.length > 0 ? (
            <Button size="sm" disabled={sending} onClick={() => void askAgents()}>
              {t('mergeReminder.ask', 'Ask agent to merge')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
