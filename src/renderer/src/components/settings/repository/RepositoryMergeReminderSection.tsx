import { useId, useState } from 'react'
import type { Repo } from '#shared/repository/repo-types'
import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  mergeProjectKey,
  readMergeBaseChoice,
  saveMergeBaseChoice
} from '@/components/sidebar/workspace-actions/merge-reminder/merge-base-choice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { searchKeywords } from '../search/settings-search-keywords'

export function getRepositoryMergeReminderSearchEntry(t: Translate = translate) {
  return {
    title: t('mergeReminder.settingTitle', 'Merge reminder'),
    description: t(
      'mergeReminder.settingDescription',
      'Asks before you mark a thread done or delete a workspace whose work is not in this branch. Pick another branch in the reminder itself.'
    ),
    keywords: searchKeywords([['mergeReminder.settingKeywords', 'merge remind main master']], t)
  }
}

export function RepositoryMergeReminderSection({
  repo,
  forceVisible = false
}: {
  repo: Repo
  forceVisible?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const labelId = useId()
  const entry = getRepositoryMergeReminderSearchEntry(t)
  const projectKey = mergeProjectKey(getRepoExecutionHostId(repo), repo.id)
  const [choice, setChoice] = useState(() => readMergeBaseChoice(projectKey))
  const [picked] = useState(choice)
  return (
    <SearchableSetting
      {...entry}
      keywords={[repo.displayName, ...entry.keywords]}
      className="space-y-3 py-3"
      forceVisible={forceVisible}
    >
      <div className="min-w-0 space-y-1">
        <div id={labelId} className="text-sm font-semibold">
          {entry.title}
        </div>
        <p className="text-xs text-muted-foreground">{entry.description}</p>
      </div>
      <Select
        value={choice.kind}
        onValueChange={(kind) => {
          const next =
            kind === 'branch' && picked.kind === 'branch'
              ? picked
              : kind === 'never'
                ? { kind: 'never' as const }
                : { kind: 'automatic' as const }
          saveMergeBaseChoice(projectKey, next)
          setChoice(next)
        }}
      >
        <SelectTrigger size="sm" className="w-full" aria-labelledby={labelId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="automatic">
            {t('mergeReminder.automatic', 'Automatic (default branch, main or master)')}
          </SelectItem>
          {picked.kind === 'branch' ? (
            <SelectItem value="branch">{picked.branch}</SelectItem>
          ) : null}
          <SelectItem value="never">{t('mergeReminder.neverShort', 'Never ask')}</SelectItem>
        </SelectContent>
      </Select>
    </SearchableSetting>
  )
}
