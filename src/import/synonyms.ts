import type { Priority } from '../db/types'
import { MAX_NAME, norm } from './normalize'

/** Targets a spreadsheet column can be mapped to. */
export type FieldTarget =
  | 'brand'
  | 'model'
  | 'productType'
  | 'price'
  | 'priceNote'
  | 'gtin'
  | 'mpn'
  | 'retailer'
  | 'url'
  | 'imageUrl'
  | 'variant'
  | 'description'
  | 'comments'
  | 'foundBy'
  | 'candidate'
  | 'favoriteRank'
  | 'exclusionReason'
  | 'purchaseDate'
  | 'purchasePrice'
  | 'overall'
  | 'pros'
  | 'cons'
  | 'link'
  | 'personNote'
  | 'property'
  | 'ignore'

export const FIELD_TARGETS: FieldTarget[] = [
  'brand',
  'model',
  'productType',
  'price',
  'priceNote',
  'gtin',
  'mpn',
  'retailer',
  'url',
  'imageUrl',
  'variant',
  'description',
  'comments',
  'foundBy',
  'candidate',
  'favoriteRank',
  'exclusionReason',
  'purchaseDate',
  'purchasePrice',
  'overall',
  'pros',
  'cons',
  'link',
  'personNote',
  'property',
  'ignore',
]

/** What people decide, do or say about a product, never what it is: not taken from an AI's answer. */
export const DECISION_TARGETS: FieldTarget[] = ['candidate', 'favoriteRank', 'exclusionReason', 'purchaseDate', 'purchasePrice', 'foundBy']

/** Targets that hold one value per product; a second column for them becomes a property. */
export const SINGLE_TARGETS: FieldTarget[] = [
  'brand',
  'model',
  'productType',
  'price',
  'priceNote',
  'gtin',
  'mpn',
  'retailer',
  'url',
  'imageUrl',
  'variant',
  'foundBy',
  'candidate',
  'favoriteRank',
  'purchaseDate',
  'purchasePrice',
]

/** German and English header names (compared after `norm`). Includes the app's own export headers. */
const PRODUCT_SYNONYMS: Partial<Record<FieldTarget, string[]>> = {
  brand: ['anbieter', 'hersteller', 'marke', 'hersteller marke', 'brand', 'manufacturer', 'vendor', 'make'],
  model: ['system', 'modell', 'model', 'produkt', 'produktname', 'modell produktname', 'product', 'product name', 'model product name', 'bezeichnung', 'name'],
  productType: ['produktart', 'möbelart', 'product type', 'art', 'gerätetyp'],
  price: ['preis', 'price', 'kosten', 'cost', 'preis eur', 'price eur'],
  priceNote: ['preisnotiz', 'price note', 'preisstand'],
  gtin: ['gtin', 'ean', 'gtin ean', 'ean code', 'barcode'],
  mpn: ['mpn', 'herstellernummer', 'herstellerartikelnummer', 'manufacturer part no', 'part number', 'artikelnummer hersteller'],
  retailer: ['händler', 'haendler', 'shop', 'retailer', 'store', 'bezugsquelle', 'verkäufer', 'seller'],
  url: ['link', 'produktlink', 'url', 'product link', 'produktseite', 'webseite', 'website'],
  imageUrl: ['bild', 'produktbild', 'image', 'image url', 'product image', 'foto'],
  variant: ['variante', 'farbe variante', 'variant', 'colour variant', 'color variant'],
  description: ['beschreibung', 'kurzbeschreibung', 'description', 'short description'],
  comments: [
    'kommentar',
    'kommentare',
    'bemerkung',
    'bemerkungen',
    'anmerkung',
    'anmerkungen',
    'comment',
    'comments',
    'hinweise',
    'hinweise quellenlage',
    'notes',
  ],
  foundBy: ['gefunden von', 'found by', 'entdeckt von'],
  candidate: ['auswahl', 'einschätzung', 'favorit', 'favoritenstatus', 'candidate', 'selection', 'assessment', 'favorite status', 'shortlist'],
  favoriteRank: ['favoritenrang', 'rang', 'favorite rank', 'rank'],
  exclusionReason: ['ausschlussgrund', 'ausschluss kompromissgrund', 'ausschluss', 'exclusion reason', 'reason for exclusion'],
  purchaseDate: ['gekauft', 'kaufdatum', 'gekauft am', 'purchased', 'purchase date', 'bought'],
  purchasePrice: ['kaufpreis', 'tatsächlicher kaufpreis', 'purchase price', 'actual purchase price', 'actual price paid', 'paid'],
  overall: ['gesamteindruck', 'overall impression', 'overall'],
  pros: ['vorteile', 'pro', 'pros', 'advantages'],
  cons: ['nachteile', 'contra', 'cons', 'disadvantages'],
  // The verdicts column of "Copy for my AI" (src/domain/ai-export.ts `VERDICTS_COLUMN`): verdicts are given in
  // Propario, never read from a table. Only this exact header, so a workbook's own "Urteile" column stays a field.
  ignore: ['id', 'nr', '#', 'lfd nr', 'verdicts (A, B …)', 'urteile (A, B …)'],
}

export type ReqTarget = 'category' | 'label' | 'priority' | 'description' | 'rule' | 'ignore'

const REQ_SYNONYMS: Record<Exclude<ReqTarget, 'ignore'>, string[]> = {
  category: ['kategorie', 'category', 'bereich', 'gruppe'],
  label: ['anforderung', 'requirement', 'bezeichnung', 'kriterium', 'criterion', 'name'],
  priority: ['priorität', 'prioritaet', 'priority', 'prio'],
  description: ['details begründung', 'details', 'beschreibung', 'description', 'begründung', 'reason'],
  rule: ['regel', 'rule', 'grenzwert', 'wert', 'value', 'threshold', 'prüfung', 'check'],
}

/** Each table's names, normalised once: a pasted text asks for every one of its lines. */
const NAMES = new WeakMap<object, Map<string, string>>()
function namesOf(table: Partial<Record<string, string[]>>): Map<string, string> {
  let names = NAMES.get(table)
  if (!names) {
    names = new Map()
    for (const [target, list] of Object.entries(table)) for (const s of list ?? []) if (!names.has(norm(s))) names.set(norm(s), target)
    NAMES.set(table, names)
  }
  return names
}

function lookup<T extends string>(table: Partial<Record<T, string[]>>, header: string): T | null {
  // No name is that long, and the pattern below takes ever longer on many open brackets.
  if (header.length > MAX_NAME) return null
  const h = norm(header)
  if (!h) return null
  const target = namesOf(table).get(h)
  if (target) return target as T
  // header with a trailing unit, e.g. "Preis (€)" → "preis"
  const stripped = norm(header.replace(/\([^)]*\)/g, ''))
  if (stripped !== h) return lookup(table, stripped)
  return null
}

export function productTargetFor(header: string): FieldTarget | null {
  return lookup(PRODUCT_SYNONYMS, header)
}

export function reqTargetFor(header: string): ReqTarget | null {
  return lookup(REQ_SYNONYMS, header)
}

const PRIORITY_WORDS: [Priority, string[]][] = [
  ['must', ['muss', 'must', 'must have', 'muss kriterium', 'musskriterium', 'pflicht', 'zwingend', 'required']],
  // Degrees of a wish all count the same ("Nice to have").
  [
    'wish',
    [
      'wunsch',
      'wish',
      'nice to have',
      'kann',
      'could',
      'wünschenswert',
      'wäre schön',
      'wichtig',
      'important',
      'should',
      'should have',
      'soll',
      'sollte',
      'bonus',
      'option',
      'plus',
      'extra',
    ],
  ],
  [
    'exclusion',
    [
      'ausschluss',
      'ausschlusskriterium',
      'exclusion',
      'no go',
      'nogo',
      'ko',
      'k o',
      'knock out',
      'darf nicht',
      'must not',
      'must not have',
      'must have must not',
      'muss darf nicht',
    ],
  ],
  ['avoid', ['vermeiden', 'eher nicht', 'avoid', 'lieber nicht', 'better not', 'nice to have better not', 'wunsch lieber nicht', 'negativ']],
  ['info', ['info', 'information', 'offen', 'open', 'positiv', 'positive', 'favorit', 'favorite', 'referenz', 'reference', 'hinweis', 'notiz', 'note']],
]

export function priorityFor(text: string): Priority | null {
  const t = norm(text)
  for (const [p, words] of PRIORITY_WORDS) if (words.some((w) => norm(w) === t)) return p
  return null
}

/** Section headings below the product rows in hand-maintained sheets. */
export function sectionKind(text: string): 'requirements' | 'notes' | null {
  const t = norm(text)
  if (/(^|\s)(anforderungen|anforderung|requirements|kriterien)(\s|$)/.test(t)) return 'requirements'
  if (/^(aktuelles system|ehemaliges system|links|notizen|notes|quellen|sources|verfügbarkeit|recherche)/.test(t)) return 'notes'
  return null
}
