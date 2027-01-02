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
import { baseUnit, fieldUnit, MAX_NAME, norm, splitUnit, unitWord, valueUnit } from '../import/normalize.ts'
import type { ProductFacts, Spec } from '../shared/product-facts.ts'
import { isLego, legoField, legoUnit, setNumber } from './lego.ts'
import { bestOffer } from './offers.ts'
import { coerceValue, eitherNumber, parseNumber, type Decimal } from './values.ts'

export type Dimension = 'width' | 'height' | 'depth' | 'weight'
type Group = Dimension | 'color' | 'material' | 'display' | 'power'

/** Names that mean the same, after `norm` and without a unit. */
const GROUPS: Record<Group, string[]> = {
  width: ['breite', 'width', 'b', 'gesamtbreite', 'außenbreite', 'aussenbreite', 'artikelbreite', 'produktbreite', 'product width', 'overall width'],
  height: [
    'höhe',
    'hoehe',
    'height',
    'h',
    'gesamthöhe',
    'gesamthoehe',
    'außenhöhe',
    'aussenhoehe',
    'artikelhöhe',
    'produkthöhe',
    'product height',
    'overall height',
  ],
  depth: [
    'tiefe',
    'tiefe ausladung',
    'depth',
    't',
    'd',
    'gesamttiefe',
    'außentiefe',
    'aussentiefe',
    'artikeltiefe',
    'produkttiefe',
    'product depth',
    'overall depth',
  ],
  weight: [
    'gewicht',
    'weight',
    'nettogewicht',
    'net weight',
    'artikelgewicht',
    'produktgewicht',
    'eigengewicht',
    'gewicht netto',
    'produkt gewicht',
    'product weight',
  ],
  color: ['farbe', 'color', 'colour', 'farbton', 'hauptfarbe', 'farbe laut hersteller', 'herstellerfarbe'],
  material: ['material', 'materialien', 'hauptmaterial', 'werkstoff'],
  display: ['anzeige', 'display'],
  power: ['stromversorgung', 'energieversorgung', 'power supply'],
}
const DIMENSIONS: Dimension[] = ['width', 'height', 'depth', 'weight']
export const DIMENSION_UNIT: Record<Dimension, string> = { width: 'cm', height: 'cm', depth: 'cm', weight: 'kg' }

/** A name's meaning: its group, or the plain normalised name. */
export function meaning(name: string): string {
  const n = norm(splitUnit(name).name)
  for (const [g, names] of Object.entries(GROUPS)) if (names.includes(n)) return g
  return n
}

/** By its name, or name and unit as an export writes them ("Price per piece (ct)"). */
export const byName = (properties: PropertyDef[], name: string) =>
  properties.find((p) => norm(p.name) === norm(name)) ?? properties.find((p) => p.unit && norm(`${p.name} (${p.unit})`) === norm(name))
export const byMeaning = (properties: PropertyDef[], name: string) => properties.find((p) => meaning(p.name) === meaning(name))
/** The comparison's field a column header means, if any. */
export const fieldFor = (properties: PropertyDef[], header: string) =>
  header.length > MAX_NAME ? undefined : (byName(properties, header) ?? byMeaning(properties, header))

const LENGTH: Record<string, number> = { mm: 0.1, cm: 1, m: 100 }
const MASS: Record<string, number> = { g: 0.001, kg: 1 }

/** Converts between mm/cm/m or g/kg; null when the units do not belong together. */
export function convert(n: number, from: string, to: string): number | null {
  const f = unitWord(from)
  const t = unitWord(to)
  if (f === t) return n
  const table = [LENGTH, MASS].find((x) => Object.hasOwn(x, f) && Object.hasOwn(x, t))
  return table ? Math.round(((n * table[f]) / table[t]) * 1e6) / 1e6 : null
}

/** A number in the unit of its field. Where one of the two names no unit, nothing says they differ; null as in `convert`. */
export const inUnit = (n: number, from: string, to: string) => (from && to ? convert(n, from, to) : n)

/**
 * A number from a cell in the unit of its field, `to`: "1,95 m" is 195 in cm. Its own unit counts;
 * without one it is in `bare`, the unit of its column. One that does not belong to the field ("3 kg"
 * for a height) stays text, as in `coerceValue`.
 */
export function numberIn(
  raw: unknown,
  to: string,
  decimal: Decimal,
  { bare = to, own = typeof raw === 'string' ? valueUnit(raw) : '' } = {},
): { ok: boolean; value: PropertyValue } {
  const c = coerceValue('number', raw, decimal)
  if (typeof c.value !== 'number') return c
  const n = own ? convert(c.value, baseUnit(own), baseUnit(to)) : inUnit(c.value, bare, to)
  return n === null ? { ok: false, value: String(raw) } : { ok: true, value: n }
}

/** A stored value as checks and calculations take it: text in a number field counts in the unit of the field, and not at all (null) where its own does not belong there. */
export function inFieldUnit(field: PropertyDef | undefined, value: unknown): unknown {
  if (field?.type !== 'number' || typeof value !== 'string' || parseNumber(value) === null) return value
  const own = valueUnit(value)
  const n = eitherNumber(value)
  return !own ? value : n === null ? null : convert(n, baseUnit(own), baseUnit(fieldUnit(field)))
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
  const unit = (spec.unit || m[2] || splitUnit(spec.name).unit || '').toLowerCase()
  return n === null ? null : { n, unit: unitWord(unit) }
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
  const unit = (spec.unit || spec.value.replace(/\([^()]*\)\s*$/, '').match(/(mm|cm|m)\s*$/i)?.[1] || splitUnit(spec.name).unit || '').toLowerCase()
  if (!(unit in LENGTH)) return []
  if (!unit) return []
  const labelled = [...spec.value.matchAll(new RegExp(String.raw`\b([BHTWDL])\s*:?\s*${NUM}`, 'gi'))]
  if (labelled.length >= 2)
    return named(
      labelled.map((m) => m[1]),
      labelled.map((m) => m[2]),
      unit,
    )
  const order = text.match(/\b([BHTWDL])\s*[x×*/]\s*([BHTWDL])(?:\s*[x×*/]\s*([BHTWDL]))?\b/i)
  // Numbers separated by x, × or / ("60 x 180 x 55", "198/66/39").
  const nums = spec.value.match(new RegExp(String.raw`${NUM}\s*(?:${unit})?\s*[x×*/]\s*${NUM}(?:\s*(?:${unit})?\s*[x×*/]\s*${NUM})?`, 'i'))
  if (!order || !nums) return []
  const letters = order.slice(1).filter(Boolean)
  const values = nums.slice(1).filter(Boolean)
  if (letters.length !== values.length) return []
  return named(letters, values, unit)
}

/**
 * Letters to dimensions. "L" counts only in "L × B × H" (or W): there it is the width and B the
 * depth. Anywhere else a length may be either, and nothing is guessed.
 */
function named(letters: string[], values: string[], unit: string): Spec[] {
  let map = LETTER
  const set = letters.map((l) => l.toLowerCase())
  if (set.includes('l')) {
    if (!set.includes('h') || !(set.includes('b') || set.includes('w')) || set.includes('t') || set.includes('d')) return []
    map = { l: 'width', b: 'depth', w: 'depth', h: 'height' }
  }
  return set.map((l, i) => ({ name: map[l], value: values[i], unit })).filter((s) => s.name)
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

const COMBINED =
  /^((produkt|artikel|außen|aussen|stell)[- ]?|(product|overall) )?(maße|masse|abmessungen|abmessung|dimensions|dimension|größe|groesse|size|format|maße b x h x t)$/

export interface FactPlan {
  /** Changes to the product's own fields and values (keyed by existing field id). */
  patch: Partial<Product>
  /** Fields to create, each with the value for this product. */
  create: { dimension: Dimension; value: number }[]
  /** Choices to add to choice fields (by field id), for values they do not offer yet. */
  options: Record<string, string>
  /** What was taken, for telling the person: product field keys and field names. */
  filled: string[]
}

/** LEGO fields whose values are names worth a new choice; a count or a price in ranges is not. */
const NAMED_CHOICES = new Set(['theme', 'subtheme', 'released', 'ages'])

const empty = (v: PropertyValue | undefined) => v === undefined || v === null || v === ''

/** The page's product name without the brand before or after it ("Arvika 2 • Nordhaus"). */
function withoutBrand(name: string, brand: string): string {
  const b = brand.toLowerCase()
  if (!b) return name
  let out = name
  if (out.toLowerCase().startsWith(`${b} `))
    out = out
      .slice(b.length)
      .replace(/^\s*[-–:]\s+/, '')
      .trim()
  const tail = [' • ', ' - ', ' – ', ' · '].find((sep) => out.toLowerCase().endsWith(`${sep}${b}`))
  if (tail) out = out.slice(0, -(tail.length + b.length)).trim()
  return out || name
}

/**
 * `refreshPrice`: on an explicit update the shop's current price replaces an older one – prices
 * change, and keeping them current is what updating is for. Everything else stays as entered.
 * While an offer has a price, the product's price is the cheapest offer's total, so the shop
 * page's price is left out entirely; everything else is still filled in.
 * `newOptions`: the facts are a set database's, so a theme a LEGO choice field does not offer yet
 * becomes a new choice instead of being left out. Never for a shop page: its words would pile up there.
 */
export function planFacts(p: Product, facts: ProductFacts, properties: PropertyDef[], opts: { refreshPrice?: boolean; newOptions?: boolean } = {}): FactPlan {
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
  const pricedOffer = bestOffer(p.offers) !== null
  if (!pricedOffer) take('price', facts.price)
  if (!pricedOffer && opts.refreshPrice && facts.price !== undefined && p.price !== null && p.price !== undefined && Math.abs(facts.price - p.price) >= 0.01) {
    patch.price = facts.price
    filled.push('price')
  }
  take('brand', facts.brand)
  // The model is the page's product name without a leading brand ("Nordhaus Arvika 2" → "Arvika 2").
  const brand = (p.brand || facts.brand || '').trim()
  take('model', facts.name && withoutBrand(facts.name, brand))
  take('productType', facts.category)
  take('variant', facts.color)
  take('description', facts.description)

  // Only a LEGO set's "Teile" and "Anzahl Teile" are the same; elsewhere they may be two fields.
  const named = { brand: p.brand || facts.brand || '', model: p.model || facts.name || '', url: p.url }
  const lego = isLego(named)
  const meaningOf = (name: string) => (lego && legoField(name)) || meaning(name)

  // Data sheet: combined dimensions split up, colour as a line too (a comparison may have a field for it).
  const specs: Spec[] = []
  for (const s of facts.specs ?? []) {
    specs.push(s)
    if (COMBINED.test(norm(splitUnit(s.name).name)) || /\d\s*[x×]\s*\d/.test(s.value))
      specs.push(...splitDimensions(s).map((d) => ({ ...d, table: s.table, text: s.text })))
  }
  const decimal = pageDecimal(specs)
  // A colour only named in the data sheet still becomes the variant.
  const color = facts.color ?? specs.find((s) => meaning(s.name) === 'color')?.value
  if (!facts.color && color) take('variant', color)
  if (facts.color) specs.push({ name: 'color', value: facts.color })

  // Width, height, depth and weight as each line states them. A page that contradicts itself
  // ("Höhe 900 mm" next to "90x38,4x190 (BxTxH)") gets no value at all: nothing is better than wrong.
  // Loose text does not count beside a size in the structured data: it may be the carton's or another variant's.
  const stated = new Map<Dimension, number[]>()
  const sizeOf = (s: Spec, key: Dimension) => {
    const q = DIMENSIONS.includes(key) ? quantity(s, decimal) : null
    return q && convert(q.n, q.unit, DIMENSION_UNIT[key])
  }
  const structured = new Set(specs.filter((s) => !s.table && (sizeOf(s, meaning(s.name) as Dimension) ?? 0) > 0).map((s) => meaning(s.name)))
  for (const s of specs) {
    const key = meaning(s.name) as Dimension
    if (!DIMENSIONS.includes(key) || (s.text && structured.has(key))) continue
    const v = sizeOf(s, key)
    if (v !== null && v !== undefined && v > 0) stated.set(key, [...(stated.get(key) ?? []), v])
  }
  const contradicted = new Set([...stated].filter(([, vs]) => vs.some((v) => Math.abs(v - vs[0]) > Math.max(0.5, vs[0] * 0.02))).map(([d]) => d))

  const values: Record<string, PropertyValue> = {}
  const options: Record<string, string> = {}
  /** Still to fill; a calculated field fills itself. */
  const waits = (prop: PropertyDef) => !prop.formula && empty(p.values?.[prop.id])
  const done = new Set<string>() // meanings already served, first line wins
  const created = new Map<Dimension, number>()
  const extra: Record<string, string> = {}
  // A LEGO set's number, known from the link or the name, goes into a field of its own; the page's
  // line ("Set-Nr.") counts only when it is not known. A part number alone may be the shop's own.
  const number = setNumber({ ...named, mpn: '' })
  const numberField = number && properties.find((x) => legoField(x.name) === 'set-number')
  if (numberField) {
    done.add('set-number')
    const v = waits(numberField) ? valueFor(numberField, { name: numberField.name, value: number, exact: true }, decimal) : null
    if (v !== null) {
      values[numberField.id] = v
      filled.push(numberField.name)
    }
  }
  for (const s of specs) {
    const key = meaningOf(s.name)
    if (done.has(key)) continue
    if (contradicted.has(key as Dimension) || (s.text && structured.has(key))) continue
    // A dimension of 0 is a placeholder, not a value.
    if (DIMENSIONS.includes(key as Dimension) && !((quantity(s, decimal)?.n ?? 0) > 0)) continue
    const prop = properties.find((x) => meaningOf(x.name) === key)
    if (prop) {
      let v = waits(prop) ? valueFor(lego ? { ...prop, unit: legoUnit(key, prop.unit, s.unit) } : prop, s, decimal) : null
      if (v === null && waits(prop) && prop.type === 'select' && opts.newOptions && lego && NAMED_CHOICES.has(key)) {
        // A ";" would split the choice in two when the field's list is next edited.
        v = s.value.includes(';') ? null : s.value.trim() || null
        if (v !== null) options[prop.id] = v
      }
      // A size or weight that cannot be read leaves the field to a later line ("1,2 Zentner", then
      // "1.2 kg"); differing ones were dropped above. For anything else the first line decides.
      if (v === null && waits(prop) && DIMENSIONS.includes(key as Dimension)) continue
      done.add(key)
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
    // The set number is the part number already.
    if (key === 'set-number' && s.value === facts.mpn) continue
    const keep = !s.table || !NOT_PRODUCT.test(s.name)
    if (keep && key !== 'color' && !(s.name in (p.extra ?? {})) && Object.keys(extra).length < 30) {
      done.add(key)
      extra[s.name] = s.unit ? `${s.value} ${s.unit}` : s.value
    }
  }
  // Other lines of the page's text only fill a field of that name; they are never kept by themselves.
  for (const line of facts.lines ?? []) {
    const key = meaningOf(line.name)
    const prop = properties.find((x) => meaningOf(x.name) === key)
    if (!prop || done.has(key) || DIMENSIONS.includes(key as Dimension) || !waits(prop)) continue
    const v = valueFor(prop, line, decimal)
    if (v === null) continue
    done.add(key)
    values[prop.id] = v
    filled.push(prop.name)
  }
  if (Object.keys(values).length) patch.values = values
  if (Object.keys(extra).length) patch.extra = { ...(p.extra ?? {}), ...extra }
  return { patch, create: [...created].map(([dimension, value]) => ({ dimension, value })), options, filled }
}

/** A choice whatever its case and spacing. */
const plain = (choice: string) => choice.toLowerCase().replace(/\s+/g, ' ').trim()

/** A spec's value for a field, or null when it does not fit without guessing. */
function valueFor(prop: PropertyDef, s: Spec, decimal: Decimal): PropertyValue {
  if (prop.type === 'number') {
    const q = quantity(s, decimal)
    if (!q) return null
    if (!prop.unit) return q.unit ? null : q.n
    if (!q.unit) return null
    return convert(q.n, q.unit, prop.unit)
  }
  if (prop.type === 'select') return prop.options.find((o) => plain(o) === plain(s.value)) ?? null
  const c = coerceValue(prop.type, s.unit ? `${s.value} ${s.unit}` : s.value, s.exact ? '.' : decimal)
  return c.ok ? c.value : null
}
