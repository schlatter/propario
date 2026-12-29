/**
 * Which product a shop page is about, and what the page states about that one. A page often
 * describes several – accessories, similar products, other colours – and a price is only worth
 * something next to the name it belongs to. So every product is read by itself, from JSON-LD and
 * microdata alike, and values of two are joined only when the page shows they are the same one.
 */
import { attrs, between, decodeEntities, LD_JSON, SCRIPT_END, stripTags } from './page-html.ts'
import { FACT_LIMITS, isValidGtin, type Spec } from './product-facts.ts'

/** Where the page was read: its address and title tell its own product from the others on it. */
export interface PageSource {
  url?: string
  title?: string
  /**
   * The page came from a bookmark saved before it kept products apart (src/page-reader.js): its
   * `<meta itemprop>` tags may be any product's, so they do not count.
   */
  mixed?: boolean
  /** The addresses of the pictures the page's data names by `@id`. */
  images?: Map<string, string>
}

interface Raw {
  sku?: string
  gtin?: string
  mpn?: string
  price?: number
  name?: string
  brand?: string
  category?: string
  color?: string
  description?: string
  specs?: Spec[]
}

/** One product as one place of the page states it. */
interface Found {
  raw: Raw
  /** Its `@id`, and the addresses it names for itself – as written, and in a form to compare. */
  id: string
  urls: string[]
  places: Set<string>
  /** The words of its name, worked out once: every product is compared with every other. */
  words: Set<string>
  pictures: string[]
  /** How likely the page is about it by its place alone: structured data, then microdata, then a list. */
  rank: 0 | 1 | 2
  /** The ranks it was read from. One place names each product once: two names there are two products. */
  ranks: Set<number>
  /** Where it stands in the page, for microdata. */
  parts: Item[]
}

export interface PageProduct {
  raw: Raw
  pictures: string[]
  /** The page tells which product it is about. If not, the price is anybody's. */
  sure: boolean
  /** What the page states outside its products is about this one too: nothing on it names another. */
  whole: boolean
  /** The page's breadcrumb, first step first. */
  crumbs: string[]
  /** The values of a `<meta>` that belongs to no product, by its lower-case name. */
  all: (key: string) => string[]
  /** The first of them. */
  first: (key: string) => string | undefined
  /** The same, only when the page gives no second, different value and describes no other product. */
  only: (key: string) => string | undefined
  /** The page without comments, scripts and the parts that describe other products. */
  own: string
  /** The part of the page that declares itself this product. */
  part: string
}

const PRODUCT = /(^|[/:#])(individual|some)?product(s|group|model|collection)?$/i
const isProduct = (types: string[]) => types.some((t) => PRODUCT.test(t))
const list = (v: any): any[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
const typesOf = (node: any): string[] => list(node?.['@type']).slice(0, 10).map(String)
/** More products than this tell nothing more about which one the page is about. */
const MAX_PRODUCTS = 200
export const MAX_ADDRESS = 2000

/** Text of a schema.org value: a string or number, `{ name }`, or the first of a list. */
function text(v: any, depth = 0): string {
  if (depth > 8) return ''
  if (Array.isArray(v)) return v.length ? text(v[0], depth + 1) : ''
  // "null" is what a shop's program writes for nothing.
  if (typeof v === 'string' || typeof v === 'number') return /^\s*(null|undefined)\s*$/.test(String(v)) ? '' : decodeEntities(stripTags(String(v)))
  if (v && typeof v === 'object') return text(v.name ?? v['@value'] ?? '', depth + 1)
  return ''
}
/** A short value that identifies something: an article number, an address. */
const short = (v: any, max = 2000): string => {
  const one = Array.isArray(v) ? v[0] : v
  return (typeof one === 'string' && one.length <= max) || typeof one === 'number' ? String(one).trim() : ''
}

/**
 * An amount as shops write it for machines and people: 849, "849.00", "849.000000", "1.299,00 €".
 * Three digits after one sign ("1.299") may be thousands or decimals and are no price.
 */
export function amount(v: unknown): number | undefined {
  let n: number
  if (typeof v === 'number') {
    n = v
    if (n < 1000 && /^\d+\.\d{3}$/.test(String(n))) return undefined
  } else {
    if (typeof v !== 'string' || v.length > 60) return undefined
    // One amount with its sign before or after it: "29 € 19 €" is none.
    const s = v.match(/^\s*(?:€|EUR)?\s*([\d.,]+)\s*(?:€|EUR)?[\s*]*$/i)?.[1] ?? ''
    if (/^\d+([.,]\d{1,2})?$/.test(s)) n = Number(s.replace(',', '.'))
    else if (/^\d+\.\d{4,}$/.test(s)) n = Number(s)
    else if (/^[1-9]\d{0,2}(\.\d{3})+,\d{1,2}$/.test(s)) n = Number(s.replace(/\./g, '').replace(',', '.'))
    else if (/^[1-9]\d{0,2}(,\d{3})+\.\d{1,2}$/.test(s)) n = Number(s.replace(/,/g, ''))
    else return undefined
  }
  n = Math.round(n * 100) / 100
  return Number.isFinite(n) && n > 0 ? n : undefined
}

export const isEuro = (currency: unknown) => /^(eur|€)$/i.test(short(currency))

/** An amount in euros: the stated currency decides, the sign in the text only where none is stated. */
function euros(value: unknown, currency: unknown): number | undefined {
  const several = list(value)
  // Two amounts in one offer, such as the old and the new price: nothing says which is asked.
  if (several.length > 1 && new Set(several.map(amount)).size > 1) return undefined
  const v = several[0]
  if (short(currency) ? !isEuro(currency) : !(typeof v === 'string' && /€|\bEUR\b/i.test(v))) return undefined
  return amount(v)
}

/** Sold by the piece, as UN/CEFACT writes it; any other unit makes a price one per litre, metre or month. */
const PIECE = /^(C62|H87|EA|PCE)?$/i

/** One piece out of one: the price itself. Any other reference makes it one per litre, metre or piece of a pack. */
const onePiece = (q: any) => Number(q?.value) === 1 && !!short(q.unitCode) && PIECE.test(short(q.unitCode))
const isUnitPrice = (q: any) => !!q && !(onePiece(q) && onePiece(q.valueReference))

/** The price of one offer – never its list price, its price per litre, or one for members only. */
function offerPrice(offer: any, currency: unknown, depth = 0): number | undefined {
  if (!offer || typeof offer !== 'object' || depth > 2) return undefined
  const own = offer.priceCurrency ?? currency
  const direct = euros(offer.price, own) ?? euros(offer.lowPrice, own)
  if (direct !== undefined) return direct
  for (const s of list(offer.priceSpecification)) {
    if (!s || typeof s !== 'object' || isUnitPrice(s.referenceQuantity) || s.validForMemberTier || typesOf(s).some((t) => /charge/i.test(t))) continue
    if (!PIECE.test(short(s.unitCode)) || (s.priceType && !/(^|\/)SalePrice$/i.test(short(s.priceType)))) continue
    if (/\b(uvp|rrp|msrp)\b|listenpreis|list price/i.test(text(s.name))) continue
    const p = euros(s.price, s.priceCurrency ?? own)
    if (p !== undefined) return p
  }
  for (const o of list(offer.offers)) {
    const p = offerPrice(o, own, depth + 1)
    if (p !== undefined) return p
  }
  return undefined
}

/** An address without what does not tell pages apart; null when it is none. */
function address(url: string, base?: string): URL | null {
  try {
    const u = new URL(url, base)
    return /^https?:$/.test(u.protocol) ? u : null
  } catch {
    return null
  }
}
function place(u: URL): string {
  const path = u.pathname
  let end = path.length
  while (end && path[end - 1] === '/') end--
  return u.host.replace(/^www\./, '') + path.slice(0, end)
}

/** The one of `all` the page's address names; of several the one that names it most exactly. */
function byAddress<T>(all: T[], urlsOf: (x: T) => string[], page: string | undefined): T | undefined {
  const here = page ? address(page) : null
  if (!here) return undefined
  const stated = new Map(here.searchParams)
  const at = place(here)
  let best: T | undefined
  let most = -1
  for (const x of all.slice(0, 200)) {
    let score = -1
    for (const url of urlsOf(x)) {
      const u = url ? address(url, here.href) : null
      if (!u || place(u) !== at) continue
      const params = [...u.searchParams]
      if (params.length <= 20 && params.every(([k, v]) => stated.get(k) === v)) score = Math.max(score, params.length)
    }
    if (score > most) [best, most] = [x, score]
    else if (score === most) best = undefined
  }
  return best
}

const GTINS = ['gtin13', 'gtin', 'gtin14', 'gtin12', 'gtin8', 'ean']

/** UN/CEFACT unit codes schema.org uses in QuantitativeValue. */
const UNIT_CODES: Record<string, string> = { CMT: 'cm', MMT: 'mm', MTR: 'm', KGM: 'kg', GRM: 'g', LTR: 'l', INH: 'inch' }

const LETTERS: Record<string, string> = { Width: '[bw]', Height: 'h', Depth: '[td]' }

/** A QuantitativeValue (`{ value, unitCode }`) or a plain "60 cm" as a spec. */
function quantity(name: string, v: any): Spec | null {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'object' && !Array.isArray(v)) {
    // "B153", "H72": the letter only says again which size it is.
    const letter = LETTERS[name]
    const value = letter ? text(v.value).replace(new RegExp(`^\\s*${letter} ?(?=\\d)`, 'i'), '') : text(v.value)
    if (!value) return null
    const unit = UNIT_CODES[String(v.unitCode ?? '').toUpperCase()] ?? text(v.unitText)
    // A number, or one with a unit code, is written for machines.
    const exact = typeof v.value === 'number' || (!!v.unitCode && /^\d+(\.\d+)?$/.test(value))
    return { name, value, ...(unit ? { unit } : {}), ...(exact ? { exact } : {}) }
  }
  const value = text(v)
  return value ? { name, value, ...(typeof v === 'number' ? { exact: true } : {}) } : null
}

/** A product's price: of the offer the page's address names, otherwise of the first in euros. */
function priceOf(node: any, page?: string): number | undefined {
  const offers = list(node.offers)
  // Some state the price on the product itself instead of in an offer.
  for (const offer of [byAddress(offers, (o) => [short(o?.url)], page), ...offers, { price: node.price }]) {
    const price = offerPrice(offer, node.priceCurrency)
    if (price !== undefined) return price
  }
  return undefined
}

/** What one product states about itself, without its variants. */
function ownRaw(node: any, page: PageSource): Raw {
  const raw: Raw = {}
  const put = <K extends keyof Raw>(key: K, v: Raw[K] | '') => {
    if (v !== undefined && v !== '') raw[key] = v as Raw[K]
  }
  put('sku', short(node.sku, 100))
  put(
    'gtin',
    GTINS.map((k) => short(node[k]).replace(/[\s-]/g, '')).find((v) => isValidGtin(v)),
  )
  put('mpn', short(node.mpn, 100))
  put('price', priceOf(node, page.url))
  for (const key of ['name', 'brand', 'category', 'color', 'description'] as const) put(key, text(node[key]))
  // Too long to be kept (product-facts.ts), and to be compared: the page may say it better elsewhere.
  for (const key of ['name', 'brand', 'category', 'color'] as const) if ((raw[key]?.length ?? 0) > FACT_LIMITS[key]) delete raw[key]
  const specs: Spec[] = []
  for (const [key, label] of [
    ['width', 'Width'],
    ['height', 'Height'],
    ['depth', 'Depth'],
    ['weight', 'Weight'],
  ] as const) {
    const q = quantity(label, node[key])
    if (q) specs.push(q)
  }
  const material = text(node.material)
  if (material) specs.push({ name: 'Material', value: material })
  for (const p of list(node.additionalProperty)) {
    if (!p || typeof p !== 'object') continue
    const q = quantity(text(p.name), p)
    if (q && q.name) specs.push(q)
  }
  if (specs.length) raw.specs = specs
  return raw
}

const urlsOf = (node: any): string[] =>
  [
    short(node?.url),
    short(node?.['@id']),
    ...list(node?.offers)
      .slice(0, 10)
      .map((o) => short(o?.url)),
  ].filter(Boolean)

/** A product's pictures; one named only by its `@id` stands elsewhere in the page's data. */
const picturesOf = (node: any, page: PageSource): string[] =>
  list(node?.image)
    .slice(0, 100)
    .map((i) => (typeof i === 'string' ? i : short(i?.url) || short(i?.contentUrl) || page.images?.get(short(i?.['@id'])) || ''))
    .filter(Boolean)

/** Fills what `into` does not state. */
function fill(into: Raw, from: Raw) {
  for (const key of Object.keys(from) as (keyof Raw)[]) {
    if (key === 'specs') into.specs = [...(into.specs ?? []), ...from.specs!]
    else if (into[key] === undefined) into[key] = from[key] as never
  }
}

const words = (s: string | undefined) => new Set((s ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
const code = (s: string | undefined) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const gtin = (s: string | undefined) => (s ? s.padStart(14, '0') : '')
/** Where addresses lead, in a form to compare. */
const placesOf = (urls: string[], page: PageSource) => new Set(urls.flatMap((u) => address(u, page.url) ?? []).map((u) => place(u) + u.search))

/** Two numbers of the same kind that differ: not the same product, whatever else matches. */
function differ(a: Raw, b: Raw): boolean {
  const no = (x: string, y: string) => !!x && !!y && x !== y
  return no(gtin(a.gtin), gtin(b.gtin)) || no(code(a.sku), code(b.sku)) || no(code(a.mpn), code(b.mpn))
}
const meet = (a: Set<string>, b: Set<string>) => [...a].some((x) => b.has(x))
/** Each names a place, a brand or a colour, and the two have nothing of it in common. */
const apart = (a: Set<string>, b: Set<string>) => a.size > 0 && b.size > 0 && !meet(a, b)
const unlike = (a: Raw, b: Raw) => apart(words(a.brand), words(b.brand)) || apart(words(a.color), words(b.color))

/**
 * A product, and of a group the variant the page is about: the one with the group's own article
 * number, the one the page's address names, or the only one when nothing speaks against it. No
 * other colour lends it anything; just a price that all of them share is the product's, whichever
 * is meant.
 */
function productOf(node: any, page: PageSource, rank: 0 | 1 | 2, part?: Item): Found {
  const own = ownRaw(node, page)
  const variants = list(node.hasVariant).filter((v) => v && typeof v === 'object')
  let chosen = (own.sku && variants.find((v) => short(v.sku, 100) === own.sku)) || byAddress(variants, urlsOf, page.url)
  if (!chosen && variants.length === 1) {
    const only = ownRaw(variants[0], page)
    if (!differ(own, only) && !unlike(own, only) && !apart(placesOf(urlsOf(node), page), placesOf(urlsOf(variants[0]), page))) chosen = variants[0]
  }
  let raw = chosen ? ownRaw(chosen, page) : own
  // A group with numbers or a colour of its own stands for itself, whatever address a variant names.
  if (differ(raw, own) || unlike(raw, own)) [raw, chosen] = [own, undefined]
  if (chosen) fill(raw, own)
  else if (raw.price === undefined && variants.length > 1) {
    const prices = new Set(variants.map((v) => priceOf(v)))
    const [price] = prices
    if (prices.size === 1 && price !== undefined) raw.price = price
  }
  const urls = [...(chosen ? urlsOf(chosen) : []), ...urlsOf(node)]
  return {
    raw,
    id: short(node['@id']),
    urls,
    places: placesOf(urls, page),
    words: words(raw.name),
    pictures: [...(chosen ? picturesOf(chosen, page) : []), ...picturesOf(node, page)],
    rank,
    ranks: new Set([rank]),
    parts: part ? [part] : [],
  }
}

/** Collects the products of a JSON-LD block, and the breadcrumb. */
function fromData(node: any, page: PageSource, out: { found: Found[]; crumbs: string[] }, listed = false, depth = 0): void {
  if (!node || depth > 8 || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const n of node) fromData(n, page, out, listed, depth + 1)
    return
  }
  const types = typesOf(node)
  if (isProduct(types) && out.found.length < MAX_PRODUCTS) out.found.push(productOf(node, page, listed ? 2 : 0))
  if (!out.crumbs.length && types.some((t) => /^breadcrumblist$/i.test(t)) && Array.isArray(node.itemListElement)) {
    out.crumbs = [...node.itemListElement]
      .sort((x: any, y: any) => Number(x?.position ?? 0) - Number(y?.position ?? 0))
      .map((x: any) => text(x?.name ?? x?.item?.name ?? ''))
      .filter(Boolean)
  }
  // A BuyAction's object is the product (MediaMarkt).
  for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item', 'object'])
    if (node[key]) fromData(node[key], page, out, listed || key === 'itemListElement', depth + 1)
}

/** The page without comments and scripts, and its JSON-LD: what is commented out is not on the page. */
function readable(html: string): { markup: string; data: string[] } {
  const data: string[] = []
  let markup = ''
  let kept = 0
  const next = /<!--|<script\b/gi
  const ends = { comment: /--!?>/g, script: new RegExp(SCRIPT_END.source, 'gi') }
  /** Kinds that close nowhere further on: such a one hides nothing, and is not searched for again. */
  const never = new Set<RegExp>()
  for (let m = next.exec(html); m && never.size < 2; m = next.exec(html)) {
    const end = m[0] === '<!--' ? ends.comment : ends.script
    if (never.has(end)) continue
    end.lastIndex = m.index + 4
    const close = end.exec(html)
    if (!close) {
      never.add(end)
      continue
    }
    const after = close.index + close[0].length
    if (end === ends.script) for (const { body } of between(html.slice(m.index, after), LD_JSON, SCRIPT_END)) data.push(body)
    markup += `${html.slice(kept, m.index)} `
    kept = after
    next.lastIndex = after
  }
  return { markup: markup + html.slice(kept), data }
}

/** A part of the page marked as a thing of its own (`itemscope`), in the shape JSON-LD has. */
interface Item {
  node: Record<string, any>
  start: number
  end: number
  product: boolean
  /** The product it stands in. */
  outer?: Item
  /** It is a property of what it stands in: a variant, a similar product. */
  prop: boolean
  /** Inside a list of things. */
  listed: boolean
  /** It holds the page's main heading. */
  headed: boolean
}

/** The properties read, as JSON-LD spells them. */
const PROPS = new Map(
  [
    ...['name', 'brand', 'category', 'color', 'description', 'sku', 'mpn', 'url', 'image', 'contentUrl', ...GTINS],
    ...['offers', 'price', 'lowPrice', 'priceCurrency', 'priceSpecification', 'priceType', 'referenceQuantity', 'validForMemberTier'],
    ...['width', 'height', 'depth', 'weight', 'material', 'additionalProperty', 'value', 'unitCode', 'unitText', 'hasVariant'],
  ].map((p) => [p.toLowerCase(), p]),
)
/** Marks a price that is no longer asked. */
const STRUCK = ['del', 's', 'strike']
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/

/** Adds a value; a second one of the same name makes a list, as in JSON-LD. */
function put(node: Record<string, any>, key: string, value: unknown) {
  if (!Object.hasOwn(node, key)) node[key] = value
  else if (Array.isArray(node[key])) node[key].push(value)
  else node[key] = [node[key], value]
}

/** The page's microdata, in one pass, and the values of `<meta>` tags that stand in no product. */
function fromMarkup(markup: string, mixed: boolean): { items: Item[]; stated: Map<string, string[]> } {
  const items: Item[] = []
  const stated = new Map<string, string[]>()
  const state = (key: string, value: string) => {
    const known = stated.get(key.toLowerCase())
    if (!known) stated.set(key.toLowerCase(), [value])
    else if (known.length < 20 && !known.includes(value)) known.push(value)
  }
  interface Open {
    item?: Item
    /** Its place among the open ones. */
    at?: number
    /** The property whose text this element holds. */
    prop?: string
    owner?: Item
    from: number
  }
  /** What is open, per kind of tag: a closing tag closes the last of its own. */
  const open = new Map<string, (Open | null)[]>()
  const scopes: Item[] = []
  /** The element whose text is being read: what stands inside it is its text, not a value of its own. */
  let reading: Open | null = null
  /** The text shown, without a price that is struck out. */
  const textOf = (from: number, to: number) =>
    decodeEntities(stripTags(markup.slice(from, to).replace(/<(del|s|strike)\b[^<>]*>[^<]*<\/\1>/gi, ' ')))
      .replace(/\s+/g, ' ')
      .trim()
  const productAround = (item: Item | undefined) => (item?.product ? item : item?.outer)

  // A quoted value is read whole: it may hold markup (`data-text="<b>…"`). A tag without its end counts as opened.
  for (const m of markup.matchAll(/<(\/?)([a-z][a-z0-9-]*)(?![a-z0-9-])((?:=\s{0,9}"[^"]{0,5000}"|=\s{0,9}'[^']{0,5000}'|(?!<\/?\w)[^>]){0,5000})>?/gi)) {
    const name = m[2].toLowerCase()
    const after = m.index + m[0].length
    if (m[1]) {
      const closed = open.get(name)?.pop()
      if (!closed) continue
      if (closed === reading) {
        const value = textOf(closed.from, m.index)
        if (value) put(closed.owner!.node, closed.prop!, value)
        reading = null
      }
      if (closed.item) {
        const item = closed.item
        item.end = after
        // A brand with no name of its own is named by its text.
        if (closed.prop && !item.product && item.node.name === undefined && m.index - closed.from <= 2000) item.node['@value'] = textOf(closed.from, m.index)
        // Gone already when something around it closed first.
        if (scopes[closed.at!] === item) scopes.length = closed.at!
      }
      continue
    }
    if (reading && m.index - reading.from > 2000) reading = null
    let opened: Open | null = null
    const around = scopes.at(-1)
    if (/item(scope|type|prop)|^\s*content|\scontent/i.test(m[3])) {
      const a = attrs(m[0])
      const types = (a.itemtype ?? '').split(/\s+/).filter(Boolean)
      const named = (a.itemprop ?? '')
        .toLowerCase()
        .split(/\s+/)
        .map((p) => PROPS.get(p))
        .find(Boolean)
      // An offer marked inside a product is its offer, also where the page does not say so.
      const prop =
        named ?? (around?.product && a.itemprop === undefined && types.some((t) => /schema\.org\/(Aggregate)?Offer$/i.test(t)) ? 'offers' : undefined)
      if (name === 'meta' && a.content) {
        for (const key of [a.property, a.name]) if (key) state(key, a.content)
        if (a.itemprop && !mixed && !productAround(around)) state(a.itemprop, a.content)
      }
      const product = isProduct(types)
      if ((product || /(?<![-\w])itemscope\b/i.test(m[3])) && !VOID.test(name)) {
        const item: Item = {
          node: types.length ? { '@type': types } : {},
          start: m.index,
          end: markup.length,
          product,
          outer: productAround(around),
          prop: a.itemprop !== undefined,
          listed: !!around?.listed || types.some((t) => /itemlist$/i.test(t)),
          headed: false,
        }
        if (product && items.length < MAX_PRODUCTS) items.push(item)
        // A product standing in another without being named as part of it is one of its own.
        if (around && prop && !reading) put(around.node, prop, item.node)
        opened = { item, at: scopes.length, prop, from: after }
        scopes.push(item)
        if (!product && a.content) item.node['@value'] = a.content
      } else if (prop && around && !reading && !(/price$/i.test(prop) && (STRUCK.includes(name) || STRUCK.some((t) => open.get(t)?.length)))) {
        const value = a.content ?? (/^(url|image|contentUrl|priceType)$/.test(prop) ? a.href : undefined)
        if (value !== undefined) put(around.node, prop, value.trim())
        // An offer without a scope of its own only holds the values, and a link may hold the name.
        if (!VOID.test(name) && prop !== 'offers' && prop !== 'url') {
          opened = { prop, owner: around, from: after }
          reading = opened
          // The value for machines ("1234.50") wins over the shown one ("1.234,50 €").
          if (value !== undefined) opened.owner = { ...around, node: {} }
        }
      }
    }
    if (name === 'h1') {
      const product = productAround(around)
      if (product) product.headed = true
    }
    if (VOID.test(name) || m[3].endsWith('/')) continue
    const same = open.get(name)
    if (same) same.push(opened)
    else open.set(name, [opened])
  }
  return { items, stated }
}

/** Two spellings of one name in two sources: "BILLY Regal" and "BILLY Regal, weiß", not "Regal rot" and "Regal blau". */
function mayBe(a: Found, b: Found): boolean {
  if ([...b.ranks].some((r) => a.ranks.has(r))) return false
  const [less, more] = a.words.size < b.words.size ? [a.words, b.words] : [b.words, a.words]
  return [...less].every((w) => more.has(w))
}

/** The page describes one product in two places: the same number, or the same name or address and nothing against it. */
function same(a: Found, b: Found): boolean {
  if (differ(a.raw, b.raw)) return false
  if (a.id && a.id === b.id) return true
  if (a.raw.gtin && gtin(a.raw.gtin) === gtin(b.raw.gtin)) return true
  if (a.raw.sku && code(a.raw.sku) === code(b.raw.sku)) return true
  if (unlike(a.raw, b.raw)) return false
  if (!a.words.size || !b.words.size) return meet(a.places, b.places)
  if (mayBe(a, b) && meet(a.places, b.places)) return true
  if (a.words.size !== b.words.size || ![...a.words].every((w) => b.words.has(w))) return false
  if (a.raw.price !== undefined && b.raw.price !== undefined && a.raw.price !== b.raw.price) return false
  return !apart(a.places, b.places)
}

function join(into: Found, from: Found) {
  fill(into.raw, from.raw)
  into.id ||= from.id
  for (const r of from.ranks) into.ranks.add(r)
  if (!into.words.size) into.words = from.words
  for (const p of from.places) into.places.add(p)
  into.urls.push(...from.urls)
  into.pictures.push(...from.pictures)
  into.parts.push(...from.parts)
}

/** The product a title names: all its words are in it, and more of them than any other's. */
function byTitle(all: Found[], title: string | undefined): Found | undefined {
  if (!title) return undefined
  const has = words(title)
  let best: Found | undefined
  let most = 0
  for (const f of all) {
    const name = f.words
    if (!name.size || ![...name].every((w) => has.has(w))) continue
    // One word is a name only where the title starts with it and goes on with the shop: "Cleo | Shop".
    if (name.size === 1 && !new RegExp(`^[^\\p{L}\\p{N}]*${[...name][0]}(\\s*[|·•:]|\\s+[–-]\\s|\\s*$)`, 'iu').test(title)) continue
    if (name.size > most) [best, most] = [f, name.size]
    else if (name.size === most) best = undefined
  }
  return best
}

const the = <T>(all: T[]): T | undefined => (all.length === 1 ? all[0] : undefined)

/** `html` between two places, without the given parts of it. */
function without(html: string, parts: Item[], from = 0, to = html.length): string {
  let out = ''
  let at = from
  for (const p of [...parts].sort((a, b) => a.start - b.start)) {
    if (p.end <= at || p.start >= to) continue
    if (p.start > at) out += `${html.slice(at, p.start)} `
    at = p.end
  }
  return at < to ? out + html.slice(at, to) : out
}

/** The pictures in a block's `@graph` that others name by `@id`. */
function collectPictures(block: any, images: Map<string, string>) {
  for (const node of list(block?.['@graph'])) {
    const id = typesOf(node).includes('ImageObject') && short(node['@id'])
    const url = id && (short(node.contentUrl) || short(node.url))
    // An `@id` used for two pictures names neither.
    if (id && url && images.size < 100) images.set(id, (images.get(id) ?? url) === url ? url : '')
  }
}

/** Reads a page and picks the product it is about. */
export function pageProduct(html: string, source: PageSource): PageProduct {
  // Every address on the page is read against the page's own: one this long is no product's.
  const page = { ...source, url: source.url && source.url.length <= MAX_ADDRESS ? source.url : undefined, images: new Map<string, string>() }
  const { markup, data } = readable(html)
  const read = { found: [] as Found[], crumbs: [] as string[] }
  const blocks: any[] = []
  /** Broken structured data is common: what cannot be read is left out, the rest still counts. */
  const attempt = (step: () => void) => {
    try {
      step()
    } catch {
      /* this block only */
    }
  }
  for (const block of data) attempt(() => blocks.push(JSON.parse(block.trim())))
  for (const block of blocks) attempt(() => collectPictures(block, page.images))
  for (const block of blocks) attempt(() => fromData(block, page, read))
  const { items, stated } = fromMarkup(markup, !!page.mixed)
  for (const item of items) if (!(item.prop && item.outer)) read.found.push(productOf(item.node, page, item.listed ? 2 : 1, item))

  const all: Found[] = []
  for (const f of read.found) {
    const known = all.find((x) => same(x, f))
    if (known) join(known, f)
    else all.push(f)
  }

  // What tells the page's own product, most certain first. Each names one or none; those named
  // are the same product under two spellings, unless anything speaks against it.
  const top = Math.min(...all.map((f) => f.rank))
  const title = page.title ?? markup.match(/<title\b[^>]{0,500}>([^<]{1,500})/i)?.[1]
  const clues = [
    byAddress(all, (f) => f.urls, page.url),
    the(all.filter((f) => f.rank === top)),
    the(all.filter((f) => f.parts.some((p) => p.headed))),
    byTitle(all, stated.get('og:title')?.[0]),
    byTitle(all, title && decodeEntities(title)),
  ].filter((f) => f !== undefined)
  const main = clues[0] ?? all.find((f) => f.rank === top)
  const mine = new Set(main ? [main] : [])
  // The only marked part of the page is the product under a shorter name, or under any at the same address.
  const marked = the(all.filter((f) => f.ranks.has(1)))
  const shorter = (f: Found) => f === marked && ([...f.words].every((w) => main!.words.has(w)) || meet(main!.places, f.places))
  const against = (f: Found) => differ(main!.raw, f.raw) || unlike(main!.raw, f.raw) || apart(main!.places, f.places)
  for (const f of [...clues, ...(main && marked && shorter(marked) && !against(marked) ? [marked] : [])]) {
    if (mine.has(f) || against(f) || !(mayBe(main!, f) || shorter(f))) continue
    mine.add(f)
    join(main!, f)
  }

  // The parts of the page about other products: their sizes and data sheets are not this one's.
  const parts = main?.parts ?? []
  const others = items.filter((i) => !parts.includes(i) && !parts.some((p) => p.start >= i.start && p.end <= i.end))
  const alone = all.length <= mine.size
  const sure = !main || clues.length > 0
  const whole = sure && clues.every((f) => mine.has(f))
  const part = parts[0]
  return {
    raw: main?.raw ?? {},
    pictures: main?.pictures ?? [],
    sure,
    whole,
    crumbs: read.crumbs,
    all: (key) => stated.get(key) ?? [],
    first: (key) => stated.get(key)?.[0],
    only: (key) => (alone ? the(stated.get(key) ?? []) : undefined),
    own: without(markup, others),
    part: part ? without(markup, others, part.start, Math.min(part.end, part.start + 60_000)) : '',
  }
}
