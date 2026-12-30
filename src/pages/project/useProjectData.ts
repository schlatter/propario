import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db } from '../../db/db'
import type { Product, Project, PropertyDef, Requirement } from '../../db/types'
import { CHECKABLE, evaluate, summarize, BLOCKING, withBudget, type CheckResult, type Summary } from '../../domain/requirements'
import { withCalculated } from '../../domain/formula'
import { useI18n, type Formatters } from '../../i18n'
import type { Messages } from '../../i18n/en'

/** A comparison's records, each kind in table order. */
export interface Comparison {
  project: Project
  products: Product[]
  properties: PropertyDef[]
  requirements: Requirement[]
}

export interface ProjectData extends Comparison {
  /** What products are checked against: the requirements and, when set, the budget as a must. */
  rules: Requirement[]
  propMap: Map<string, PropertyDef>
  checkable: Requirement[]
  summaries: Map<string, Summary>
  results: (product: Product) => { id: string; result: CheckResult; blocking: boolean; label: string }[]
}

/** Live view of one project; `undefined` while loading, `null` if it does not exist. */
export function useProjectData(id: string | undefined): ProjectData | null | undefined {
  const raw = useLiveQuery(async () => {
    if (!id) return null
    const project = await db.projects.get(id)
    if (!project) return null
    const [products, properties, requirements] = await Promise.all([
      db.products.where('projectId').equals(id).sortBy('order'),
      db.properties.where('projectId').equals(id).sortBy('order'),
      db.requirements.where('projectId').equals(id).sortBy('order'),
    ])
    return { project, products, properties, requirements }
  }, [id])

  return useShown(raw)
}

/** The records with everything the pages work out from them. */
export function useShown<T extends Comparison | null | undefined>(raw: T): ProjectData | Exclude<T, Comparison> {
  const { m, fmt } = useI18n()
  return useMemo(() => (raw ? shownOf(raw, m, fmt) : (raw as Exclude<T, Comparison>)), [raw, m, fmt])
}

export function shownOf(raw: Comparison, m: Messages, fmt: Formatters): ProjectData {
  // Calculated fields are filled in here, for every view; what is saved starts from the stored record.
  const products = withCalculated(raw.products, raw.properties)
  const propMap = new Map(raw.properties.map((p) => [p.id, p]))
  const rules = withBudget(raw.project, raw.requirements, {
    max: `${m.budget.label} ≤ ${fmt.money(raw.project.budget ?? 0)}`,
    min: `${m.budget.label} ≥ ${fmt.money(raw.project.budgetMin ?? 0)}`,
  })
  const checkable = rules.filter((r) => CHECKABLE.includes(r.priority))
  const summaries = new Map(products.map((p) => [p.id, summarize(rules, p, propMap)]))
  const results = (p: Product) => checkable.map((r) => ({ id: r.id, result: evaluate(r, p, propMap), blocking: BLOCKING.includes(r.priority), label: r.label }))
  return { ...raw, products, rules, propMap, checkable, summaries, results }
}
