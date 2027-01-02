import type { Condition, Priority, Product, Project, PropertyDef, Requirement } from '../db/types'
import type { Messages } from '../i18n/en'
import { inFieldUnit } from './page-import'
import { eitherNumber, parseBoolean, parseNumber } from './values'

export type CheckResult = 'pass' | 'fail' | 'unknown'

/** Priorities whose failure disqualifies a product. */
export const BLOCKING: Priority[] = ['must', 'exclusion']

/** Priorities that can be checked at all (info rows are notes only). */
export const CHECKABLE: Priority[] = ['must', 'important', 'wish', 'bonus', 'exclusion', 'avoid']

/**
 * What people choose between. Older comparisons hold more priorities; nothing stored is rewritten,
 * they are only read as one of these (docs/user-guide.md, "Requirements").
 */
export type Level = 'must' | 'nice' | 'note'
export const levelOf = (p: Priority): Level => (BLOCKING.includes(p) ? 'must' : CHECKABLE.includes(p) ? 'nice' : 'note')

/** Describes what is unwanted: when its rule holds, it is not met. */
export const isReversed = (p: Priority) => p === 'exclusion' || p === 'avoid'

/** The priority to store when somebody chooses a level. What is unwanted stays so: as a plain must, red would turn green. */
export function atLevel(p: Priority, level: 'must' | 'nice'): Priority {
  if (levelOf(p) === level) return p
  return level === 'must' ? (isReversed(p) ? 'exclusion' : 'must') : isReversed(p) ? 'avoid' : 'wish'
}

/** "Is yes", "is no" and "is filled in" say everything by themselves; the others compare with a value. */
export const needsValue = (op: Condition['op']) => op !== 'isTrue' && op !== 'isFalse' && op !== 'filled'

/** A rule still being written ("≤" without a value) checks nothing yet. */
export const isComplete = (c: Condition) => !needsValue(c.op) || (c.value !== undefined && String(c.value).trim() !== '')

function conditionHolds(c: Condition, product: Product, props: Map<string, PropertyDef>): boolean | null {
  if (!isComplete(c)) return null
  let raw: unknown
  if (c.target.kind === 'price') raw = product.price
  else if (c.target.kind === 'brand') raw = product.brand?.trim()
  else {
    if (!props.has(c.target.propertyId)) return null
    raw = product.values[c.target.propertyId]
  }
  // The one check that is about missing data: here an empty field is an answer.
  // A price known only as a note ("830 – 900 €") is filled in too.
  if (c.op === 'filled' && c.target.kind === 'price') raw ??= product.priceNote
  if (c.op === 'filled') return raw !== null && raw !== undefined && String(raw).trim() !== ''
  if (c.target.kind === 'property' && c.op !== 'contains') raw = inFieldUnit(props.get(c.target.propertyId), raw)
  if (raw === null || raw === undefined || raw === '') return null

  switch (c.op) {
    case 'isTrue':
    case 'isFalse': {
      const b = parseBoolean(raw)
      if (b === null) return null
      return c.op === 'isTrue' ? b : !b
    }
    case 'contains':
      return String(raw)
        .toLowerCase()
        .includes(
          String(c.value ?? '')
            .trim()
            .toLowerCase(),
        )
    case 'eq':
    case 'neq': {
      if (typeof raw === 'boolean') {
        const b = parseBoolean(c.value)
        if (b === null) return null
        return (raw === b) === (c.op === 'eq')
      }
      // A brand is a name, also with digits in it ("3M").
      const a = c.target.kind === 'brand' ? null : eitherNumber(raw)
      const b = parseNumber(c.value, c.target.kind === 'price' ? 'money' : '.')
      const equal =
        a !== null && b !== null
          ? a === b
          : String(raw).trim().toLowerCase() ===
            String(c.value ?? '')
              .trim()
              .toLowerCase()
      return c.op === 'eq' ? equal : !equal
    }
    default: {
      // ISO dates compare as text ("2024-05-01" < "2024-06-01").
      const iso = /^\d{4}-\d{2}-\d{2}$/
      if (typeof raw === 'string' && iso.test(raw) && iso.test(String(c.value ?? ''))) {
        const r = raw.localeCompare(String(c.value))
        return c.op === 'lte' ? r <= 0 : c.op === 'lt' ? r < 0 : c.op === 'gte' ? r >= 0 : r > 0
      }
      const a = eitherNumber(raw)
      const b = parseNumber(c.value, c.target.kind === 'price' ? 'money' : '.')
      if (a === null || b === null) return null
      if (c.op === 'lte') return a <= b
      if (c.op === 'lt') return a < b
      if (c.op === 'gte') return a >= b
      return a > b
    }
  }
}

/**
 * Checks one requirement for one product. Missing data is `unknown`, never a failure,
 * unless the check asks for just that ("is filled in"). For exclusion/avoid requirements the condition describes the
 * unwanted property, so a matching condition means `fail`.
 */
export function evaluate(req: Requirement, product: Product, props: Map<string, PropertyDef>): CheckResult {
  if (!CHECKABLE.includes(req.priority)) return 'unknown'
  const manual = product.checks[req.id]
  if (manual) return manual
  if (!req.condition) return 'unknown'
  const holds = conditionHolds(req.condition, product, props)
  if (holds === null) return 'unknown'
  return holds !== isReversed(req.priority) ? 'pass' : 'fail'
}

export interface Summary {
  pass: number
  fail: number
  unknown: number
  /** A must or exclusion requirement is violated; a must that only waits for a field to be filled in is not. */
  blocked: boolean
  /** All must/exclusion requirements are known to pass. */
  qualified: boolean
  /** Share (0–100) of the known nice-to-haves that pass, each counting the same; null while none is known. */
  fit: number | null
  /** Nice-to-haves still unknown – they do not lower the fit. */
  fitOpen: number
}

export function summarize(reqs: Requirement[], product: Product, props: Map<string, PropertyDef>): Summary {
  const s: Summary = { pass: 0, fail: 0, unknown: 0, blocked: false, qualified: true, fit: null, fitOpen: 0 }
  let won = 0
  let known = 0
  for (const r of reqs) {
    if (!CHECKABLE.includes(r.priority)) continue
    const res = evaluate(r, product, props)
    s[res]++
    if (BLOCKING.includes(r.priority)) {
      // Still to fill in is no reason to rule a product out: hidden as not eligible, nobody could fill it in.
      const toFill = r.priority === 'must' && r.condition?.op === 'filled' && !product.checks[r.id]
      if (res === 'fail' && !toFill) s.blocked = true
      if (res !== 'pass') s.qualified = false
    } else if (res === 'unknown') s.fitOpen++
    else {
      known++
      if (res === 'pass') won++
    }
  }
  if (known) s.fit = Math.round((100 * won) / known)
  return s
}

/**
 * What stands between a product and the requirements, for a glance before it is added: the
 * must-haves it misses, and the checks still without a value. What is judged by hand is neither,
 * until somebody has: it would stand at every product.
 */
export function gaps(reqs: Requirement[], product: Product, props: Map<string, PropertyDef>): { misses: Requirement[]; open: Requirement[] } {
  const out = { misses: [] as Requirement[], open: [] as Requirement[] }
  for (const r of reqs) {
    const result = evaluate(r, product, props)
    const toFill = r.condition?.op === 'filled' && !isReversed(r.priority) && !product.checks[r.id]
    if (result === 'fail' && !toFill) {
      if (BLOCKING.includes(r.priority)) out.misses.push(r)
    } else if (result !== 'pass' && CHECKABLE.includes(r.priority) && r.condition && isComplete(r.condition)) out.open.push(r)
  }
  return out
}

const OP_SYMBOL: Record<Exclude<Condition['op'], 'filled'>, string> = {
  lte: '≤',
  lt: '<',
  gte: '≥',
  gt: '>',
  eq: '=',
  neq: '≠',
  contains: '∋',
  isTrue: '✓',
  isFalse: '✗',
}

/** A comparison in short: its symbol, or its words where no symbol says it. */
export const opText = (op: Condition['op'], m: Messages) => (op === 'filled' ? m.op.filled : OP_SYMBOL[op])

/** The table column a requirement's rule looks at: `prop:<id>` or `price`; null without a rule or for the brand, which is part of the name. */
export function columnOf(r: Requirement): string | null {
  if (!r.condition || !CHECKABLE.includes(r.priority)) return null
  const { target } = r.condition
  if (!isComplete(r.condition) || target.kind === 'brand') return null
  return target.kind === 'price' ? 'price' : `prop:${target.propertyId}`
}

/** Requirements with a rule, grouped by the column they look at. */
export function requirementsByColumn(reqs: Requirement[]): Map<string, Requirement[]> {
  const out = new Map<string, Requirement[]>()
  for (const r of reqs) {
    const col = columnOf(r)
    if (col) out.set(col, [...(out.get(col) ?? []), r])
  }
  return out
}

/**
 * One cell's verdict for the requirements on its column: fail if any fails, pass if all are
 * known to pass, otherwise unknown (shown without colour).
 */
export function cellCheck(reqs: Requirement[], product: Product, props: Map<string, PropertyDef>): CheckResult {
  const results = reqs.map((r) => evaluate(r, product, props))
  if (results.includes('fail')) return 'fail'
  return results.length && results.every((x) => x === 'pass') ? 'pass' : 'unknown'
}

/** Met / known of the blocking (must, exclusion) and of the other requirements, for two bars. */
export function splitByLevel(items: { result: CheckResult; blocking: boolean }[]) {
  const part = (blocking: boolean) => {
    const list = items.filter((i) => i.blocking === blocking)
    return { pass: list.filter((i) => i.result === 'pass').length, fail: list.filter((i) => i.result === 'fail').length, total: list.length }
  }
  return { must: part(true), nice: part(false) }
}

/** The ids of the rules a comparison's budget stands for (never stored as requirements). */
export const BUDGET_RULE = 'budget'
export const BUDGET_MIN_RULE = 'budget-min'
export const isBudget = (r: Pick<Requirement, 'id'>) => r.id === BUDGET_RULE || r.id === BUDGET_MIN_RULE

/**
 * The comparison's rules: its budget in front – "price ≤ maximum" (must unless chosen otherwise)
 * and, when set, "price ≥ minimum" (nice to have unless chosen otherwise) – then its requirements.
 * Measurable and relevant for almost every purchase, so it needs no rule of its own.
 */
export function withBudget(
  project: Pick<Project, 'id' | 'budget' | 'budgetPriority' | 'budgetMin' | 'budgetMinPriority'>,
  requirements: Requirement[],
  labels: { max: string; min: string },
): Requirement[] {
  const rule = (id: string, label: string, priority: Priority, op: 'lte' | 'gte', value: number, order: number): Requirement => ({
    id,
    projectId: project.id,
    category: '',
    label,
    description: '',
    priority,
    condition: { target: { kind: 'price' }, op, value },
    order,
    updatedAt: '',
  })
  const out: Requirement[] = []
  if (project.budget !== null && project.budget !== undefined)
    out.push(rule(BUDGET_RULE, labels.max, project.budgetPriority ?? 'must', 'lte', project.budget, -2))
  if (project.budgetMin !== null && project.budgetMin !== undefined)
    out.push(rule(BUDGET_MIN_RULE, labels.min, project.budgetMinPriority ?? 'wish', 'gte', project.budgetMin, -1))
  return [...out, ...requirements]
}
