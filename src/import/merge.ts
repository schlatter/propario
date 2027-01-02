/**
 * Products from a table into an existing comparison: rows that are already there update their
 * product, the others are added. Works for any table ./excel.ts or ./table-text.ts reads – an
 * Excel sheet, a CSV file, or an AI's answer to "Copy for my AI". Pure: it plans, the page shows
 * the plan, src/db/repo.ts `mergeProducts` applies the part the person keeps.
 *
 * Rules:
 * - A row is the same product when its link is the same (ignoring tracking parameters), else
 *   its GTIN, else its name (brand and model).
 * - Columns go to the product's own fields, to the comparison's field of the same name or
 *   meaning ("Breite (mm)" into "Breite (cm)", converted), or else to a new field.
 * - An empty cell never clears anything. Longer texts (comments, pros …) are added to, not
 *   replaced; the link of a product stays its identity and is only filled when empty.
 */
import { makeProduct, makeRequirement } from '../db/factories'
import type { Condition, Product, PropertyDef, PropertyType, PropertyValue, Requirement } from '../db/types'
import { productName } from '../domain/display'
import { sameLink, withoutTracking } from '../domain/links'
import { withCalculated, isCalculated } from '../domain/formula'
import { atLevel, gaps, isReversed, levelOf, summarize } from '../domain/requirements'
import { planRule, planRules, ruleFromText, type RulePlan } from '../domain/start'
import { hostOf } from '../domain/values'
import { activeDecimal } from '../i18n/active'
import { byMeaning, byName, convert, fieldFor, inUnit, meaning } from '../domain/page-import'
import {
  analyzeSheet,
  cellText,
  cellUnit,
  isNameOnly,
  isNumber,
  parseRuleText,
  productRows,
  rowToProduct,
  type Cell,
  type ColumnMapping,
  type DraftRequirement,
  type Grid,
} from './excel'
import { baseUnit, bracketUnit, fieldUnit, norm, splitUnit } from './normalize'
import { DECISION_TARGETS, productTargetFor } from './synonyms'

export interface MergeColumn {
  header: string
  /** A product field (`price`, `brand` …), an existing field, a new field, not used, or left out because only people decide it. */
  kind: 'builtin' | 'field' | 'new' | 'ignore' | 'decision'
  /** The product field key, the field's id, or the new field's key. */
  target: string
}

export interface NewField {
  key: string
  name: string
  type: PropertyType
  unit: string
  options: string[]
}

export interface MergeChange {
  /** A product field key, or `values` with `field` set (an existing field's id or a new field's key). */
  key: keyof Product
  field?: string
  from: unknown
  to: unknown
}

export interface MergeItem {
  kind: 'new' | 'update' | 'same'
  /** The product as the row describes it; for new products this is what gets added. */
  incoming: Product
  existing: Product | null
  /** For updates: the changes, ready for `updateProduct` (values only with the changed keys). */
  patch: Partial<Product>
  changes: MergeChange[]
}

export interface MergePlan {
  columns: MergeColumn[]
  newFields: NewField[]
  items: MergeItem[]
}

/** Product fields a table can change, in the order they are shown. */
const COMPARED = [
  'brand',
  'model',
  'productType',
  'variant',
  'price',
  'priceNote',
  'gtin',
  'mpn',
  'retailer',
  'url',
  'imageUrl',
  'candidate',
  'favoriteRank',
  'exclusionReason',
  'description',
  'overall',
  'pros',
  'cons',
  'comments',
] as const satisfies (keyof Product)[]
/** A column that only a new product takes over: purchases and who found it stay as they are on one that is there. */
export const onlyForNew = (target: string) => !(COMPARED as readonly string[]).includes(target)
/** Texts that grow: what a table adds is appended, nothing written before is lost. */
const APPENDED = new Set<keyof Product>(['description', 'comments', 'overall', 'pros', 'cons', 'exclusionReason'])

const NEW_KEY = 'new:'
const blank = makeProduct('')
const isEmpty = (v: unknown) => v === undefined || v === null || v === ''
const same = (a: unknown, b: unknown) =>
  typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : typeof a === 'string' && typeof b === 'string' ? a.trim() === b.trim() : a === b

/**
 * The first table in `grids` that has products, planned against the comparison; null if none has.
 * `answer`: it is an AI's, which may propose products but not decide about them, so such columns
 * (`DECISION_TARGETS`) are left out. A field of the comparison with that name is no decision.
 */
export function planMerge(grids: Grid[], products: Product[], properties: PropertyDef[], answer = false): MergePlan | null {
  const isField = (header: string) => fieldFor(properties, header) !== undefined
  for (const grid of grids) {
    const draft = analyzeSheet('import', grid, { people: [], isField })
    if (draft.kind !== 'products' || !draft.productRowCount) continue
    return plan(grid, draft.columns, draft, products, properties, answer)
  }
  return null
}

/**
 * The requirements of the first requirement table in `grids` (columns such as Priority,
 * Requirement, Rule, Details, as an AI answers the start request), without those the comparison
 * already has: in the same words, or as a price limit that counts at least as much, which its
 * budget may be. Their checks are resolved when they are added.
 */
export function planRequirements(
  grids: Grid[],
  existing: (Pick<Requirement, 'label'> & Partial<Pick<Requirement, 'condition' | 'priority'>>)[],
): DraftRequirement[] {
  const have = new Set(existing.map((r) => norm(r.label)))
  const limits = existing.flatMap((r) => (r.condition?.target.kind === 'price' && r.priority ? [{ ...r.condition, priority: r.priority }] : []))
  const sameLimit = (r: DraftRequirement) => {
    const rule = limits.length ? planRule(r.label, r.condition, [], '', activeDecimal()) : null
    return (
      rule?.target.kind === 'price' &&
      limits.some(
        (l) =>
          l.op === rule.op &&
          Number(l.value) === rule.value &&
          isReversed(l.priority) === isReversed(r.priority) &&
          (levelOf(l.priority) === 'must' || levelOf(l.priority) === levelOf(r.priority)),
      )
    )
  }
  for (const grid of grids) {
    const draft = analyzeSheet('import', grid, { people: [] })
    if (draft.kind !== 'requirements') continue
    const seen = new Set<string>()
    return (
      draft.requirements
        .filter((r) => {
          const key = norm(r.label)
          if (!key || have.has(key) || seen.has(key)) return false
          seen.add(key)
          return true
        })
        // An AI may put the whole value in quotes: Type = "sonic"; 2' 6" are feet and inches. In a workbook they may belong to the value.
        .map((r) => {
          const bare = r.rule?.replace(/([=≠≤≥<>]\s*|\s(?:contains|enthält)\s+)["'`“„]([^"'`“”„]+)["'`”“]\s*$/i, '$1$2') ?? ''
          return r.condition && bare !== r.rule ? { ...r, condition: parseRuleText(bare) } : r
        })
        // "Packed length (cm) = 3": a number that must be met exactly is almost always a slip (an AI
        // mixing up rows); such a requirement is kept, checked by hand.
        .map((r) =>
          r.condition && typeof r.condition.value === 'number' && (r.condition.op === 'eq' || r.condition.op === 'neq') ? { ...r, condition: null } : r,
        )
        .filter((r) => !sameLimit(r))
    )
  }
  return []
}

/** The table's requirements left out because the comparison has them: whatever level or rule the table gives them, the comparison's stays. */
export function knownRequirements(grids: Grid[], existing: Parameters<typeof planRequirements>[1]): string[] {
  const added = new Set(planRequirements(grids, existing).map((r) => r.label))
  return planRequirements(grids, []).flatMap((r) => (added.has(r.label) ? [] : [r.label]))
}

/** The fields these checks look at. */
export const checkedFields = (conditions: (Condition | null)[]) =>
  new Set(conditions.flatMap((c) => (c?.target.kind === 'property' ? [c.target.propertyId] : [])))

/**
 * Of the new fields the person keeps, those to save: what a product taken fills (`taken`: new
 * products and patches), and what a requirement checks. Without its field a rule would be saved
 * against another one than the preview shows, once the products that fill it are unticked. So is
 * one that made a rule a check by hand, because it cannot answer it.
 */
export function fieldsToSave(ticked: NewField[], taken: { values?: Product['values'] }[], kept: KeptDraft[], conditions: (Condition | null)[]): NewField[] {
  const needed = new Set([...taken.flatMap((p) => Object.keys(p.values ?? {})), ...checkedFields(conditions)])
  const byHand = new Set(
    kept.flatMap(({ draft }, i) =>
      conditions[i] ? [] : [meaning(draft.condition?.propertyName ?? ruleFromText(draft.label, '', activeDecimal())?.name ?? '')],
    ),
  )
  return ticked.filter((f) => needed.has(f.key) || byHand.has(meaning(f.name)))
}

/** Whether anything of this column is saved with the products taken (new products and patches). */
export function savesColumn({ kind, target }: MergeColumn, taken: Partial<Product>[]): boolean {
  if (kind === 'field' || kind === 'new') return taken.some((p) => !isEmpty(p.values?.[target]))
  if (kind !== 'builtin') return false
  if (target.startsWith('purchase')) return taken.some((p) => p.purchase && p.purchase.status !== 'none')
  if (target === 'link') return taken.some((p) => p.links?.length)
  const key = target as keyof Product
  return taken.some((p) => !isEmpty(p[key]) && !same(p[key], blank[key]))
}

/** Where a product stands with the must-haves: as the table says after saving (`Summary`). */
export type Standing = 'meets' | 'open' | 'fails'

export interface ProductPreview {
  /** Its place in the plan's `items`. */
  index: number
  product: Product
  standing: Standing
  /** The must-haves it misses, and the checks still without a value. */
  misses: Requirement[]
  open: Requirement[]
}

/** A table's requirement the person keeps, at the level chosen, and its place in the table. */
export interface KeptDraft {
  index: number
  draft: DraftRequirement
}

/** The requirements kept, in the table's order, each at the level chosen. The table's own words are the start, so choosing back loses nothing. */
export const keptDrafts = (drafts: DraftRequirement[], levels: ReadonlyMap<number, 'must' | 'nice' | 'out'>): KeptDraft[] =>
  drafts.flatMap((draft, index) => {
    const level = levels.get(index)
    return level === 'out' ? [] : [{ index, draft: level ? { ...draft, priority: atLevel(draft.priority, level) } : draft }]
  })

/** A requirement of the table in the preview; its id says which. */
export const draftId = (index: number) => `draft:${index}`

/**
 * How each product of the table stands before anything is saved, checked against the comparison's
 * `rules` (its budget in front) and the requirements kept, by the plan saving applies
 * (`planRules`). `properties`: the comparison's fields and the new ones the person keeps, those by
 * their keys. All of them count, also one only an unticked product fills: ticking changes no
 * standing. A product the table does not change is there too.
 */
export function previewProducts(
  items: MergeItem[],
  kept: KeptDraft[],
  { rules, properties, leaveOut }: { rules: Requirement[]; properties: PropertyDef[]; leaveOut?: Set<string> },
): { requirements: Requirement[]; products: ProductPreview[]; plan: RulePlan } {
  const { conditions, fields, byHand } = planRules(
    kept.map((k) => k.draft),
    properties,
    { leaveOut, decimal: activeDecimal() },
  )
  const asDraft = ({ index, draft }: KeptDraft, condition: Condition | null) => ({
    ...makeRequirement('', { label: draft.label, priority: draft.priority, condition }),
    id: draftId(index),
  })
  const requirements = [...rules, ...kept.map((k, i) => asDraft(k, conditions[i]))]
  const all = [...properties, ...fields.filter((f) => !f.left).map((f) => f.record)]
  const props = new Map(all.map((p) => [p.id, p]))
  const values = (v: Product['values'] | undefined) => Object.fromEntries(Object.entries(v ?? {}).filter(([id]) => props.has(id)))
  const after = ({ existing, incoming, patch }: MergeItem): Product => {
    if (!existing) return { ...incoming, values: values(incoming.values) }
    // What was calculated from the old price is calculated again.
    const own = Object.fromEntries(Object.entries(existing.values ?? {}).filter(([id]) => !isCalculated({ id }, existing)))
    return { ...existing, ...patch, values: { ...own, ...values(patch.values) } }
  }
  return {
    requirements,
    plan: { conditions, fields, byHand },
    products: withCalculated(items.map(after), all).map((product, index) => {
      const s = summarize(requirements, product, props)
      return { index, product, standing: s.blocked ? 'fails' : s.qualified ? 'meets' : 'open', ...gaps(requirements, product, props) }
    }),
  }
}

/** Whether a column can fill a field in this unit: its header's belongs there, and not every number brings one that does not. */
function fits(headed: string, unit: string, cells: Cell[]): boolean {
  const numbers = cells.filter(isNumber)
  const foreign = (c: Cell) => cellUnit(c) !== '' && convert(1, baseUnit(cellUnit(c)), baseUnit(unit)) === null
  return inUnit(1, headed, unit) !== null && !(unit && numbers.length && numbers.every(foreign))
}

function plan(
  grid: Grid,
  mapped: ColumnMapping[],
  draft: ReturnType<typeof analyzeSheet>,
  products: Product[],
  properties: PropertyDef[],
  answer: boolean,
): MergePlan {
  const columns: MergeColumn[] = []
  const newFields: NewField[] = []
  const propIds = new Map<number, string>()
  const cellsOf = (index: number) =>
    grid
      .slice(draft.headerRow + 1, draft.dataEnd)
      .map((row) => row[index])
      .filter((c) => c != null)

  for (const col of mapped) {
    // A column named exactly like a field of the comparison is that field, even if the name
    // could also mean a product field ("Art", "Bild").
    const exact = byName(properties, col.header)
    // By its name: a second column of a kind ("Selection", "Shortlist") is mapped as a field.
    const meant = productTargetFor(col.header) ?? col.target
    if (answer && !exact && DECISION_TARGETS.includes(meant)) {
      columns.push({ header: col.header, kind: 'decision', target: meant })
      continue
    }
    if (col.target !== 'property' && !exact) {
      const used = col.target !== 'ignore' && col.target !== 'personNote'
      columns.push({ header: col.header, kind: used ? 'builtin' : 'ignore', target: col.target })
      if (!used) col.target = 'ignore'
      continue
    }
    col.target = 'property'
    const prop = exact ?? byMeaning(properties, col.propertyName) ?? byMeaning(properties, col.header)
    // A header that is the field's whole name brings no unit of its own ("Höhe min").
    const nameOnly = exact ? norm(exact.name) === norm(col.header) : prop && !fieldUnit(prop) && isNameOnly(col.header, cellsOf(col.index))
    const headed = nameOnly ? bracketUnit(col.header).unit : splitUnit(col.header).unit
    if (prop?.formula) {
      // Worked out here: a table's number would only stand in its way.
      columns.push({ header: col.header, kind: 'ignore', target: '' })
      col.target = 'ignore'
    } else if (prop?.type === 'number' && !fits(headed, fieldUnit(prop), cellsOf(col.index))) {
      // Kilograms are no centimetres: nothing says what such a number means in this field.
      columns.push({ header: col.header, kind: 'ignore', target: '' })
      col.target = 'ignore'
    } else if (prop) {
      propIds.set(col.index, prop.id)
      col.propertyType = prop.type
      if (prop.type === 'number') {
        // A field without a unit takes the column's, so that its numbers at least agree with each other.
        col.unit = fieldUnit(prop) || headed || (col.valueUnit ?? '')
        col.bareUnit = headed || col.unit
      }
      columns.push({ header: col.header, kind: 'field', target: prop.id })
    } else if (col.samples.length) {
      const key = `${NEW_KEY}${col.index}`
      propIds.set(col.index, key)
      newFields.push({ key, name: col.propertyName || col.header, type: col.propertyType, unit: col.unit, options: col.options })
      columns.push({ header: col.header, kind: 'new', target: key })
    } else columns.push({ header: col.header, kind: 'ignore', target: '' })
  }

  const targets = new Set(columns.filter((c) => c.kind === 'builtin').map((c) => c.target))
  const compared = COMPARED.filter((k) => targets.has(k) || (k === 'priceNote' && targets.has('price')) || (k === 'url' && targets.has('model')))
  const taken = new Set<string>()
  const items: MergeItem[] = []

  // Rows are counted with the decisions (a link beside a rank is a product), read without them, their links included.
  const rows = productRows(grid, draft)
  // What is not used of an AI's answer is not read either: its links would come along. A person's own table keeps them.
  draft.columns = draft.columns.filter((c, i) => columns[i].kind !== 'decision' && !(answer && c.target === 'ignore'))
  for (const r of rows) {
    // Nothing but what was left out: no product.
    if (!draft.columns.some((c) => c.target !== 'ignore' && (cellText(grid[r]?.[c.index]) || grid[r]?.[c.index]?.link))) continue
    const incoming = rowToProduct(grid[r] ?? [], draft, '', propIds)
    // A link as Propario keeps it (utm_source=chatgpt.com … dropped), its shop as the retailer.
    if (incoming.url) {
      incoming.url = withoutTracking(incoming.url)
      if (!incoming.retailer) incoming.retailer = hostOf(incoming.url)
    }
    const existing = match(incoming, products, taken)
    if (!existing) {
      items.push({ kind: 'new', incoming, existing: null, patch: {}, changes: [] })
      continue
    }
    taken.add(existing.id)
    const patch: Partial<Product> = {}
    const changes: MergeChange[] = []
    for (const key of compared) {
      const to = incoming[key]
      // Defaults of an empty row ("open", no rank) are no news.
      if (isEmpty(to) || same(to, blank[key])) continue
      const from = existing[key]
      if (same(from, to)) continue
      if (key === 'url' && (existing.url || sameLink(existing.url, String(to)))) continue
      // A price that is now a number makes an old price note obsolete, and the other way round.
      if (key === 'priceNote' && incoming.price !== null && same(incoming.price, existing.price)) continue
      let next = to
      if (APPENDED.has(key) && typeof from === 'string' && from.trim()) {
        if (norm(from).includes(norm(String(to)))) continue
        next = `${from.trim()}\n${String(to).trim()}`
      }
      ;(patch as Record<string, unknown>)[key] = next
      changes.push({ key, from, to: next })
    }
    const values: Record<string, PropertyValue> = {}
    for (const [field, to] of Object.entries(incoming.values)) {
      if (isEmpty(to)) continue
      const from = field.startsWith(NEW_KEY) ? undefined : existing.values?.[field]
      if (same(from, to)) continue
      values[field] = to
      changes.push({ key: 'values', field, from, to })
    }
    if (Object.keys(values).length) patch.values = values
    items.push({ kind: changes.length ? 'update' : 'same', incoming, existing, patch, changes })
  }
  return { columns, newFields, items }
}

const nameKey = (p: Pick<Product, 'brand' | 'model'>) => norm(productName(p, ''))

/** The comparison's product a row describes: same link, else same GTIN, else same name. */
function match(p: Product, products: Product[], taken: Set<string>): Product | null {
  const free = products.filter((x) => !taken.has(x.id))
  if (p.url) {
    const hit = free.find((x) => sameLink(x.url, p.url) || (x.links ?? []).some((l) => sameLink(l, p.url)))
    if (hit) return hit
  }
  if (p.gtin) {
    const hit = free.find((x) => x.gtin === p.gtin)
    if (hit) return hit
  }
  const key = nameKey(p)
  if (!key) return null
  // "Arvika 2" alone still finds "Nordhaus Arvika 2" when the table has no brand.
  return free.find((x) => nameKey(x) === key) ?? (p.brand ? null : (free.find((x) => norm(x.model) === norm(p.model)) ?? null))
}
