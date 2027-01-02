/**
 * Calculated number fields: "Preis ÷ Teile × 100" gives cents per piece. Worked out whenever a
 * comparison is shown, checked or exported and never stored, so it follows its parts. A value
 * someone entered wins; clearing it brings the calculation back. Calculated fields are no parts
 * of others, so there are no circles.
 */
import type { Formula, FormulaPart, Product, PropertyDef } from '../db/types'
import { norm } from '../import/normalize.ts'
import { inFieldUnit } from './page-import.ts'
import { eitherNumber } from './values.ts'

const empty = (v: unknown) => v === undefined || v === null || v === ''

/** Two decimals, below 1 three digits that count: what is shown is what the rules check. */
function rounded(n: number): number {
  const digits = Math.abs(n) >= 1 || n === 0 ? 2 : Math.min(12, 2 - Math.floor(Math.log10(Math.abs(n))))
  return Number(n.toFixed(digits))
}

/** The result for one product; null while a part is missing or it cannot be worked out (÷ 0). */
export function calculate(f: Formula, p: Pick<Product, 'price' | 'values'>, properties: PropertyDef[] = []): number | null {
  const field = (id: string) => properties.find((x) => x.id === id)
  const part = (x: FormulaPart) => eitherNumber(x === 'price' ? p.price : inFieldUnit(field(x), p.values?.[x]))
  const a = part(f.a)
  const b = part(f.b)
  if (a === null || b === null) return null
  const n = (f.op === '+' ? a + b : f.op === '-' ? a - b : f.op === '*' ? a * b : a / b) * f.factor
  return Number.isFinite(n) ? rounded(n) : null
}

/** Which values of a shown product are calculated; beside the record, so nothing of it is ever saved. */
const filledIn = new WeakMap<Product['values'], Set<string>>()

/** The products with their calculated fields filled in. For showing and checking only: never save these values. */
export function withCalculated(products: Product[], properties: PropertyDef[]): Product[] {
  const fields = properties.filter((x) => x.type === 'number' && x.formula)
  if (!fields.length) return products
  return products.map((p) => {
    const values = { ...p.values }
    // From the stored product: a calculated field is no part of another.
    const filled = new Set<string>()
    for (const x of fields) {
      if (!empty(values[x.id])) continue
      values[x.id] = calculate(x.formula!, p, properties)
      if (values[x.id] !== null) filled.add(x.id)
    }
    filledIn.set(values, filled)
    return { ...p, values }
  })
}

/** Whether the value shown was filled in by `withCalculated`, not entered – even when both are the same number. */
export const isCalculated = (prop: Pick<PropertyDef, 'id'>, shown: Pick<Product, 'values'>) => !!filledIn.get(shown.values)?.has(prop.id)

/** The fields a calculation of `prop` can use, besides the price. */
export const formulaParts = (prop: Pick<PropertyDef, 'id'>, properties: PropertyDef[]) =>
  properties.filter((x) => x.id !== prop.id && x.type === 'number' && !x.formula)

/** Prices are in euros: a field in cents needs them times 100. */
export const priceFactor = (prop: Pick<PropertyDef, 'name' | 'unit'>) =>
  /^(ct|cts|cent|cents)$/.test(norm(prop.unit)) || /\((ct|cent|cents)\)\s*$/i.test(prop.name) ? 100 : 1

/** What a price is per, by the field's name: "Preis pro Teil (ct)" → "teil". */
const perWhat = (name: string) => norm(name.replace(/\([^()]*\)\s*$/, '')).match(/(?:^| )(?:pro|je|per) (.+)$/)?.[1]
export const isPer = (name: string) => !!perWhat(name)

/**
 * The calculation to start with: what the name says ("Preis pro Teil" → the field "Teileanzahl",
 * "price per kg" → the one in kg), else the price by the first field. Null without a number field.
 */
export function startFormula(prop: PropertyDef, properties: PropertyDef[]): Formula | null {
  const parts = formulaParts(prop, properties)
  const per = perWhat(prop.name)
  const named =
    per &&
    (parts.find((x) => norm(x.unit) === per) ??
      parts.find((x) =>
        norm(x.name)
          .split(' ')
          .some((w) => w.startsWith(per)),
      ))
  const b = named || parts[0]
  return b ? { a: 'price', op: '/', b: b.id, factor: priceFactor(prop) } : null
}
