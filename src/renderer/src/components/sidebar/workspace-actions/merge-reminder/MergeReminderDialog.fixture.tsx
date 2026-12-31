import { defineFixture } from '../../../../component-fixtures/component-fixture'
import type { MergeReminderModalData, UnmergedWorkspace } from './merge-reminder'
import MergeReminderDialog from './MergeReminderDialog'

const fixLogin: UnmergedWorkspace = {
  worktreeId: 'one',
  hostId: 'local',
  project: { key: 'local|shop', name: 'shop' },
  branches: ['develop', 'main', 'new-pricing'],
  name: 'fix-login',
  branch: 'fix-login',
  base: 'main',
  remote: null,
  commits: 3,
  uncommittedFiles: 2,
  session: {
    kind: 'open',
    target: { kind: 'structured-session', sessionId: 'one' },
    label: 'Claude'
  }
}

function dialogFixture(data: Partial<MergeReminderModalData>) {
  return defineFixture({
    width: 640,
    store: {
      activeModal: 'merge-reminder',
      modalData: {
        action: 'done',
        workspaces: [fixLogin],
        settle: () => {},
        recheck: async () => [],
        searchRemote: async () => [{ remote: 'origin', branch: 'release' }],
        ...data
      }
    },
    render: () => (
      <div className="h-[300px] bg-background">
        <MergeReminderDialog />
      </div>
    )
  })
}

export const done = dialogFixture({})
export const uncommittedOnly = dialogFixture({
  workspaces: [{ ...fixLogin, commits: 0, uncommittedFiles: 1 }]
})
export const blocked = dialogFixture({
  workspaces: [{ ...fixLogin, session: { kind: 'blocked' } }]
})
export const deleteSeveral = dialogFixture({
  action: 'delete',
  workspaces: [
    fixLogin,
    {
      ...fixLogin,
      worktreeId: 'two',
      name: 'new-pricing',
      branch: 'new-pricing',
      session: { kind: 'new' }
    }
  ]
})
