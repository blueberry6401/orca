import type { LineageRowGuides } from '../../worktree-list/listing/lineage-row-projection'
import { getTreeProjectRailLeft, TREE_RAIL_END_WIDTH } from '../../worktree-list/rows/indentation'
import type { ThreadListRow } from './unified-thread-rows'

/** Compact tree: every row is one 28px line with 2px under it. */
export const THREAD_TREE_ROW_HEIGHT_PX = 30
/** Compact tree: the space above a project. */
export const THREAD_TREE_GAP_PX = 4

export type ThreadTreeSlots = {
  /** Each row's piece of its project's line, which turns into the last row. */
  guides: ReadonlyMap<string, LineageRowGuides>
  /** Projects with nothing to fold. */
  bare: ReadonlySet<string>
}

export function threadTreeSlots(rows: readonly ThreadListRow[]): ThreadTreeSlots {
  const guides = new Map<string, LineageRowGuides>()
  const bare = new Set<string>()
  let railX: number | null = null
  rows.forEach((row, index) => {
    const next = rows[index + 1]
    const last = !next || next.kind === 'gap' || next.kind === 'header'
    if (row.kind === 'header') {
      railX = getTreeProjectRailLeft(row.depth)
      // A project group's own projects follow it, one level deeper.
      const nested = rows[index + 2]
      if (last && !row.folded && !(nested?.kind === 'header' && nested.depth > row.depth)) {
        bare.add(row.key)
      }
    } else if (row.kind !== 'gap' && railX !== null) {
      guides.set(row.key, {
        rails: last ? null : { x: railX, next: null },
        branch: last ? { x: railX, to: railX + TREE_RAIL_END_WIDTH, last: true } : null,
        stem: null
      })
    }
  })
  return { guides, bare }
}
