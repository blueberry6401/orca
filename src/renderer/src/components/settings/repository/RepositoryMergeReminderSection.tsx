import { useId, useState } from 'react'
import type { Repo } from '#shared/repository/repo-types'
import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import { translate } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  mergeProjectKey,
  neverRemindsToMerge,
  setNeverRemindsToMerge
} from '@/components/sidebar/workspace-actions/merge-reminder/merge-base-choice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { searchKeywords } from '../search/settings-search-keywords'

export function getRepositoryMergeReminderSearchEntry(t: Translate = translate) {
  return {
    title: t('mergeReminder.settingTitle', 'Merge reminder'),
    description: t(
      'mergeReminder.settingDescription',
      'Asks before you mark a thread done or delete a workspace whose work is not in the branch it was created from. Pick another branch in the reminder itself.'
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
  const [never, setNever] = useState(() => neverRemindsToMerge(projectKey))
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
        value={never ? 'never' : 'automatic'}
        onValueChange={(value) => {
          setNeverRemindsToMerge(projectKey, value === 'never')
          setNever(value === 'never')
        }}
      >
        <SelectTrigger size="sm" className="w-full" aria-labelledby={labelId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="automatic">
            {t('mergeReminder.automatic', 'Automatic (the branch it was created from)')}
          </SelectItem>
          <SelectItem value="never">{t('mergeReminder.neverShort', 'Never ask')}</SelectItem>
        </SelectContent>
      </Select>
    </SearchableSetting>
  )
}
