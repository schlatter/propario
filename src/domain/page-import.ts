/**
 * What to take from a shop page into a product. Pure: given the product, the page's facts and
 * the comparison's fields, it returns the changes; src/db/repo.ts applies them.
 *
 * Rules, in order of importance:
 * - Only empty fields are filled; nothing someone entered is ever overwritten.
 * - A data-sheet line goes into the comparison's field of the same meaning ("Breite (cm)" takes
 *   "Width: 600 mm" as 60). Units are converted only between mm/cm/m and g/kg; anything else
 *   that does not fit is left out rather than guessed.
 * - Width, height, depth and weight get their own field when the comparison has none yet –
 *   they are what products are most often compared by.
 * - Other lines are kept under "Imported extras", never lost – except data-sheet lines about
 *   the shop rather than the product (shipping, payment, manufacturer address, notes).
 */
import type { Product, PropertyDef, PropertyValue } from '../db/types'
import { norm, splitUnit } from '../import/normalize.ts'
import type { ProductFacts, Spec } from '../shared/product-facts.ts'
import { coerceValue, parseNumber, type Decimal } from './values.ts'

export type Dimension = 'width' | 'height' | 'depth' | 'weight'
type Group = Dimension | 'color' | 'material'

/** Names that mean the same, after `norm` and without a unit. */
const GROUPS: Record<Group, string[]> = {
  width: ['breite', 'width', 'b', 'gesamtbreite', 'außenbreite', 'aussenbreite', 'artikelbreite', 'produktbreite'],
  height: ['höhe', 'hoehe', 'height', 'h', 'gesamthöhe', 'gesamthoehe', 'außenhöhe', 'aussenhoehe', 'artikelhöhe', 'produkthöhe'],
  depth: ['tiefe', 'depth', 't', 'd', 'gesamttiefe', 'außentiefe', 'aussentiefe', 'artikeltiefe', 'produkttiefe'],
  weight: ['gewicht', 'weight', 'nettogewicht', 'net weight', 'artikelgewicht', 'produktgewicht', 'eigengewicht', 'gewicht netto'],
  color: ['farbe', 'color', 'colour', 'farbton', 'hauptfarbe', 'farbe laut hersteller', 'herstellerfarbe'],
  material: ['material', 'materialien', 'hauptmaterial', 'werkstoff'],
}
const DIMENSIONS: Dimension[] = ['width', 'height', 'depth', 'weight']
export const DIMENSION_UNIT: Record<Dimension, string> = { width: 'cm', height: 'cm', depth: 'cm', weight: 'kg' }

/** A name's meaning: its group, or the plain normalised name. */
export function meaning(name: string): string {
  const n = norm(splitUnit(name).name)
  for (const [g, names] of Object.entries(GROUPS)) if (names.includes(n)) return g
  return n
}

const LENGTH: Record<string, number> = { mm: 0.1, cm: 1, m: 100 }
const MASS: Record<string, number> = { g: 0.001, kg: 1 }

/** Converts between mm/cm/m or g/kg; null when the units do not belong together. */
export function convert(n: number, from: string, to: string): number | null {
  const f = from.toLowerCase()
  const t = to.toLowerCase()
  if (f === t) return n
  const table = f in LENGTH && t in LENGTH ? LENGTH : f in MASS && t in MASS ? MASS : null
  return table ? Math.round(((n * table[f]) / table[t]) * 1000) / 1000 : null
}

/**
 * "60,5 cm", "ca. 51 kg", "Gesamtgewicht ca. 51 kg" → the number at the end with its unit; the
 * spec's own unit wins over one in the text. A value with more than one number is not guessed.
 */
function quantity(spec: Spec, decimal: Decimal): { n: number; unit: string } | null {
  if ((spec.value.match(/\d[\d.,]*/g) ?? []).length !== 1) return null
  const m = spec.value.match(/(?:^|\s)(?:ca\.?\s*)?(\d[\d.,]*)\s*([a-zA-Zµ]+)?\s*$/)
  if (!m) return null
  const n = parseNumber(m[1], spec.exact ? '.' : decimal)
  return n === null ? null : { n, unit: (spec.unit || m[2] || '').toLowerCase() }
}

const LETTER: Record<string, Dimension> = { b: 'width', w: 'width', h: 'height', t: 'depth', d: 'depth' }
const NUM = String.raw`(\d+(?:[.,]\d+)*)`

/**
 * "Maße (B x H x T): 60 x 180 x 55 cm" or "B 60 x H 180 x T 55 cm" → width, height, depth. The
 * order must be stated; an unlabelled "60 x 180 x 55" is not guessed.
 */
export function splitDimensions(spec: Spec): Spec[] {
  const text = `${spec.name} ${spec.value}`
  // The unit: given with the line, at the end of the value, or in its name ("Stellfläche in cm").
  const unit = (spec.unit || spec.value.match(/(mm|cm|m)\s*$/i)?.[1] || splitUnit(spec.name).unit || '').toLowerCase()
  if (!(unit in LENGTH)) return []
  if (!unit) return []
  const labelled = [...spec.value.matchAll(new RegExp(String.raw`\b([BHTWD])\s*:?\s*${NUM}`, 'gi'))]
  if (labelled.length >= 2) return labelled.map((m) => ({ name: LETTER[m[1].toLowerCase()], value: m[2], unit })).filter((s) => s.name)
  const order = text.match(/\b([BHTWD])\s*[x×*/]\s*([BHTWD])(?:\s*[x×*/]\s*([BHTWD]))?\b/i)
  // Numbers separated by x, × or / ("60 x 180 x 55", "198/66/39").
  const nums = spec.value.match(new RegExp(String.raw`${NUM}\s*(?:${unit})?\s*[x×*/]\s*${NUM}(?:\s*(?:${unit})?\s*[x×*/]\s*${NUM})?`, 'i'))
  if (!order || !nums) return []
  const letters = order.slice(1).filter(Boolean)
  const values = nums.slice(1).filter(Boolean)
  if (letters.length !== values.length) return []
  return letters.map((l, i) => ({ name: LETTER[l.toLowerCase()], value: values[i], unit })).filter((s) => s.name)
}

/**
 * How a page writes numbers, judged by its size and weight lines only ("WLAN 802.11 g" says
 * nothing): English when they show it – a decimal point, or "1,200 mm" – and never German.
 * Otherwise German, as the shops mostly read are: "1.200 mm" is 1200, not 1.2.
 */
export function pageDecimal(specs: Spec[]): Decimal {
  const measures = specs
    .filter((s) => !s.exact)
    .filter((s) => DIMENSIONS.includes(meaning(s.name) as Dimension) || COMBINED.test(norm(splitUnit(s.name).name)))
    .map((s) => `${s.value} ${s.unit || splitUnit(s.name).unit}`)
  const has = (pattern: RegExp) => measures.some((t) => pattern.test(t))
  const german = has(/\d,\d{1,2}(?!\d)/) || has(/\d\.\d{3}\s*(mm|g)\b/i)
  const english = has(/\d\.\d{1,2}(?!\d)/) || has(/\d,\d{3}\s*(mm|g)\b/i)
  return english && !german ? '.' : ','
}

/** Data-sheet lines about the shop rather than the product: never kept as extras. */
const NOT_PRODUCT =
  /versand|liefer|zahlung|zahlart|preis|kontakt|hersteller|garantie|rückgabe|ruckgabe|retoure|widerruf|hinweis|bewertung|service|shipping|delivery|payment|price|contact|manufacturer|warranty|return|review|cookie|zweck|anbieter|datenschutz|laufzeit|speicherdauer|purpose|provider|privacy|expiry|artikelnr|sku/i

const COMBINED = /^(maße|masse|abmessungen|abmessung|dimensions|dimension|größe|groesse|size|maße b x h x t|außenmaße|aussenmasse)$/

export interface FactPlan {
  /** Changes to the product's own fields and values (keyed by existing field id). */
  patch: Partial<Product>
  /** Fields to create, each with the value for this product. */
  create: { dimension: Dimension; value: number }[]
  /** What was taken, for telling the person: product field keys and field names. */
  filled: string[]
}

const empty = (v: PropertyValue | undefined) => v === undefined || v === null || v === ''

/**
 * `refreshPrice`: on an explicit update the shop's current price replaces an older one – prices
 * change, and keeping them current is what updating is for. Everything else stays as entered.
 */
export function planFacts(p: Product, facts: ProductFacts, properties: PropertyDef[], opts: { refreshPrice?: boolean } = {}): FactPlan {
  const patch: Partial<Product> = {}
  const filled: string[] = []
  const take = <K extends keyof Product>(key: K, value: Product[K] | undefined) => {
    if (value === undefined || value === '' || value === null) return
    const current = p[key]
    if (current !== undefined && current !== null && current !== '') return
    patch[key] = value
    filled.push(key)
  }

  take('gtin', facts.gtin)
  take('mpn', facts.mpn)
  take('price', facts.price)
  if (opts.refreshPrice && facts.price !== undefined && p.price !== null && p.price !== undefined && Math.abs(facts.price - p.price) >= 0.01) {
    patch.price = facts.price
    filled.push('price')
  }
  take('brand', facts.brand)
  // The model is the page's product name without a leading brand ("Nordhaus Arvika 2" → "Arvika 2").
  const brand = (p.brand || facts.brand || '').trim()
  const model = facts.name && brand && facts.name.toLowerCase().startsWith(`${brand.toLowerCase()} `) ? facts.name.slice(brand.length).trim() : facts.name
  take('model', model)
  take('productType', facts.category)
  take('variant', facts.color)
  take('description', facts.description)

  // Data sheet: combined dimensions split up, colour as a line too (a comparison may have a field for it).
  const specs: Spec[] = []
  for (const s of facts.specs ?? []) {
    specs.push(s)
    if (COMBINED.test(norm(splitUnit(s.name).name)) || /\d\s*[x×]\s*\d/.test(s.value)) specs.push(...splitDimensions(s).map((d) => ({ ...d, table: s.table })))
  }
  const decimal = pageDecimal(specs)
  // A colour only named in the data sheet still becomes the variant.
  const color = facts.color ?? specs.find((s) => meaning(s.name) === 'color')?.value
  if (!facts.color && color) take('variant', color)
  if (facts.color) specs.push({ name: 'color', value: facts.color })

  // Width, height, depth and weight as each line states them. A page that contradicts itself
  // ("Höhe 900 mm" next to "90x38,4x190 (BxTxH)") gets no value at all: nothing is better than wrong.
  const stated = new Map<Dimension, number[]>()
  for (const s of specs) {
    const key = meaning(s.name) as Dimension
    if (!DIMENSIONS.includes(key)) continue
    const q = quantity(s, decimal)
    const v = q && convert(q.n, q.unit, DIMENSION_UNIT[key])
    if (v !== null && v !== undefined && v > 0) stated.set(key, [...(stated.get(key) ?? []), v])
  }
  const contradicted = new Set([...stated].filter(([, vs]) => vs.some((v) => Math.abs(v - vs[0]) > Math.max(0.5, vs[0] * 0.02))).map(([d]) => d))

  const values: Record<string, PropertyValue> = {}
  const done = new Set<string>() // meanings already served, first line wins
  const created = new Map<Dimension, number>()
  const extra: Record<string, string> = {}
  for (const s of specs) {
    const key = meaning(s.name)
    if (done.has(key)) continue
    if (contradicted.has(key as Dimension)) continue
    // A dimension of 0 is a placeholder, not a value.
    if (DIMENSIONS.includes(key as Dimension) && !((quantity(s, decimal)?.n ?? 0) > 0)) continue
    const prop = properties.find((x) => meaning(x.name) === key)
    if (prop) {
      done.add(key)
      if (!empty(p.values?.[prop.id])) continue
      const v = valueFor(prop, s, decimal)
      if (v !== null) {
        values[prop.id] = v
        filled.push(prop.name)
      }
      continue
    }
    if ((DIMENSIONS as string[]).includes(key)) {
      const q = quantity(s, decimal)
      const v = q && convert(q.n, q.unit, DIMENSION_UNIT[key as Dimension])
      if (v !== null && v !== undefined && v > 0) {
        done.add(key)
        created.set(key as Dimension, v)
      }
      continue
    }
    const keep = !s.table || !NOT_PRODUCT.test(s.name)
    if (keep && key !== 'color' && !(s.name in (p.extra ?? {})) && Object.keys(extra).length < 30) {
      done.add(key)
      extra[s.name] = s.unit ? `${s.value} ${s.unit}` : s.value
    }
  }
  if (Object.keys(values).length) patch.values = values
  if (Object.keys(extra).length) patch.extra = { ...(p.extra ?? {}), ...extra }
  return { patch, create: [...created].map(([dimension, value]) => ({ dimension, value })), filled }
}

/** A spec's value for a field, or null when it does not fit without guessing. */
function valueFor(prop: PropertyDef, s: Spec, decimal: Decimal): PropertyValue {
  if (prop.type === 'number') {
    const q = quantity(s, decimal)
    if (!q) return null
    if (!prop.unit) return q.unit ? null : q.n
    if (!q.unit) return null
    return convert(q.n, q.unit, prop.unit)
  }
  if (prop.type === 'select') return prop.options.find((o) => o.toLowerCase() === s.value.toLowerCase()) ?? null
  const c = coerceValue(prop.type, s.unit ? `${s.value} ${s.unit}` : s.value, s.exact ? '.' : decimal)
  return c.ok ? c.value : null
}
