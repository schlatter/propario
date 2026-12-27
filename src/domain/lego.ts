/**
 * What only LEGO sets need: their set number, the fields people compare them by, and the page of
 * the set database Brickset, read when someone asks for it (lego.com refuses automated access).
 * No data of its own: the number is the product's part number, the rest are ordinary fields.
 */
import type { Product, PropertyDef } from '../db/types'
import { isValidGtin, type ProductFacts, type Spec } from '../shared/product-facts.ts'
import { isPartsList } from '../shared/set-figures.ts'
import { makeProperty } from '../db/factories.ts'
import { MAX_NAME, norm, splitUnit } from '../import/normalize.ts'

/** The set number in an address of lego.com or Brickset; a variant ("-3") stays when it is not the first. */
export function setNumberInUrl(url: string): string {
  try {
    const u = new URL(url)
    const host = u.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'lego.com') return u.pathname.match(/^(?:\/[a-z]{2}-[a-z]{2})?\/product\/(?:[^/]*-)?(\d{4,7})\/?$/i)?.[1] ?? ''
    if (host === 'brickset.com') return plainNumber(u.pathname.match(/^\/sets\/(\d{3,7}-\d{1,2})(?:\/|$)/)?.[1] ?? '')
  } catch {
    /* not an address */
  }
  return ''
}
const plainNumber = (n: string) => n.replace(/-1$/, '')

/** A brand decides when there is one: a lamp "for LEGO 10316" is no set. */
export function isLego(p: Pick<Product, 'brand' | 'model' | 'url'>): boolean {
  if (setNumberInUrl(p.url ?? '')) return true
  return /^lego(?![\p{L}\p{N}])/iu.test((p.brand?.trim() || p.model || '').trim())
}

/**
 * A LEGO product's set number: from its address, its part number, or its name when exactly one
 * number of five digits stands there that counts no pieces (four may be a year). '' when not sure.
 * Shops often give LEGO's own seven-digit article number as part number: that is no set number.
 */
export function setNumber(p: Pick<Product, 'brand' | 'model' | 'mpn' | 'url'>): string {
  if (!isLego(p)) return ''
  const inUrl = setNumberInUrl(p.url ?? '')
  if (inUrl) return inUrl
  const inName = new Set(
    (p.model ?? '').match(/(?<![\p{L}\p{N}.,-])\d{5}(?![\p{L}\p{N}]|[.,-]\d|[\s-]*(?:teil|tlg|piece|pcs|parts|stück|steine|bricks))/giu) ?? [],
  )
  const named = inName.size === 1 ? [...inName][0] : ''
  const mpn = (p.mpn ?? '').trim()
  if (!/^\d{4,6}(-\d{1,2})?$/.test(mpn)) return named
  // A shop's own number beside another one in the name: neither is sure.
  return named && named !== mpn.replace(/-.*$/, '') ? '' : plainNumber(mpn)
}

/** The number as Brickset and BrickLink write it: the first variant is "-1". */
const withVariant = (n: string) => (n.includes('-') ? n : `${n}-1`)
export const bricksetUrl = (n: string) => `https://brickset.com/sets/${withVariant(n)}/`
export const bricksetPartsUrl = (n: string) => `https://brickset.com/inventories/${withVariant(n)}`
export const bricklinkUrl = (n: string) => `https://www.bricklink.com/v2/catalog/catalogitem.page?S=${withVariant(n)}`
export const legoSearchUrl = (n: string) => `https://www.lego.com/de-de/search?q=${n.replace(/-\d+$/, '')}`

/** The fields sets are compared by; their names are texts (`m.lego`). The year is text: a number would be shown as "2,023". */
export const LEGO_FIELDS = [
  { key: 'pieces', type: 'number' },
  { key: 'price-per-piece', type: 'number' },
  { key: 'minifigures', type: 'number' },
  { key: 'figures', type: 'text' },
  { key: 'theme', type: 'text' },
  { key: 'subtheme', type: 'text' },
  { key: 'released', type: 'text' },
  { key: 'ages', type: 'text' },
] as const
export type LegoField = (typeof LEGO_FIELDS)[number]['key']

/** Filled when a comparison has a field for it, but not added: the number is the part number already. */
type KnownField = LegoField | 'set-number' | 'rrp'

/** What a set's fields are called elsewhere, after `norm` and without a unit. */
const NAMES: Record<KnownField, string[]> = {
  'set-number': ['setnummer', 'set nummer', 'set nr', 'setnr', 'lego nummer', 'lego setnummer', 'set number', 'set no'],
  rrp: ['uvp', 'uvp lego', 'lego uvp', 'unverbindliche preisempfehlung', 'rrp', 'msrp', 'list price', 'listenpreis'],
  pieces: ['teile', 'teileanzahl', 'teilezahl', 'anzahl teile', 'anzahl der teile', 'pieces', 'piece count', 'number of pieces'],
  'price-per-piece': ['preis pro teil', 'preis je teil', 'teilepreis', 'price per piece', 'price per part'],
  minifigures: ['minifiguren', 'minifigs', 'minifigures', 'figuren', 'anzahl figuren', 'anzahl der figuren', 'anzahl minifiguren', 'anzahl der minifiguren'],
  figures: [
    'weitere figuren',
    'andere figuren',
    'sonstige figuren',
    'other figures',
    'further figures',
    'tiere und wesen',
    'tiere & wesen',
    'animals and creatures',
  ],
  theme: ['themenwelt', 'thema', 'theme'],
  subtheme: ['unterthema', 'subtheme'],
  released: ['erscheinungsjahr', 'year released', 'release year'],
  ages: ['altersempfehlung', 'age range', 'recommended age'],
}
/** Which LEGO field a name means. For LEGO products only: other data sheets use the same words for different things. */
export function legoField(name: string): KnownField | undefined {
  // "Teileanzahl (Stk.)": a count's unit is no unit elsewhere, so an import leaves it in the name.
  if (name.length > MAX_NAME) return undefined
  const n = norm(splitUnit(name.replace(/\s*\((stk|stück|st|pcs)\.?\)\s*$/i, '')).name)
  return (Object.keys(NAMES) as KnownField[]).find((key) => NAMES[key].includes(n))
}
/** The unit to read a line in for a LEGO field: a count fits whatever its unit ("Stück"), a price in € also a field in "EUR" or without a unit. */
export function legoUnit(key: string, unit: string, lineUnit = ''): string {
  if (key === 'pieces' || key === 'minifigures') return ''
  return key === 'rrp' && lineUnit === '€' && /^(eur|euro)?$/i.test(unit.trim()) ? '€' : unit
}

/** The LEGO fields a comparison lacks, whatever its own are called ("Teile", "Piece count"). */
export function missingLegoFields(properties: Pick<PropertyDef, 'name'>[]) {
  const there = new Set(properties.map((p) => legoField(p.name)))
  return LEGO_FIELDS.filter((f) => !there.has(f.key))
}

/** Those fields, ready to add. The price per piece is worked out, in cents, from the price and the field that counts the pieces. */
export function makeLegoFields(projectId: string, properties: PropertyDef[], names: Record<LegoField, string>): PropertyDef[] {
  const made = missingLegoFields(properties).map(({ key, type }) => makeProperty(projectId, { name: names[key], type }))
  const pieces = [...properties, ...made].find((p) => legoField(p.name) === 'pieces')
  return made.map((p) =>
    legoField(p.name) !== 'price-per-piece'
      ? p
      : { ...p, unit: 'ct', better: 'lower', formula: pieces && !pieces.formula ? { a: 'price', op: '/', b: pieces.id, factor: 100 } : null },
  )
}

/** Lines of a Brickset page worth keeping, by its label; the packed weight, tags and ratings are not. */
const KEEP = ['Theme', 'Subtheme', 'Year released', 'Age range', 'Launch/exit', 'Model size']
const COUNTS = ['Pieces', 'Minifigs']

/**
 * A set's Brickset page as product facts: the set's data, without what the page says about
 * itself, the box or the list price as if it were an offer. Null when the page is not that
 * set's (a search, an error). A parts list says nothing here (`readSetFigures`). Facts of any other page stay as they are.
 */
export function readableFacts(url: string, facts: ProductFacts): ProductFacts | null {
  if (isPartsList(url)) return {}
  if (!/^https?:\/\/(www\.)?brickset\.com\/sets\//i.test(url)) return facts
  const line = (name: string) => facts.specs?.find((s) => s.name === name)?.value ?? ''
  // Some numbers have letters ("K34432-1"); the page's own line says it then.
  const number = plainNumber(line('Number').match(/^[A-Z0-9]{3,12}-\d{1,2}$/i)?.[0] ?? '')
  const asked = setNumberInUrl(url)
  if (!number || (asked && asked !== number)) return null
  const specs: Spec[] = [{ name: 'Set number', value: number, exact: true, table: true }]
  for (const name of COUNTS) {
    // "21 , all unique to this set": the number the line starts with.
    const n = line(name)
      .match(/^\d[\d,]*/)?.[0]
      .replace(/,/g, '')
    if (n) specs.push({ name, value: n, exact: true, table: true })
  }
  for (const name of KEEP) if (line(name) && !line(name).includes('{')) specs.push({ name, value: line(name), table: true })
  // "£39.99, $44.99, €44.99": the euro price, as prices here are in euros; without one the line as it is.
  const euros = line('RRP')
    .match(/€\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?![.,]?\d)/)?.[1]
    .replace(/,/g, '')
  if (euros) specs.push({ name: 'RRP', value: euros, unit: '€', exact: true, table: true })
  else if (line('RRP')) specs.push({ name: 'RRP', value: line('RRP'), table: true })
  const ean = line('Barcodes').match(/EAN:\s*(\d{13})(?!\d)/)?.[1] ?? ''
  const name = line('Name') || facts.name
  return { brand: 'LEGO', mpn: number, ...(name ? { name } : {}), ...(isValidGtin(ean) ? { gtin: ean } : {}), specs }
}
