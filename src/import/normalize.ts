/** Text helpers shared by the importer. */
import { AMOUNT, parseNumber, type Decimal } from '../domain/values.ts'

export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ /g, ' ')
    .replace(/[_/|:;,.!?"'„“”()[\]{}+*–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** What a rule calls the product's brand ("Hersteller / Marke = LEGO"). */
export const isBrandName = (name: string) => /^(hersteller|marke|hersteller marke|brand|manufacturer)$/.test(norm(name))

const UNIT_RE = /^(cm|mm|m|km|kg|g|l|ml|liter|€|eur|euro|w|kw|v|ah|mah|wh|h|min|db|db\(a\)|dba|zoll|"|inch|gb|tb|mb|hz|ghz|mhz|kwh\/a|kwh|lm|%|m²|qm|ps|°c|°)$/i

export function isUnit(s: string): boolean {
  return UNIT_RE.test(s.trim())
}

/** Longer is no name of a field; matching it could take very long. */
export const MAX_NAME = 300

/**
 * Splits a header into name and unit: "Breite (cm)" → ["Breite", "cm"],
 * "Gewicht kg" → ["Gewicht", "kg"], "Preis (€)" → ["Preis", "€"].
 */
export function splitUnit(header: string): { name: string; unit: string } {
  const h = header.trim()
  if (h.length > MAX_NAME) return { name: h, unit: '' }
  let m = h.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
  if (m && isUnit(m[2])) return { name: m[1].trim(), unit: m[2].trim() }
  m = h.match(/^(.*\S)\s+(\S+)$/)
  if (m && isUnit(m[2])) return { name: m[1].trim(), unit: m[2].trim() }
  m = h.match(/^(.*?)\s+in\s+(\S+)$/i)
  if (m && isUnit(m[2])) return { name: m[1].trim(), unit: m[2].trim() }
  return { name: h, unit: '' }
}

/** Other ways to write a unit. */
const UNIT_WORDS: Record<string, string> = {
  millimeter: 'mm',
  zentimeter: 'cm',
  centimeter: 'cm',
  meter: 'm',
  gramm: 'g',
  gram: 'g',
  kilogramm: 'kg',
  kilogram: 'kg',
  liter: 'l',
  zoll: 'inch',
  inches: 'inch',
  '"': 'inch',
  watt: 'w',
  volt: 'v',
  stunde: 'h',
  stunden: 'h',
  hour: 'h',
  hours: 'h',
  minute: 'min',
  minuten: 'min',
  minutes: 'min',
  'db(a)': 'db',
  dba: 'db',
  qm: 'm²',
  m2: 'm²',
  lumen: 'lm',
  hertz: 'hz',
  prozent: '%',
  percent: '%',
  std: 'h',
  'std.': 'h',
  'min.': 'min',
  lbs: 'lb',
  tonne: 't',
  tonnen: 't',
  kilo: 'kg',
  dezibel: 'db',
  eur: '€',
  euro: '€',
}
/** A unit in its one spelling: "Zentimeter" and "centimetres" are cm. */
export function unitWord(unit: string): string {
  const u = unit
    .trim()
    .toLowerCase()
    .replace(/(met|lit)re/, '$1er')
    .replace(/(er|gram)s$/, '$1')
  return Object.hasOwn(UNIT_WORDS, u) ? UNIT_WORDS[u] : u
}
/** Units people write that Propario does not convert. Only behind a number: in a name, "in" is a word. */
const MORE_UNITS = /^(in|ft|lbs?|oz|dm|mg|t)$/
/** The unit a number brings itself, as it is written: "1,95 m" → "m". Empty for "1,95" and "3 Stück". */
export function valueUnit(text: string): string {
  const unit = text.replace(/^.*\d[.,]*/s, '').trim()
  return isUnit(unitWord(unit)) || MORE_UNITS.test(unit.toLowerCase()) ? unit : ''
}
/** A unit to compare, without what it is counted for: "EUR / Monat" and "€" are the same, and so are "kWh/a" and "kWh". */
export function baseUnit(unit: string): string {
  const u = unitWord(unit.trim().split(/[\s/]/)[0])
  return u === 'in' ? 'inch' : u
}
/** Written out ("Zentimeter"), not as its sign. */
const isUnitWord = (s: string) => /^\p{L}{4,}$/u.test(s) && isUnit(unitWord(s))

/**
 * A name and the unit in brackets behind it. Without brackets it may be part of the name: "Höhe
 * min" is not a height in minutes.
 */
export function bracketUnit(name: string): { name: string; unit: string } {
  return /\)\s*$/.test(name) ? splitUnit(name) : { name: name.trim(), unit: '' }
}
/** A field's unit, also where only its name holds it ("Tiefe (mm)"). */
export const fieldUnit = (p: { name: string; unit: string }) => p.unit || bracketUnit(p.name).unit

const WORD_AFTER = new RegExp(String.raw`(${AMOUNT.source})(?:\s*[-–]\s*(${AMOUNT.source}))?\s*(?:[-–](?=\p{L}))?([^\s\d.,;:()–-][^\s.,;:()–-]*)?`, 'u')
/**
 * The word right after a text's first number, mostly its unit: "max. 35 cm deep", "40–60 cm" and
 * "1 279 cm" → "cm". Empty when none follows; a unit further on belongs to something else.
 */
export function wordAfterNumber(s: string): string {
  const [, first, second, word = ''] = s.slice(0, 1000).match(WORD_AFTER) ?? []
  // "800 – 0,8 m" is no range: the metres are not those of the 800.
  if (second && !((parseNumber(second, 'money') ?? 0) > (parseNumber(first, 'money') ?? 0))) return ''
  // "60 cm/600 mm", "60 cm*": the unit alone.
  return word.replace(/[!?/*]+$/, '').replace(/[/*]\d[\d.,]*$/, '')
}
/** The text a requirement's limit stands in: its words, or else its details. */
export const limitText = (label: string, description: string) => (/\d/.test(label) ? label : description)

/** Tokens of a name without units, for fuzzy matching of requirement labels to properties. */
export function nameTokens(s: string): string[] {
  const { name } = splitUnit(s)
  return norm(name)
    .split(' ')
    .filter((t) => t && !STOP.has(t) && !isUnit(t) && !/^\d+$/.test(t))
}

/** The same without the unit written out behind the number: "Tiefe max. 35 Zentimeter" asks about Tiefe, "mindestens 5 Stunden" about Stunden. */
export function askedTokens(label: string): string[] {
  const word = wordAfterNumber(label)
  const at = isUnitWord(word) ? label.indexOf(word, label.search(/\d/)) : -1
  const rest = at < 0 ? [] : nameTokens(label.slice(0, at) + label.slice(at + word.length))
  return rest.length ? rest : nameTokens(label)
}

const STOP = new Set([
  'max',
  'maximal',
  'maximale',
  'maximaler',
  'maximales',
  'maximum',
  'höchstens',
  'hoechstens',
  'min',
  'minimal',
  'minimale',
  'minimaler',
  'minimum',
  'mindestens',
  'mind',
  'bevorzugte',
  'bevorzugter',
  'bevorzugt',
  'gewünschte',
  'ideal',
  'ideale',
  'idealer',
  'die',
  'der',
  'das',
  'des',
  'ein',
  'eine',
  'von',
  'bis',
  'mit',
  'und',
  'oder',
  'ca',
  'the',
  'a',
  'an',
  'of',
  'at',
  'most',
  'least',
  'preferred',
  'up',
  'to',
])

/** Optional category suggestion for imported sheets (only a default; editable in the wizard). */
const CATEGORY_HINTS: [RegExp, string][] = [
  [/notebook|laptop|monitor|tablet|smartphone|handy|drucker|router|smartwatch|ebook|streaming|walkie/i, 'Elektronik'],
  [/tv|fernseh|soundbar|subwoofer|receiver|5\.1|bluetooth|kopfhörer|audio|lautsprecher/i, 'Audio & TV'],
  [/fahrrad|ebike|e-bike|helm|schloss/i, 'Fahrrad'],
  [/camping|isomatte|schlafsack|zelt|rucksack|outdoor|kühltasche/i, 'Camping & Outdoor'],
  [/wasch|kühl|staubsaug|bügel|küche|herd|ofen|spül|haarschneider|massage|bohrer|akku/i, 'Haushalt & Geräte'],
  [/schrank|schränk|tisch|bett|matratze|möbel|regal|sofa|stuhl|lampe|licht|boxen|weihnachtsbaum/i, 'Möbel & Einrichtung'],
  [/auto|kindersitz|leasing/i, 'Auto'],
  [/kaninchen|hamster|haustier|transportbox|stall/i, 'Haustiere'],
]

export function suggestCategory(name: string): string {
  for (const [re, cat] of CATEGORY_HINTS) if (re.test(name)) return cat
  return ''
}

/** Words that make a requirement a limit: "max. 40 cm" is at most, "mindestens 4" at least. */
export const LTE = /(^|\s)(max|maximal\w*|höchstens|bis|unter|kleiner|weniger|at most|up to|below|under|≤)(\s|\.|:|$)/i
export const GTE = /(^|\s)(min|mind|minimal\w*|mindestens|ab|über|größer|mehr als|at least|above|over|≥)(\s|\.|:|$)/i

const LIMIT = new RegExp(String.raw`(${AMOUNT.source})\s*(cm|mm|m|kg|g|l|w|kw|zoll|db)?(?![\w])`, 'i')
/**
 * A number field a requirement asks about, read from its words: "Maximale Tiefe 40 cm" →
 * field "Tiefe" in cm, rule ≤ 40. Only the name is sure; unit, direction and limit are taken
 * when the text states them.
 */
export function fieldFromRequirement(
  label: string,
  description = '',
  decimal: Decimal = '.',
): { name: string; unit: string; op?: 'lte' | 'gte'; value?: number } {
  const tokens = askedTokens(label)
  const name = tokens.length ? tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(' ') : label.trim()
  // The number stands at the beginning; matching a very long text could take seconds.
  const text = `${label} ${description}`.slice(0, 1000)
  const op = LTE.test(label) || (!GTE.test(label) && LTE.test(description)) ? 'lte' : GTE.test(text) ? 'gte' : undefined
  const m = limitText(label, description).slice(0, 1000).match(LIMIT)
  const value = m ? (parseNumber(m[1], decimal) ?? undefined) : undefined
  const word = wordAfterNumber(limitText(label, description))
  return {
    name,
    unit: (m?.[2] ?? (isUnitWord(word) ? unitWord(word) : '')).toLowerCase(),
    ...(op ? { op } : {}),
    ...(value !== undefined && Number.isFinite(value) ? { value } : {}),
  }
}
