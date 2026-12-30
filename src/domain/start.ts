/**
 * The start of a comparison: a new one opens at once, and three steps lead to it: its name, what
 * one is looking for and the budget; the candidates; and, optionally, what a product must be.
 * The start card (src/pages/project/StartCard.tsx) shows them until it is closed or, on opening,
 * a candidate is in.
 */
import type { Decimal } from './values.ts'
import { makeProperty } from '../db/factories'
import type { Condition, ConditionOp, Product, Project, PropertyDef, Requirement } from '../db/types'
import type { DraftCondition } from '../import/excel'
import {
  bracketUnit,
  fieldFromRequirement,
  fieldUnit,
  GTE,
  isBrandName,
  isUnit,
  LTE,
  MAX_NAME,
  nameTokens,
  norm,
  splitUnit,
  unitWord,
  wordAfterNumber,
} from '../import/normalize'
import { productTargetFor } from '../import/synonyms'
import { inUnit, meaning } from './page-import'

export interface StartSteps {
  /** The goal is written down. */
  goal: boolean
  /** A first candidate is in. */
  product: boolean
}

export function startSteps(project: Project, products: Product[]): StartSteps {
  return {
    goal: project.description.trim() !== '',
    product: products.length > 0,
  }
}

/** Whether a comparison has a name of its own, not the one it was made with ("New comparison", "New comparison (2)"). */
export const isNamed = (name: string, firstName: string) => !!name.trim() && name.replace(/ \(\d+\)$/, '') !== firstName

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

/** Where a requirement's automatic check looks: the price, the brand, a field of the comparison, or one still to add. */
export type RuleTarget =
  { kind: 'price' } | { kind: 'brand' } | { kind: 'field'; id: string } | { kind: 'newField'; name: string; unit: string; type: 'number' | 'boolean' | 'text' }
export interface PlannedRule {
  target: RuleTarget
  op: ConditionOp
  value: number | string
}

export interface RuleDraft {
  label: string
  condition?: DraftCondition | null
  /** The rule as the table words it, also when no check could be made of it. */
  rule?: string
  unit?: string
}

export interface RulePlan {
  /** By draft: its check (null: checked by hand). A field to add is meant by its record's id. */
  conditions: (Condition | null)[]
  /** The drafts whose rule cannot be checked: not understood, or no field answers it. */
  byHand: Set<number>
  /** The fields the drafts ask for, each once, with the draft that does. One left out is not added. */
  fields: { record: PropertyDef; draft: number; left: boolean }[]
}

/** A field by its name without the unit: what is left out in the preview is left out everywhere. */
export const fieldKey = (name: string) => nameOnly(name)

/**
 * The checks of several requirements and the fields they add, one after the other, so a field
 * added for one is found by the next. The preview shows this plan and saving applies it
 * (src/db/repo.ts), so both decide the same. `leaveOut`: fields the person does not want, by
 * `fieldKey`; every requirement that needs one is checked by hand, instead of asking for another.
 */
export function planRules(
  drafts: RuleDraft[],
  properties: PropertyDef[],
  { leaveOut = new Set<string>(), projectId = '', decimal = '.' as Decimal } = {},
): RulePlan {
  const there = [...properties]
  const fields: RulePlan['fields'] = []
  const conditions = drafts.map((d, draft): Condition | null => {
    const rule = planRule(d.label, d.condition ?? null, there, d.unit, decimal)
    if (!rule) return null
    const { target: t, op, value } = rule
    if (t.kind === 'price' || t.kind === 'brand') return { target: { kind: t.kind }, op, value }
    if (t.kind === 'field') return fields.some((f) => f.left && f.record.id === t.id) ? null : { target: { kind: 'property', propertyId: t.id }, op, value }
    const record = makeProperty(projectId, { name: t.name, unit: t.unit, type: t.type })
    const left = leaveOut.has(fieldKey(t.name))
    there.push(record)
    fields.push({ record, draft, left })
    if (left) return null
    return { target: { kind: 'property', propertyId: record.id }, op, value }
  })
  return { conditions, fields, byHand: new Set(drafts.flatMap((d, i) => ((d.condition || d.rule) && !conditions[i] ? [i] : []))) }
}

/** Whether a check can be answered by this field. A yes/no rule on a number never could. */
function fits({ type, options }: Pick<PropertyDef, 'type' | 'options'>, op: ConditionOp, value: number | string): boolean {
  if (op === 'filled') return true
  if (op === 'isTrue' || op === 'isFalse') return type === 'boolean' || type === 'text' || type === 'select'
  if (typeof value === 'number') return !['boolean', 'date', 'url'].includes(type)
  if (op === 'eq' || op === 'neq' || op === 'contains')
    return !['boolean', 'number', 'rating'].includes(type) && (!vague(value) || options.some((o) => norm(o) === norm(value)))
  return type === 'date' || type === 'text'
}

/**
 * Words and signs that make a written value more than one name: "sonic or rotating", "at least 14
 * days", "40-60 cm", "14+", "any". No product has exactly that, and a must-have compared with it
 * word for word would rule out every one. In doubt a requirement is checked by hand.
 */
const vague = (v: string) =>
  !/^\d{4}-\d{2}-\d{2}$/.test(v) &&
  (/[,;/|?&+<>≤≥=()[\]*~]|\d\s*[-–—]\s*\d|\s[-–—]\s/.test(v) ||
    LTE.test(v) ||
    GTE.test(v) ||
    v
      .toLowerCase()
      .split(/[\s.]+/)
      .some((w) => VAGUE.has(w)))
const VAGUE = new Set(
  (
    'yes no ja nein not nicht non none kein keine keinen without ohne any anything egal beliebig all alle various diverse or oder and und to vs bzw sowie but except außer ' +
    'least most minimum maximum than als from about around approx approximately roughly ca circa etwa rund ungefähr wenigstens ' +
    'preferred preferably bevorzugt ideally idealerweise optional required erforderlich nötig available verfügbar included inklusive enthalten present vorhanden ' +
    'with mit after nach before vor unknown unbekannt tbd'
  ).split(' '),
)

/**
 * A plain name a new text field can be compared with: one or two words, such as "sonic", "USB-C" or
 * "standing dock". Longer ones are rather a description, and one that begins with a number a limit.
 */
const oneName = (v: string) => /^\p{L}[\p{L}\p{N}.'’-]*(\s[\p{L}\p{N}.'’-]+)?$/u.test(v) && !vague(v)

const PRICE = /^(preis|price|budget|kosten|cost|gesamtpreis|max preis)$/

/**
 * The automatic check for a requirement, from its rule ("Traglast (kg) >= 2", as an AI or the
 * Excel export writes it) or, without one, from its words ("Breite max. 60 cm"). A field of the
 * comparison is used when its name (with or without unit) matches. Without such a field, a number
 * limit asks for a new number field, a written yes/no rule for a yes/no field and a written value
 * for a text field. The limit is converted into the field's unit. Null: checked by hand, also when
 * the units do not belong together or the field's type cannot answer the rule. `unit` is the suggestion's unit for a
 * number typed without one.
 */
export function planRule(label: string, condition: DraftCondition | null, properties: PropertyDef[], unit = '', decimal: Decimal = '.'): PlannedRule | null {
  const find = (name: string) => {
    const n = norm(name)
    return properties.find((p) => norm(p.name) === n || norm(`${p.name} (${p.unit})`) === n || norm(`${p.name} ${p.unit}`) === n)
  }
  if (condition) {
    if ((condition.propertyName?.length ?? 0) > MAX_NAME) return null
    if (condition.propertyName === null || PRICE.test(norm(condition.propertyName.replace(/\([^)]*\)/g, ''))))
      return condition.op !== 'contains' && fits({ type: 'number', options: [] }, condition.op, condition.value)
        ? { target: { kind: 'price' }, op: condition.op, value: condition.value }
        : null
    if (typeof condition.value === 'number') {
      const name = condition.propertyName
      const named = properties.filter((p) => norm(p.name) === norm(name) || (p.type === 'number' && nameOnly(p.name) === nameOnly(name)))
      const fields = named.length ? named : meant(properties, name)
      if (fields.length)
        return limitFor(
          fields.filter((p) => fits(p, condition.op, condition.value)),
          condition.op,
          condition.value,
          condition.unit || bracketUnit(name).unit,
        )
    }
    const prop = find(condition.propertyName) ?? meant(properties, condition.propertyName)[0]
    if (prop) return fits(prop, condition.op, condition.value) ? { target: { kind: 'field', id: prop.id }, op: condition.op, value: condition.value } : null
    if (isBrandName(condition.propertyName)) return { target: { kind: 'brand' }, op: condition.op, value: condition.value }
    if (!norm(condition.propertyName)) return null
    if (typeof condition.value !== 'number') {
      const { op, value, propertyName: name } = condition
      // A product's own data ("Model", "Art"): a field of that name would take its column away.
      if (productTargetFor(name)) return null
      const type = op === 'isTrue' || op === 'isFalse' ? 'boolean' : (op === 'eq' || op === 'neq' || op === 'contains') && oneName(value) ? 'text' : null
      return type && { target: { kind: 'newField', name: name.trim(), unit: '', type }, op, value }
    }
    const split = splitUnit(condition.propertyName)
    const unit = [condition.unit ?? '', unitWord(condition.unit ?? '')].find(isUnit) ?? ''
    return {
      target: { kind: 'newField', name: split.name || condition.propertyName, unit: split.unit || unit, type: 'number' },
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
  const named = whole.length ? whole : called(norm(rule.name))
  const fields = named.length ? named : meant(properties, rule.name).filter((p) => p.type === 'number')
  if (fields.length) return limitFor(fields, rule.op, rule.value, wordAfterNumber(label) || rule.unit)
  return { target: { kind: 'newField', name: rule.name, unit: rule.unit, type: 'number' }, op: rule.op, value: rule.value }
}

/**
 * The field of the same meaning, the first as a table's column takes it (src/import/merge.ts):
 * "Depth" is the field Tiefe. Not where a word at the end only looks like a unit ("Höhe min").
 */
function meant(properties: PropertyDef[], name: string): PropertyDef[] {
  const of = (n: string) => {
    const whole = bracketUnit(n).name
    return splitUnit(whole).name === whole ? meaning(whole) : null
  }
  const wanted = of(name)
  return wanted === null ? [] : properties.filter((p) => of(p.name) === wanted).slice(0, 1)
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
