/**
 * Taste: what the verdicts say about what people are looking for, worked out afresh from them
 * every time, so it follows each new 👍 and 👎 and stores nothing of its own.
 *
 * For each person, the products they like (👍, or their star where they gave no verdict) are set
 * against those they do not (👎); together, a product counts by its sum of verdicts. A field
 * leans one way only where the two sides part clearly:
 * - a number (and the price): at least three quarters of the liked values lie below a cut and
 *   three quarters of the disliked ones above it, or the other way round – one liked outlier
 *   does not hide a clear lean, and how many lie on their side is said ("3 of 4");
 * - a choice, a short text, yes or no: a value at least two liked products share, and that half
 *   the liked products more have than the disliked ones (or the other way round).
 * Too few verdicts say nothing: it takes two liked and two disliked products. Where
 * two people lean apart on a field, the field is marked as differing. A lean is a guess drawn
 * from verdicts and is shown as one; it never checks or excludes a product.
 */
import type { ConditionOp, ConditionTarget, Product, PropertyDef, PropertyValue } from '../db/types'
import type { Formatters } from '../i18n'
import type { Messages } from '../i18n/en'
import { formatValue } from './display.ts'
import { isFavorite } from './verdict.ts'

/** A text longer than this is a description, not a value people pick. */
const SHORT = 40

export type Lean =
  /**
   * Most liked values at or below `liked`, most disliked ones at or above `disliked` (or the other
   * way round, `better: 'higher'`); `share` says how many of how many on each side.
   */
  | { kind: 'number'; better: 'lower' | 'higher'; liked: number; disliked: number; share: { liked: [number, number]; disliked: [number, number] } }
  /** Values the liked products share and the disliked ones do not, and the other way round. */
  | { kind: 'values'; liked: PropertyValue[]; disliked: PropertyValue[] }

export interface TasteRow {
  /** `price` or the field's id. */
  key: string
  target: ConditionTarget
  /** The field; absent for the price. */
  prop?: PropertyDef
  together: Lean | null
  /** Each person's own lean, by account. */
  people: Map<string, Lean | null>
  /** Two people lean apart on it. */
  differs: boolean
}

export interface Taste {
  /** Everyone who gave a verdict or a star, in the order given (`first` leads). */
  people: string[]
  rows: TasteRow[]
}

type Side = 1 | -1

/** Each person's side per product: 👍 or star +1, 👎 −1; neutral and nothing say nothing. */
export function sides(products: Product[]): Map<string, Map<string, Side>> {
  const out = new Map<string, Map<string, Side>>()
  const put = (person: string, product: string, s: Side) => {
    const m = out.get(person) ?? new Map<string, Side>()
    m.set(product, s)
    out.set(person, m)
  }
  for (const p of products) {
    if (p.ownedFrom) continue
    for (const [person, v] of Object.entries(p.votes ?? {})) if (v !== 'neutral') put(person, p.id, v === 'like' ? 1 : -1)
    for (const person of Object.keys(p.favorites ?? {})) if (!p.votes?.[person] && isFavorite(p, person)) put(person, p.id, 1)
  }
  return out
}

/** Everyone's sides summed per product. */
function jointSides(all: Map<string, Map<string, Side>>): Map<string, Side> {
  const sum = new Map<string, number>()
  for (const own of all.values()) for (const [id, s] of own) sum.set(id, (sum.get(id) ?? 0) + s)
  const out = new Map<string, Side>()
  for (const [id, n] of sum) if (n !== 0) out.set(id, n > 0 ? 1 : -1)
  return out
}

const valueOf = (p: Product, key: string): PropertyValue | undefined => (key === 'price' ? p.price : p.values?.[key])

const numeric = (prop?: PropertyDef) => !prop || prop.type === 'number' || prop.type === 'rating'
const categorical = (prop?: PropertyDef) => !!prop && (prop.type === 'select' || prop.type === 'text' || prop.type === 'boolean')

/** One side's lean on one field, from the products it likes and dislikes. */
export function leanOf(liked: PropertyValue[], disliked: PropertyValue[], prop?: PropertyDef): Lean | null {
  if (numeric(prop)) {
    const l = liked.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    const d = disliked.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    if (!enough(l.length, d.length)) return null
    return split(l, d)
  }
  if (!categorical(prop)) return null
  const usable = (v: PropertyValue) => typeof v === 'boolean' || (typeof v === 'string' && v.trim() !== '' && v.length <= SHORT)
  const l = liked.filter(usable)
  const d = disliked.filter(usable)
  if (!enough(l.length, d.length)) return null
  const key = (v: PropertyValue) => (typeof v === 'string' ? v.trim().toLowerCase() : String(v))
  const count = (list: PropertyValue[]) => {
    const c = new Map<string, { value: PropertyValue; n: number }>()
    for (const v of list) c.set(key(v), { value: c.get(key(v))?.value ?? v, n: (c.get(key(v))?.n ?? 0) + 1 })
    return c
  }
  const cl = count(l)
  const cd = count(d)
  const pick = (a: typeof cl, an: number, b: typeof cl, bn: number) =>
    [...a.entries()].filter(([k, x]) => x.n >= 2 && x.n / an - (b.get(k)?.n ?? 0) / bn >= 0.5).map(([, x]) => x.value)
  const out = { kind: 'values' as const, liked: pick(cl, l.length, cd, d.length), disliked: pick(cd, d.length, cl, l.length) }
  return out.liked.length || out.disliked.length ? out : null
}

/** The share of each side that must lie on its side of the split. */
export const MOST = 0.75

/**
 * The split that parts liked from disliked numbers best: a cut between two values with most liked
 * values below it and most disliked ones above (or the other way round), each side at least
 * `MOST`. Of several, the one that puts the larger shares on their sides. What it shows are the
 * values next to the cut, so liked and disliked never overlap: "≤ 500 €" and "≥ 900 €".
 */
function split(l: number[], d: number[]): Lean | null {
  const cuts = [...new Set([...l, ...d])].sort((a, b) => a - b)
  let best: { score: number; lean: Lean } | null = null
  for (let i = 0; i < cuts.length - 1; i++) {
    const lo = cuts[i]
    for (const better of ['lower', 'higher'] as const) {
      const mine = better === 'lower' ? l.filter((v) => v <= lo) : l.filter((v) => v > lo)
      const theirs = better === 'lower' ? d.filter((v) => v > lo) : d.filter((v) => v <= lo)
      const a = mine.length / l.length
      const b = theirs.length / d.length
      if (a < MOST || b < MOST || (best && a + b <= best.score)) continue
      best = {
        score: a + b,
        lean: {
          kind: 'number',
          better,
          liked: better === 'lower' ? Math.max(...mine) : Math.min(...mine),
          disliked: better === 'lower' ? Math.min(...theirs) : Math.max(...theirs),
          share: { liked: [mine.length, l.length], disliked: [theirs.length, d.length] },
        },
      }
    }
  }
  return best?.lean ?? null
}

/** Two liked and two disliked, at least: one disliked product says nothing about its every value. */
const enough = (l: number, d: number) => l >= 2 && d >= 2

/** Whether two leans pull apart: opposite directions, or a value one likes and the other does not. */
export function apart(a: Lean | null, b: Lean | null): boolean {
  if (!a || !b) return false
  // Opposite ways, or the same way with one liking what the other dislikes (≤ 5 against ≥ 5).
  if (a.kind === 'number' && b.kind === 'number')
    return a.better !== b.better || (a.better === 'lower' ? a.liked >= b.disliked || b.liked >= a.disliked : a.liked <= b.disliked || b.liked <= a.disliked)
  if (a.kind === 'values' && b.kind === 'values') {
    const k = (v: PropertyValue) => (typeof v === 'string' ? v.trim().toLowerCase() : String(v))
    const has = (list: PropertyValue[], v: PropertyValue) => list.some((x) => k(x) === k(v))
    return a.liked.some((v) => has(b.disliked, v)) || b.liked.some((v) => has(a.disliked, v))
  }
  return false
}

/**
 * Everyone's taste in one comparison: a row for the price and for each field on which anyone
 * leans. `first` (the person looking) leads the people.
 */
export function taste(products: Product[], properties: PropertyDef[], first?: string): Taste {
  const all = sides(products)
  const people = [...all.keys()].sort((a, b) => (a === first ? -1 : b === first ? 1 : 0))
  const joint = jointSides(all)
  const byId = new Map(products.map((p) => [p.id, p]))
  const lean = (s: Map<string, Side>, key: string, prop?: PropertyDef) => {
    const vals = (side: Side) =>
      [...s]
        .filter(([, x]) => x === side)
        .map(([id]) => byId.get(id))
        .filter((p): p is Product => !!p)
        .map((p) => valueOf(p, key))
        .filter((v): v is PropertyValue => v !== null && v !== undefined)
    return leanOf(vals(1), vals(-1), prop)
  }
  const fields: { key: string; target: ConditionTarget; prop?: PropertyDef }[] = [
    { key: 'price', target: { kind: 'price' } },
    ...properties.map((prop) => ({ key: prop.id, target: { kind: 'property' as const, propertyId: prop.id }, prop })),
  ]
  const rows: TasteRow[] = []
  for (const f of fields) {
    const own = new Map(people.map((id) => [id, lean(all.get(id)!, f.key, f.prop)]))
    const together = people.length > 1 ? lean(joint, f.key, f.prop) : (own.get(people[0]) ?? null)
    if (!together && ![...own.values()].some(Boolean)) continue
    const leans = [...own.values()]
    const differs = leans.some((a, i) => leans.slice(i + 1).some((b) => apart(a, b)))
    rows.push({ ...f, together, people: own, differs })
  }
  return { people, rows }
}

/**
 * The automatic check a lean suggests, as a wish: at most the largest liked value, at least the
 * smallest, yes or no, or the one liked choice. Null where it suggests none (several liked
 * values, or only dislikes in text).
 */
export function wishFrom(lean: Lean, prop?: PropertyDef): { op: ConditionOp; value?: string | number } | null {
  if (lean.kind === 'number') return { op: lean.better === 'lower' ? 'lte' : 'gte', value: lean.liked }
  if (prop?.type === 'boolean') {
    const v = lean.liked.length === 1 ? lean.liked[0] : lean.disliked.length === 1 ? !lean.disliked[0] : null
    return typeof v === 'boolean' ? { op: v ? 'isTrue' : 'isFalse' } : null
  }
  if (lean.liked.length === 1 && typeof lean.liked[0] === 'string') return { op: 'eq', value: lean.liked[0] }
  if (!lean.liked.length && lean.disliked.length === 1 && typeof lean.disliked[0] === 'string') return { op: 'neq', value: lean.disliked[0] }
  return null
}

/**
 * A lean in words, both sides: "≤ 3.2 kg" liked, "≥ 4.5 kg" disliked, values listed; for numbers
 * also how many of each side lie there ("3 of 4"), so thin evidence shows as thin.
 */
export function leanText(
  lean: Lean,
  prop: PropertyDef | undefined,
  m: Messages,
  fmt: Formatters,
): { liked: string; disliked: string; likedOf: string; dislikedOf: string } {
  // A rating of 0 shows no stars: then the number itself.
  const one = (v: PropertyValue) => (prop ? formatValue(prop, v, m, fmt) || String(v) : typeof v === 'number' ? fmt.money(v) : String(v))
  if (lean.kind === 'number') {
    const [lo, hi] = lean.better === 'lower' ? ['≤', '≥'] : ['≥', '≤']
    const of = ([n, all]: [number, number]) => m.taste.of(n, all)
    return { liked: `${lo} ${one(lean.liked)}`, disliked: `${hi} ${one(lean.disliked)}`, likedOf: of(lean.share.liked), dislikedOf: of(lean.share.disliked) }
  }
  return { liked: lean.liked.map(one).join(', '), disliked: lean.disliked.map(one).join(', '), likedOf: '', dislikedOf: '' }
}

/** The field's name as people read it, with its unit where the values do not carry it. */
export const rowName = (row: Pick<TasteRow, 'prop'>, m: Messages) => row.prop?.name ?? m.field.price
