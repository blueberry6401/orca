import type { ReactNode } from 'react'
import { cn } from '@/lib/class-names'

/** Compact tree: a thread on one line. Where it is shows only once the sidebar is wide; the hover card always says it. */
export function ThreadTreeLine({
  icon,
  title,
  titleClassName,
  place,
  wslMark,
  marks,
  corner,
  hasControls,
  controlsHeld
}: {
  /** The project's mark, where no heading names the project. */
  icon?: ReactNode
  title: ReactNode
  titleClassName?: string
  place?: string
  /** It can be hovered and clicked itself, so the hover buttons leave it in reach. */
  wslMark?: ReactNode
  marks: ReactNode
  corner: ReactNode
  /** Its hover buttons, wider than the time, cover the marks and take the place's room. */
  hasControls: boolean
  controlsHeld: boolean
}): React.JSX.Element {
  return (
    <div className="@container/thread-title flex h-5 items-center gap-1.5 text-xs text-muted-foreground">
      {icon ? (
        <span aria-hidden className="flex w-4 shrink-0 items-center justify-center">
          {icon}
        </span>
      ) : null}
      <span
        aria-hidden
        className={cn(
          'min-w-0 flex-1 truncate text-[13px] leading-5 text-foreground transition-colors duration-150 ease-out motion-reduce:transition-none',
          titleClassName
        )}
      >
        {title}
      </span>
      {place ? (
        <span
          aria-hidden
          className={cn(
            'max-w-2/5 min-w-0 shrink-0 truncate text-muted-foreground/80 @max-[300px]/thread-title:hidden',
            hasControls &&
              'group-hover/compact-agent-row:hidden group-data-[state=open]/thread-hover:hidden group-has-[[data-activity-thread-control]:focus-visible]/compact-agent-row:hidden',
            controlsHeld && 'hidden'
          )}
        >
          {place}
        </span>
      ) : null}
      {wslMark}
      <span
        className={cn(
          'flex shrink-0 items-center gap-1.5 transition-opacity duration-150 not-has-[>*:not(:empty)]:-ml-1.5',
          hasControls &&
            'group-hover/compact-agent-row:opacity-0 group-data-[state=open]/thread-hover:opacity-0 group-has-[[data-activity-thread-control]:focus-visible]/compact-agent-row:opacity-0',
          // Without an agent icon, the hover buttons would reach the title or the WSL mark.
          hasControls &&
            'group-hover/compact-agent-row:min-w-3.5 group-data-[state=open]/thread-hover:min-w-3.5 group-has-[[data-activity-thread-control]:focus-visible]/compact-agent-row:min-w-3.5',
          controlsHeld && 'min-w-3.5 opacity-0',
          wslMark && 'min-w-3.5'
        )}
      >
        {marks}
      </span>
      {/* Wide enough for most times, so the marks form a column. */}
      <span className="flex min-w-6 shrink-0 justify-end">{corner}</span>
    </div>
  )
}
