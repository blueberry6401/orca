import { useEffect, useEffectEvent, useState, type JSX } from 'react'
import { BellOff, Check, ChevronDown } from 'lucide-react'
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
import { useTranslate } from '@/i18n/use-translate'
import type { MergeBaseChoice } from './merge-base-choice'

export function MergeBasePicker({
  base,
  branches,
  searchRemote,
  disabled,
  onChoose
}: {
  /** Null while the project is never checked. */
  base: string | null
  branches: readonly string[]
  searchRemote: (query: string) => Promise<readonly string[]>
  disabled: boolean
  onChoose: (choice: MergeBaseChoice) => void
}): JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<readonly string[]>([])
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
  const names = [...new Set([...branches, ...(base ? [base] : []), ...remote])]
  const never = t('mergeReminder.never', 'Never ask for this project')
  const label = base ?? t('mergeReminder.neverShort', 'Never ask')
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
          title={label}
          className="min-w-18 shrink justify-between"
        >
          <span className="min-w-0 truncate">{label}</span>
          <ChevronDown className="-ml-0.5 size-3.5 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <Command density="model" defaultValue={base ?? undefined}>
          <CommandInput
            variant="menu"
            value={query}
            onValueChange={setQuery}
            placeholder={t('sourceControl.branchPicker.search', 'Search branches')}
          />
          <CommandList className="max-h-52">
            <CommandEmpty>{t('mergeReminder.noBranch', 'No matching branches')}</CommandEmpty>
            <CommandGroup>
              {names.map((branch) => (
                <CommandItem
                  key={branch}
                  value={branch}
                  title={branch}
                  selection="palette"
                  data-current={branch === base ? 'true' : undefined}
                  onSelect={() => choose({ kind: 'branch', branch })}
                >
                  <span className="min-w-0 flex-1 truncate">{branch}</span>
                  {branch === base ? (
                    <Check className="size-3.5 text-muted-foreground" aria-hidden="true" />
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
