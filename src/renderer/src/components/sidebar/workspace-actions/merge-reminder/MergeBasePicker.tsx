import { useEffect, useEffectEvent, useState, type JSX } from 'react'
import { BellOff, Check, ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TruncatedSidebarLabel } from '@/components/ui/truncated-sidebar-label'
import { useTranslate } from '@/i18n/use-translate'
import { mergeBaseRef, type MergeBase, type MergeBaseChoice } from './merge-base-choice'

function BranchName({ remote, branch }: MergeBase): JSX.Element {
  return (
    <>
      <TruncatedSidebarLabel text={branch} tooltipSide="top" tooltipSideOffset={4} />
      {remote === null ? null : (
        <Badge variant="outline" className="shrink-0">
          {remote}
        </Badge>
      )}
    </>
  )
}

export function MergeBasePicker({
  base,
  branches,
  searchRemote,
  disabled,
  onChoose
}: {
  /** Null while the project is never checked. */
  base: MergeBase | null
  branches: readonly string[]
  searchRemote: (query: string) => Promise<readonly MergeBase[]>
  disabled: boolean
  onChoose: (choice: MergeBaseChoice) => void
}): JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<readonly MergeBase[]>([])
  const search = useEffectEvent(searchRemote)
  useEffect(() => {
    if (!open) {
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      void search(query.trim())
        .then((found) => !stale && setRemote(found))
        .catch((error: unknown) => console.warn('Could not search remote branches:', error))
    }, 150)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [open, query])
  // A remote pick stays in view before the search answers.
  const rows = new Map(
    [
      ...branches.map((branch) => ({ remote: null, branch })),
      ...(base ? [base] : []),
      ...remote
    ].map((row) => [mergeBaseRef(row), row])
  )
  const words = query.toLowerCase().split(/\s+/)
  // Newest first, as both lists arrive; the fuzzy ranking would bury a short name under long ones.
  const shown = [...rows].filter(([, row]) => {
    const name = `${row.remote ?? ''}/${row.branch}`.toLowerCase()
    return words.every((word) => name.includes(word))
  })
  const current = base ? mergeBaseRef(base) : undefined
  const never = t('mergeReminder.never', 'Never ask for this project')
  const label = base?.branch ?? t('mergeReminder.neverShort', 'Never ask')
  const choose = (choice: MergeBaseChoice): void => {
    setOpen(false)
    onChoose(choice)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline-disclosure-field"
          size="sidebar-field"
          disabled={disabled}
          aria-label={t('mergeReminder.pickBranch', 'Branch to check against, {{branch}}', {
            branch: label
          })}
          className="max-w-3/5 min-w-18 shrink-0 justify-between"
        >
          {base ? (
            <BranchName remote={base.remote} branch={base.branch} />
          ) : (
            <span className="min-w-0 truncate">{label}</span>
          )}
          <ChevronDown className="-ml-0.5 size-3.5 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <Command density="model" shouldFilter={false} defaultValue={current}>
          <CommandInput
            variant="menu"
            value={query}
            onValueChange={setQuery}
            placeholder={t('sourceControl.branchPicker.search', 'Search branches')}
          />
          <CommandList className="max-h-52">
            <CommandEmpty>{t('mergeReminder.noBranch', 'No matching branches')}</CommandEmpty>
            <CommandGroup>
              {shown.map(([ref, row]) => (
                <CommandItem
                  key={ref}
                  value={ref}
                  selection="palette"
                  data-current={ref === current ? 'true' : undefined}
                  onSelect={() => choose({ kind: 'branch', ...row })}
                >
                  <BranchName {...row} />
                  {ref === current ? (
                    <Check className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          <div className="border-t p-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => choose({ kind: 'never' })}
            >
              <BellOff className="size-3.5" />
              {never}
            </Button>
          </div>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
