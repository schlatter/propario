/**
 * The records the server stores and the browser caches, and how changes to them are
 * described, merged and checked. Shared by both sides so they cannot disagree.
 *
 * A change either creates a record (`record`, complete) or patches one (`patch`, only the
 * fields that changed). Patches merge field by field, so two people editing different fields
 * of the same product do not overwrite each other. `values` and `checks` merge one level
 * deeper (per custom field / per requirement); `null` there removes the entry.
 */
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../db/factories.ts'
import {
  CONDITION_OPS,
  EXCLUSION_CATEGORIES,
  FORMULA_OPS,
  MAX_PARTS,
  PICTURE_VIEWS,
  PRIORITIES,
  PROJECT_STATUSES,
  PROPERTY_TYPES,
  type Product,
  type Project,
  type PropertyDef,
  type Requirement,
} from '../db/types.ts'
import { isGuestId, UUID } from './ids.ts'
import { SCALE_RANGE } from './review-scales.ts'

export const KINDS = ['projects', 'products', 'properties', 'requirements'] as const
export type Kind = (typeof KINDS)[number]

export type RecordOf<K extends Kind> = K extends 'projects' ? Project : K extends 'products' ? Product : K extends 'properties' ? PropertyDef : Requirement

export type AnyRecord = Project | Product | PropertyDef | Requirement

/** The project a record belongs to (a project belongs to itself). */
export const projectIdOf = (kind: Kind, r: { id: string; projectId?: string }) => (kind === 'projects' ? r.id : r.projectId!)

export type Change =
  | { op: 'create'; kind: Kind; record: AnyRecord }
  | { op: 'patch'; kind: Kind; id: string; projectId: string; patch: Record<string, unknown> }
  | { op: 'delete'; kind: Kind; id: string; projectId: string }

/** Fields merged per key instead of replaced as a whole. */
export const DEEP = new Set(['values', 'checks', 'votes', 'favorites', 'rankings', 'views'])

/** Fields where each person writes only their own entry, keyed by account. */
export const PERSONAL = ['votes', 'favorites', 'rankings'] as const

/** The record without what guests said in it: a copy never takes that along (server/guests.ts). */
export function withoutGuests<T extends object>(record: T): T {
  const r = record as Record<string, unknown>
  const better: Record<string, unknown> = {}
  for (const key of PERSONAL) {
    const entries = Object.entries((r[key] as object | undefined) ?? {})
    if (entries.some(([id]) => isGuestId(id))) better[key] = Object.fromEntries(entries.filter(([id]) => !isGuestId(id)))
  }
  return Object.keys(better).length ? { ...record, ...better } : record
}

export function applyPatch<T extends object>(record: T, patch: Record<string, unknown>): T {
  const next = { ...record } as Record<string, unknown>
  for (const [key, value] of Object.entries(patch)) {
    if (DEEP.has(key) && value && typeof value === 'object' && !Array.isArray(value)) {
      const inner: Record<string, unknown> = { ...((next[key] as Record<string, unknown>) ?? {}) }
      for (const [k, v] of Object.entries(value)) {
        if (v === null) delete inner[k]
        else inner[k] = v
      }
      next[key] = inner
    } else next[key] = value
  }
  return next as T
}

// ---------- validation (used by the server on every write) ----------

const TEMPLATES: Record<Kind, Record<string, unknown>> = {
  projects: makeProject() as unknown as Record<string, unknown>,
  products: makeProduct('00000000-0000-4000-8000-000000000000') as unknown as Record<string, unknown>,
  properties: makeProperty('00000000-0000-4000-8000-000000000000') as unknown as Record<string, unknown>,
  requirements: makeRequirement('00000000-0000-4000-8000-000000000000') as unknown as Record<string, unknown>,
}

/** Fields that are null by default, with the type they have when set. */
const NULLABLE: Record<string, string> = {
  budget: 'number',
  budgetMin: 'number',
  price: 'number',
  favoriteRank: 'number',
  decisionProductId: 'string',
  condition: 'object',
  drawing: 'object',
  formula: 'object',
}
const URL_FIELDS = new Set(['url', 'imageUrl'])
const MAX_STRING = 50_000
const MAX_JSON = 512 * 1024

/** Whether a stored record would be too large; asked again after each change is merged in. */
export const tooLarge = (record: object, max = MAX_JSON) => JSON.stringify(sharedPart(record)).length > max

/** What only the owner may still add to, so nobody who fills a record can lock them out of it. */
export const OWNER_MAX_JSON = 2 * MAX_JSON

/** What the size counts: one person's votes or ranking, or the time of a change, never block the others. */
export const sharedPart = (record: object) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'updatedAt' && !(PERSONAL as readonly string[]).includes(key)))

/** Further pictures per product, besides the main one. */
export const MAX_PICTURES = 8

export const IMAGE_PATH = /^\/api\/images\/[0-9a-f-]{36}$/

/** Shapes of the list entries inside a product: field → type ('number?' = number or null). */
const ITEM_SHAPES: Record<string, Record<string, string>> = {
  offers: { id: 'string', shop: 'string', price: 'number?', shipping: 'number?', date: 'string', url: 'string' },
  reviews: { id: 'string', source: 'string', about: 'string', value: 'number?', scale: 'string', count: 'number?', date: 'string', url: 'string' },
}
const MAX_ITEMS = 50
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Checks the entries of `offers` or `reviews`: exactly the known fields, right types, sane values. */
function checkItems(key: string, list: unknown[]): string | null {
  const shape = ITEM_SHAPES[key]
  if (list.length > MAX_ITEMS) return `${key}: at most ${MAX_ITEMS} entries`
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return `${key}: entries must be objects`
    const it = item as Record<string, unknown>
    if (Object.keys(it).length !== Object.keys(shape).length) return `${key}: unexpected fields`
    for (const [f, type] of Object.entries(shape)) {
      const v = it[f]
      const ok = type === 'number?' ? v === null || (typeof v === 'number' && Number.isFinite(v)) : typeof v === type
      if (!ok) return `${key}.${f} must be ${type === 'number?' ? 'a number or null' : type}`
      if (typeof v === 'string' && v.length > 500) return `${key}.${f} is too long`
    }
    if (!UUID.test(String(it.id))) return `${key}.id must be a UUID`
    if (it.url !== '' && !/^https?:\/\//i.test(String(it.url))) return `${key}.url must be an http(s) link`
    if (it.date !== '' && !ISO_DATE.test(String(it.date))) return `${key}.date must be yyyy-mm-dd`
    if (key === 'offers' && ((it.price as number) < 0 || (it.shipping as number) < 0)) return 'offers: prices cannot be negative'
    if (key === 'reviews') {
      if (!Object.hasOwn(SCALE_RANGE, String(it.scale))) return 'reviews.scale is unknown'
      if (it.about !== 'product' && it.about !== 'shop') return 'reviews.about must be product or shop'
      if (it.count !== null && (!Number.isInteger(it.count) || (it.count as number) < 0)) return 'reviews.count must be a whole number'
    }
  }
  return null
}

function kindOfValue(v: unknown) {
  return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
}

function checkStrings(v: unknown, depth = 0): boolean {
  if (depth > 6) return false
  if (typeof v === 'string') return v.length <= MAX_STRING
  if (Array.isArray(v)) return v.length <= 5000 && v.every((x) => checkStrings(x, depth + 1))
  if (v && typeof v === 'object') return Object.entries(v).every(([k, x]) => k.length <= 500 && checkStrings(x, depth + 1))
  return typeof v !== 'function'
}

const isPlain = (v: unknown) => v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const isText = (v: unknown) => typeof v === 'string'
const isMap = (value: unknown, entry: (v: unknown) => boolean) => isObject(value) && Object.values(value).every(entry)
const isTexts = (value: unknown) => Array.isArray(value) && value.every(isText)
const isDate = (v: unknown) => isText(v) && !Number.isNaN(Date.parse(v as string))
const isStars = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 5)
const isMaybe = (ok: (v: unknown) => boolean) => (v: unknown) => v === undefined || ok(v)
const isNumberOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
const isFlag = (v: unknown) => typeof v === 'boolean'

/** A rating as the pages show it; older records may lack the note. */
function isRating(v: unknown): boolean {
  if (!isObject(v)) return false
  const { person, stars, note } = v
  return [person, note].every(isMaybe(isText)) && isMaybe(isStars)(stars)
}

/** What pages rely on inside a purchase and a table's view. */
type Shape = Record<string, (v: unknown) => boolean>
const PURCHASE: Shape = {
  status: (v) => ['none', 'ordered', 'purchased'].includes(v as string),
  date: isText,
  price: isNumberOrNull,
  retailer: isText,
  note: isText,
}
const TABLE_VIEW: Shape = {
  hiddenColumns: isTexts,
  columnWidths: (v) => isMap(v, (w) => typeof w === 'number'),
  columnOrder: isMaybe(isTexts),
  sort: isMaybe((v) => isObject(v) && isText(v.column) && (v.dir === 'asc' || v.dir === 'desc')),
  hideExcluded: isFlag,
  hideBought: isMaybe(isFlag),
}
const hasShape = (shape: Shape) => (v: unknown) => isObject(v) && Object.entries(shape).every(([key, ok]) => ok(v[key]))

/** Anything as a text that may be stored: nothing somebody wrote is thrown away for having the wrong type. */
const asText = (v: unknown) => (typeof v === 'string' ? v : v === null || v === undefined ? '' : (JSON.stringify(v) ?? '')).slice(0, MAX_STRING)
const mapOf = (v: unknown) => (isObject(v) ? v : {})
const mapEach = (v: unknown, f: (x: unknown) => unknown) => Object.fromEntries(Object.entries(mapOf(v)).map(([k, x]) => [k, f(x)]))

/** Keeps every part that is right; a wrong one becomes its default, or its text where a text belongs. */
const fixShape = (shape: Shape, base: unknown) => (v: unknown) => {
  const out: Record<string, unknown> = { ...(structuredClone(base) as object), ...mapOf(v) }
  for (const [key, ok] of Object.entries(shape)) {
    if (ok(out[key])) continue
    const fallback = (base as Record<string, unknown>)[key]
    if (fallback === undefined) delete out[key]
    else out[key] = shape[key] === isText ? asText(out[key]) : structuredClone(fallback)
  }
  return out
}

function fixRating(v: unknown) {
  if (!isObject(v)) return { person: '', stars: null, note: asText(v) }
  const { person, stars = null, note } = v
  // Stars that are none stay readable in the note.
  return isStars(stars)
    ? { person: asText(person), stars, note: asText(note) }
    : { person: asText(person), stars: null, note: asText(`${asText(stars)} ${asText(note)}`.trim()) }
}

function fixPurchase(v: unknown) {
  const out = fixShape(PURCHASE, TEMPLATES.products.purchase)(v)
  // A price that is no number ("450 €") stays readable in the note.
  if (!isNumberOrNull(mapOf(v).price ?? null)) out.note = asText(`${asText(mapOf(v).price)} ${out.note}`.trim())
  return out
}

/** Not "now": what has no valid date is not new. */
const NO_DATE = new Date(0).toISOString()
const isDateKey = (key: string) => key === 'createdAt' || key === 'updatedAt'

/**
 * What pages rely on beyond the type of a field: when it is right, what to say when it is not, and
 * how `repair` makes it right without losing what somebody wrote.
 */
const RELIED_ON: Record<string, { ok: (v: unknown) => boolean; say: string; fix: (v: unknown) => unknown }> = {
  createdAt: { ok: isDate, say: 'a date', fix: () => NO_DATE },
  updatedAt: { ok: isDate, say: 'a date', fix: () => NO_DATE },
  values: { ok: (v) => isMap(v, isPlain), say: 'text, numbers, yes/no or nothing', fix: (v) => mapEach(v, (x) => (isPlain(x) ? x : asText(x))) },
  extra: { ok: (v) => isMap(v, isText), say: 'text', fix: (v) => mapEach(v, asText) },
  checks: {
    ok: (v) => isMap(v, (x) => x === 'pass' || x === 'fail'),
    say: 'pass or fail',
    fix: (v) => Object.fromEntries(Object.entries(mapOf(v)).filter(([, x]) => x === 'pass' || x === 'fail')),
  },
  ratings: {
    ok: (v) => Array.isArray(v) && v.every(isRating),
    say: 'a person, 0 to 5 whole stars and a note',
    fix: (v) => (Array.isArray(v) ? v.filter((x) => x !== null).map(fixRating) : []),
  },
  status: { ok: (v) => (PROJECT_STATUSES as unknown[]).includes(v), say: 'a known status', fix: () => 'research' },
  priority: { ok: (v) => (PRIORITIES as unknown[]).includes(v), say: 'a known priority', fix: () => 'info' },
  type: { ok: (v) => (PROPERTY_TYPES as unknown[]).includes(v), say: 'a known type', fix: () => 'text' },
  options: { ok: isTexts, say: 'a list of texts', fix: (v) => (Array.isArray(v) ? v.map(asText) : []) },
  purchase: { ok: hasShape(PURCHASE), say: 'a status, a date, a price, a shop and a note', fix: fixPurchase },
  tableView: { ok: hasShape(TABLE_VIEW), say: 'columns, their widths and order', fix: fixShape(TABLE_VIEW, TEMPLATES.projects.tableView) },
}

/**
 * Completes a record from an old backup or from before a rule existed, and makes right what pages
 * rely on. A sound record stays the same object.
 */
export function repair<T extends object>(kind: Kind, record: T): T {
  const r = record as Record<string, unknown>
  const better: Record<string, unknown> = {}
  for (const [key, standard] of Object.entries(TEMPLATES[kind])) {
    if (key === 'id' || key === 'projectId') continue
    const rule = Object.hasOwn(RELIED_ON, key) ? RELIED_ON[key] : undefined
    if (rule ? !rule.ok(r[key]) : r[key] === undefined)
      better[key] = rule && (r[key] !== undefined || isDateKey(key)) ? rule.fix(r[key]) : structuredClone(standard)
  }
  return Object.keys(better).length ? { ...record, ...better } : record
}

/**
 * Checks fields against the shape of a fresh record: only known fields, each with the same JSON
 * type as its default, ids are UUIDs, links are http(s), images point to this server.
 * Returns an error text or null.
 */
export function checkFields(kind: Kind, fields: Record<string, unknown>): string | null {
  const template = TEMPLATES[kind]
  for (const [key, value] of Object.entries(fields)) {
    if (!Object.hasOwn(template, key)) return `unknown field ${key}`
    const expected = NULLABLE[key] ?? kindOfValue(template[key])
    const actual = kindOfValue(value)
    if (actual !== expected && !(key in NULLABLE && actual === 'null')) return `field ${key} must be ${expected}`
    if (actual === 'number' && !Number.isFinite(value)) return `field ${key} must be a finite number`
    if ((key === 'id' || key === 'projectId') && !UUID.test(String(value))) return `field ${key} must be a UUID`
    if (Object.hasOwn(RELIED_ON, key) && !RELIED_ON[key].ok(value)) return `field ${key} must be ${RELIED_ON[key].say}`
    if (URL_FIELDS.has(key) && value !== '' && !/^https?:\/\//i.test(String(value))) return `field ${key} must be an http(s) link`
    if (key === 'image' && value !== '' && !IMAGE_PATH.test(String(value))) return 'field image must point to this server'
    if (key === 'images' && ((value as unknown[]).length > MAX_PICTURES || !(value as unknown[]).every((v) => typeof v === 'string' && IMAGE_PATH.test(v))))
      return `images: at most ${MAX_PICTURES} pictures from this server`
    if (key === 'better' && !['', 'lower', 'higher'].includes(String(value))) return 'field better must be lower or higher'
    if (key === 'condition' && value !== null && !isCondition(value)) return 'field condition must be a target, a comparison and a value'
    if (key === 'formula' && value !== null && !isFormula(value)) return 'field formula must be two parts, how they are combined and a factor'
    if ((key === 'budget' || key === 'budgetMin') && value !== null && (value as number) < 0) return `field ${key} cannot be negative`
    if ((key === 'budgetPriority' || key === 'budgetMinPriority') && !(PRIORITIES as unknown[]).includes(value)) return `field ${key} is not a priority`
    if (key === 'priceReference' && value !== '' && !UUID.test(String(value))) return 'field priceReference must be a product id'
    if (key === 'exclusionCategory' && value !== '' && !(EXCLUSION_CATEGORIES as unknown[]).includes(value)) return 'field exclusionCategory is unknown'
    if (key === 'gtin' && value !== '' && !/^\d{1,14}$/.test(String(value))) return 'field gtin must be up to 14 digits'
    if (key === 'mpn' && String(value).length > 64) return 'field mpn is too long'
    if (key === 'ownedFrom' && value !== '' && !UUID.test(String(value))) return 'field ownedFrom must be a product id'
    if (key === 'priceDate' && value !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return 'field priceDate must be yyyy-mm-dd'
    if (key === 'links' && !(value as unknown[]).every((l) => typeof l === 'string' && /^https?:\/\//i.test(l))) return 'links must be http(s)'
    if (key in ITEM_SHAPES) {
      const err = checkItems(key, value as unknown[])
      if (err) return err
    }
    if (key === 'purchase') {
      for (const d of ['returnUntil', 'warrantyUntil', 'receivedOn', 'retiredOn']) {
        const v = (value as Record<string, unknown>)[d]
        if (v !== undefined && (typeof v !== 'string' || (v !== '' && !ISO_DATE.test(v)))) return `purchase.${d} must be yyyy-mm-dd`
      }
      const privateSale = (value as Record<string, unknown>).privateSale
      if (privateSale !== undefined && typeof privateSale !== 'boolean') return 'purchase.privateSale must be true or false'
    }
    if (key === 'votes' && !Object.entries(value as object).every(([k, v]) => UUID.test(k) && (v === 'like' || v === 'neutral' || v === 'dislike')))
      return 'votes must be like, neutral or dislike per account'
    if (key === 'favorites' && !Object.entries(value as object).every(([k, v]) => UUID.test(k) && typeof v === 'boolean'))
      return 'favorites must be true or false per account'
    if (key === 'rankings' && !Object.entries(value as object).every(([k, v]) => UUID.test(k) && isRanking(v)))
      return 'rankings must be a duel tournament per account'
    if (key === 'candidate' && !['open', 'checked', 'excluded', 'favorite'].includes(String(value))) return 'field candidate is unknown'
    if (key === 'shape' && !((value as unknown[]).length <= MAX_PARTS && (value as unknown[]).every(isShapePart)))
      return `shape: at most ${MAX_PARTS} parts, each width, height and depth in cm`
    if (key === 'drawing' && value !== null && !isDrawing(value)) return 'drawing: a picture from this server with its front and side view'
    if (key === 'views' && !Object.entries(value as object).every(([k, v]) => (PICTURE_VIEWS as string[]).includes(k) && isViewPicture(v)))
      return 'views: front, side or back, each a picture from this server with an optional crop'
    if (!checkStrings(value)) return `field ${key} is too large or too deep`
  }
  // Votes and rankings are bounded by their own shape, one entry per account.
  if (tooLarge(fields, OWNER_MAX_JSON)) return 'record too large' // for all but the owner less: server/store.ts
  return null
}

/** An automatic check: the price, the brand or a field, a known comparison and a plain value. */
function isCondition(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const { target, op, value } = v as Record<string, unknown>
  if (!target || typeof target !== 'object') return false
  const t = target as Record<string, unknown>
  return (
    (t.kind === 'price' || t.kind === 'brand' || (t.kind === 'property' && typeof t.propertyId === 'string' && UUID.test(t.propertyId))) &&
    (CONDITION_OPS as readonly unknown[]).includes(op) &&
    (value === undefined || value === null || ['string', 'number', 'boolean'].includes(typeof value))
  )
}

/** A calculation: exactly two parts (the price or a field), an operation and a factor. */
function isFormula(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Record<string, unknown>
  const part = (x: unknown) => x === 'price' || (typeof x === 'string' && UUID.test(x))
  return (
    Object.keys(r).length === 4 &&
    part(r.a) &&
    part(r.b) &&
    (FORMULA_OPS as readonly unknown[]).includes(r.op) &&
    typeof r.factor === 'number' &&
    Number.isFinite(r.factor) &&
    r.factor !== 0
  )
}

const MAX_RANKED = 1000
/** At least what src/domain/duel.ts keeps (`KEPT`). */
const MAX_PAST = 5

/** One part of a product's form: exactly width, height and depth, each more than 0 and at most 10 m. */
export function isShapePart(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Record<string, unknown>
  const cm = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 1000
  return Object.keys(r).length === 3 && cm(r.w) && cm(r.h) && cm(r.d)
}

/** A marked view: a picture of this server and, when set, a crop inside it (shares 0 … 1). */
function isViewPicture(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Record<string, unknown>
  const keys = Object.keys(r)
  return (
    (keys.length === 2 || (keys.length === 3 && 'quad' in r && isQuad(r.quad))) &&
    typeof r.src === 'string' &&
    IMAGE_PATH.test(r.src) &&
    (r.crop === null || isCrop(r.crop))
  )
}

/** Four corners of a side in a photo, each a point inside the picture. */
function isQuad(v: unknown): boolean {
  const share = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1
  return (
    Array.isArray(v) &&
    v.length === 4 &&
    v.every(
      (p) => p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).length === 2 && share((p as { x: unknown }).x) && share((p as { y: unknown }).y),
    )
  )
}

/** A part of a picture: shares 0 … 1, inside the picture, not empty. */
function isCrop(v: unknown): boolean {
  const c = v as Record<string, unknown>
  if (!c || typeof c !== 'object' || Array.isArray(c) || Object.keys(c).length !== 4) return false
  const share = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1
  return (
    share(c.x) &&
    share(c.y) &&
    share(c.w) &&
    share(c.h) &&
    (c.w as number) > 0 &&
    (c.h as number) > 0 &&
    (c.x as number) + (c.w as number) <= 1.0001 &&
    (c.y as number) + (c.h as number) <= 1.0001
  )
}

/** A dimension drawing: one of the product's pictures with its front and side view (each found or set, or none). */
export function isDrawing(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Record<string, unknown>
  return (
    Object.keys(r).length === 3 &&
    typeof r.src === 'string' &&
    IMAGE_PATH.test(r.src) &&
    (r.front === null || isCrop(r.front)) &&
    (r.side === null || isCrop(r.side))
  )
}

/**
 * A tournament as src/domain/duel.ts keeps it: the drawn product ids and the duels as
 * [winner, loser]. The order and two positions of a ranking from before 0.29 are still taken,
 * so older records and exports stay whole.
 */
function isRanking(v: unknown): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const r = v as Record<string, unknown>
  const only = (...keys: string[]) => Object.keys(r).every((k) => keys.includes(k))
  const ids = (list: unknown) => Array.isArray(list) && list.length <= MAX_RANKED && list.every((id) => typeof id === 'string' && UUID.test(id))
  const pos = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_RANKED
  if ('order' in r) return only('order', 'settled', 'next') && ids(r.order) && pos(r.settled) && pos(r.next)
  const duels = (list: unknown) =>
    Array.isArray(list) && list.length <= MAX_RANKED && list.every((x) => ids(x) && (x as string[]).length === 2 && (x as string[])[0] !== (x as string[])[1])
  /** A replaced tournament (src/domain/duel.ts `restart`). */
  const earlier = (x: unknown) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return false
    const t = x as Record<string, unknown>
    return (
      Object.keys(t).every((k) => ['until', 'seeds', 'results', 'out'].includes(k)) &&
      typeof t.until === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(t.until) &&
      ids(t.seeds) &&
      duels(t.results) &&
      ids(t.out)
    )
  }
  return (
    only('seeds', 'results', 'past') &&
    ids(r.seeds) &&
    duels(r.results) &&
    (r.past === undefined || (Array.isArray(r.past) && r.past.length <= MAX_PAST && r.past.every(earlier)))
  )
}

/** Structural check of one change as it arrives from a client. */
export function checkChange(c: unknown): string | null {
  if (!c || typeof c !== 'object') return 'change must be an object'
  const ch = c as Record<string, unknown>
  if (!KINDS.includes(ch.kind as Kind)) return 'unknown kind'
  const kind = ch.kind as Kind
  if (ch.op === 'create') {
    const r = ch.record as Record<string, unknown> | undefined
    if (!r || typeof r !== 'object' || Array.isArray(r)) return 'record must be an object'
    if (typeof r.id !== 'string') return 'record needs an id'
    if (kind !== 'projects' && typeof r.projectId !== 'string') return 'record needs a projectId'
    return checkFields(kind, r)
  }
  if (ch.op === 'patch' || ch.op === 'delete') {
    if (typeof ch.id !== 'string' || !UUID.test(ch.id)) return 'id must be a UUID'
    if (typeof ch.projectId !== 'string' || !UUID.test(ch.projectId)) return 'projectId must be a UUID'
    if (ch.op === 'patch') {
      const patch = ch.patch as Record<string, unknown> | undefined
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return 'patch must be an object'
      if ('id' in patch || 'projectId' in patch) return 'id and projectId cannot change'
      // values/checks patches may carry null to remove an entry. The field itself is always an
      // object: anything else would replace the whole map, everyone's entries in it included.
      const plain = { ...patch }
      for (const key of DEEP)
        if (key in plain) {
          const v = plain[key]
          if (!v || typeof v !== 'object' || Array.isArray(v)) return `${key} must be an object`
          plain[key] = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null))
        }
      return checkFields(kind, plain)
    }
    return null
  }
  return 'unknown op'
}

/**
 * Makes a record from an import or an old backup acceptable to checkFields without losing
 * anything: links that are not http(s) move to `extra` (products) or are dropped from `links`
 * only when they are not links at all.
 */
export function sanitize<T extends AnyRecord>(kind: Kind, record: T): T {
  const r = { ...repair(kind, record) } as Record<string, unknown>
  const extra = { ...(r.extra as Record<string, string>) }
  for (const key of URL_FIELDS) {
    if (typeof r[key] === 'string' && r[key] !== '' && !/^https?:\/\//i.test(r[key] as string)) {
      if (kind === 'products') extra[key] = r[key] as string
      r[key] = ''
    }
  }
  if (Array.isArray(r.links)) r.links = (r.links as unknown[]).filter((l) => typeof l === 'string' && /^https?:\/\//i.test(l))
  if (typeof r.image === 'string' && r.image !== '' && !IMAGE_PATH.test(r.image)) r.image = ''
  if (Array.isArray(r.images)) r.images = (r.images as unknown[]).filter((v) => typeof v === 'string' && IMAGE_PATH.test(v)).slice(0, MAX_PICTURES)
  if (kind === 'products') {
    r.extra = extra
    if (Array.isArray(r.shape)) r.shape = (r.shape as unknown[]).filter(isShapePart).slice(0, MAX_PARTS)
    // A marked view or drawing only for a picture the product still has.
    const own = new Set([r.image, ...((r.images as unknown[]) ?? [])])
    if (r.drawing && (!isDrawing(r.drawing) || !own.has((r.drawing as { src: string }).src))) r.drawing = null
    if (r.views && typeof r.views === 'object')
      r.views = Object.fromEntries(
        Object.entries(r.views).filter(([k, v]) => (PICTURE_VIEWS as string[]).includes(k) && isViewPicture(v) && own.has((v as { src: string }).src)),
      )
  }
  return r as T
}
