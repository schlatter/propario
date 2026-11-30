/**
 * The order of the comparisons on the start page. Last changed first is the default; by stage
 * either the ones still open (researching, comparing) or the decided ones lead, each group last
 * changed first; or by name. The archive always comes last.
 */
import type { Project, ProjectStatus } from '../db/types'

export const COMPARISON_ORDERS = ['changed', 'open', 'done', 'name'] as const
export type ComparisonOrder = (typeof COMPARISON_ORDERS)[number]

const STAGE: Record<ProjectStatus, number> = { research: 0, comparing: 1, decided: 2, purchased: 3, archived: 9 }

export function orderComparisons<T extends { p: Project }>(list: T[], order: ComparisonOrder, locale?: string): T[] {
  const changed = (a: T, b: T) => b.p.updatedAt.localeCompare(a.p.updatedAt)
  const archived = (a: T, b: T) => Number(a.p.status === 'archived') - Number(b.p.status === 'archived')
  const by: Record<ComparisonOrder, (a: T, b: T) => number> = {
    changed,
    open: (a, b) => STAGE[a.p.status] - STAGE[b.p.status] || changed(a, b),
    done: (a, b) => archived(a, b) || STAGE[b.p.status] - STAGE[a.p.status] || changed(a, b),
    name: (a, b) => archived(a, b) || a.p.name.localeCompare(b.p.name, locale, { sensitivity: 'base', numeric: true }),
  }
  return [...list].sort(by[order])
}
