/**
 * The start of a comparison: a new one opens at once, and four steps lead to it: its name and
 * what one is looking for, the candidates, and, optionally, a budget and what a product must be.
 * The start card (src/pages/project/StartCard.tsx) shows them until it is closed or, on opening,
 * a candidate is in.
 */
import type { Decimal } from './values.ts'
import type { ConditionOp, Product, Project, PropertyDef, Requirement } from '../db/types'
import type { DraftCondition } from '../import/excel'
import { bracketUnit, fieldFromRequirement, fieldUnit, isBrandName, isUnit, nameTokens, norm, splitUnit, unitWord, wordAfterNumber } from '../import/normalize'
import { inUnit } from './page-import'

export interface StartSteps {
  /** The goal is written down. */
  goal: boolean
  /** A budget is set. */
  budget: boolean
  /** A first candidate is in. */
  product: boolean
}

export function startSteps(project: Project, products: Product[]): StartSteps {
  return {
    goal: project.description.trim() !== '',
    budget: project.budget != null || project.budgetMin != null,
    product: products.length > 0,
  }
}

/**
 * The card is offered on opening a comparison while no candidate is in. Budget and requirements
 * are optional: a name, a few links and swiping is a whole comparison already.
 */
export const startNeeded = (s: StartSteps) => !s.product

/**
 * A requirement typed with a limit ("Breite max. 60 cm", "Traglast mindestens 2 kg"): the number
 * field it checks and its rule. Null when the text states no limit and number; it then stays a
 * requirement checked by hand. `unit` is used when the text ends with its number ("Width at most
 * 60"); a word after the number may be a unit Propario does not know, so then none is guessed.
 */
export function ruleFromText(label: string, unit = '', decimal: Decimal = '.'): { name: string; unit: string; op: 'lte' | 'gte'; value: number } | null {
  const f = fieldFromRequirement(label, '', decimal)
  if (!f.op || f.value === undefined || !f.name) return null
  return { name: f.name, unit: f.unit || (/\d\s*$/.test(label) ? unit : ''), op: f.op, value: f.value }
}

/**
 * A comparison just made and left as it was: still its first name, nothing written, added or
 * set. Only such a one is removed again when it is left (src/pages/project/StartCard.tsx).
 */
export function untouched(project: Project, firstName: string, products: Product[], requirements: Requirement[], properties: unknown[]): boolean {
  return (
    project.name === firstName &&
    !project.category.trim() &&
    !project.description.trim() &&
    !project.notes.trim() &&
    project.budget == null &&
    project.budgetMin == null &&
    !products.length &&
    !requirements.length &&
    !properties.length
  )
}

/** Where a requirement's automatic check looks: the price, a field of the comparison, or a number field still to add. */
export type RuleTarget = { kind: 'price' } | { kind: 'brand' } | { kind: 'field'; id: string } | { kind: 'newField'; name: string; unit: string }
export interface PlannedRule {
  target: RuleTarget
  op: ConditionOp
  value: number | string
}

/**
 * The requirements whose rule cannot be checked automatically when they are added, by index: it
 * was not understood, or its field is neither in the comparison nor added along the way. For the preview, with
 * the same decisions as adding them (src/db/repo.ts `addRequirementsWithRules`), in the same order.
 */
export function rulesByHand(
  drafts: { label: string; condition: DraftCondition | null; rule?: string }[],
  properties: Pick<PropertyDef, 'id' | 'name' | 'unit' | 'type'>[],
): Set<number> {
  const there = [...properties] as PropertyDef[]
  const byHand = new Set<number>()
  drafts.forEach((d, i) => {
    const rule = planRule(d.label, d.condition, there)
    if ((d.condition || d.rule) && !rule) byHand.add(i)
    if (rule?.target.kind === 'newField') there.push({ id: `new-${i}`, name: rule.target.name, unit: rule.target.unit, type: 'number' } as PropertyDef)
  })
  return byHand
}

const PRICE = /^(preis|price|budget|kosten|cost|gesamtpreis|max preis)$/

/**
 * The automatic check for a requirement, from its rule ("Traglast (kg) >= 2", as an AI or the
 * Excel export writes it) or, without one, from its words ("Breite max. 60 cm"). A field of the
 * comparison is used when its name (with or without unit) matches; a number limit without such a
 * field asks for a new number field. The limit is converted into the field's unit. Null: checked
 * by hand, also when the units do not belong together. `unit` is the suggestion's unit for a
 * number typed without one.
 */
export function planRule(label: string, condition: DraftCondition | null, properties: PropertyDef[], unit = '', decimal: Decimal = '.'): PlannedRule | null {
  const find = (name: string) => {
    const n = norm(name)
    return properties.find((p) => norm(p.name) === n || norm(`${p.name} (${p.unit})`) === n || norm(`${p.name} ${p.unit}`) === n)
  }
  if (condition) {
    if (condition.propertyName === null || PRICE.test(norm(condition.propertyName.replace(/\([^)]*\)/g, ''))))
      return condition.op === 'contains' ? null : { target: { kind: 'price' }, op: condition.op, value: condition.value }
    if (typeof condition.value === 'number') {
      const name = condition.propertyName
      const fields = properties.filter((p) => norm(p.name) === norm(name) || (p.type === 'number' && nameOnly(p.name) === nameOnly(name)))
      if (fields.length) return limitFor(fields, condition.op, condition.value, condition.unit || bracketUnit(name).unit)
    }
    const prop = find(condition.propertyName)
    if (prop) return { target: { kind: 'field', id: prop.id }, op: condition.op, value: condition.value }
    if (isBrandName(condition.propertyName)) return { target: { kind: 'brand' }, op: condition.op, value: condition.value }
    if (typeof condition.value !== 'number') return null
    const split = splitUnit(condition.propertyName)
    const unit = [condition.unit ?? '', unitWord(condition.unit ?? '')].find(isUnit) ?? ''
    return {
      target: { kind: 'newField', name: split.name || condition.propertyName, unit: split.unit || unit },
      op: condition.op,
      value: condition.value,
    }
  }
  const rule = ruleFromText(label, unit, decimal)
  if (!rule) return null
  if (PRICE.test(norm(rule.name))) return { target: { kind: 'price' }, op: rule.op, value: rule.value }
  // All its words first: the field may be called "Akku Stunden".
  const called = (name: string) => properties.filter((p) => p.type === 'number' && nameOnly(p.name) === name)
  const whole = called(nameTokens(label).join(' '))
  const fields = whole.length ? whole : called(norm(rule.name))
  if (fields.length) return limitFor(fields, rule.op, rule.value, wordAfterNumber(label) || rule.unit)
  return { target: { kind: 'newField', name: rule.name, unit: rule.unit }, op: rule.op, value: rule.value }
}

/** The name without the unit in brackets: "Tiefe (mm)" is the field Tiefe. */
const nameOnly = (name: string) => norm(bracketUnit(name).name)

/** The rule for a limit with its unit, on the one of these fields of the same name whose unit fits best; null when none fits. */
function limitFor(fields: PropertyDef[], op: ConditionOp, n: number, unit: string): PlannedRule | null {
  const rank = (p: PropertyDef) => (unitWord(fieldUnit(p)) === unitWord(unit) ? 0 : fieldUnit(p) ? 1 : 2)
  for (const p of unit ? [...fields].sort((a, b) => rank(a) - rank(b)) : fields) {
    const value = inUnit(n, unit, fieldUnit(p))
    if (value !== null) return { target: { kind: 'field', id: p.id }, op, value }
  }
  return null
}
