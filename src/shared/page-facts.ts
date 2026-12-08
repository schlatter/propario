/**
 * Reads a shop page's HTML: its pictures and what it states about the product. Used by the server
 * on the one page it fetches (server/product-image.ts) and by the browser on what a person's own
 * browser read from the open page (src/domain/shared-page.ts). The HTML is untrusted input: it is
 * only matched as text, never rendered, and only well-formed facts survive (product-facts.ts).
 */
import { cleanFacts, type ProductFacts } from './product-facts.ts'

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all: string, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
    }
    return ENTITIES[e.toLowerCase()] ?? all
  })
}

/*
 * Pages are whatever a shop – or someone posing as one – sends, up to megabytes: reading one must
 * take time in proportion to its size. So a tag's attributes never run past the next tag of the
 * same kind, and a closing tag is searched for once, not again for every opening before it.
 */

/**
 * What stands between each match of `open` and the next `close`, as a lazy `open(…?)close` finds
 * it, without reading the same stretch again and again. Longer than `max` does not count. A caller
 * that reads on past `after` says so with `resume`.
 */
function* between(html: string, open: RegExp, close: RegExp, max = Infinity) {
  const from = new RegExp(open.source, 'gi')
  const to = new RegExp(close.source, 'gi')
  let end: RegExpExecArray | null = null
  for (let start = from.exec(html); start; start = from.exec(html)) {
    const body = from.lastIndex
    if (!end || end.index < body) {
      to.lastIndex = body
      end = to.exec(html)
      // None from here on: none for any later opening either.
      if (!end) return
    }
    if (end.index - body > max) continue
    const after = end.index + end[0].length
    from.lastIndex = after
    yield { body: html.slice(body, end.index), start: start.index, after, resume: (at: number) => void (from.lastIndex = at) }
  }
}

/** Each opening tag named like `name` (a pattern) with its attributes, in one pass over the page. */
function openTags(html: string, name: string) {
  return html.matchAll(new RegExp(`<(${name})\\b((?:(?!<\\w)[^>]){0,5000})>`, 'gi'))
}

/** What follows `from` up to `</tag>`, when that closes within `max` characters. */
function closedBy(html: string, from: number, tag: string, max: number): string | null {
  const rest = html.slice(from, from + max + tag.length + 3)
  const end = rest.search(new RegExp(`</${tag}>`, 'i'))
  return end < 0 || end > max ? null : rest.slice(0, end)
}

const LD_JSON = /<script\b[^>]{0,500}?type\s*=\s*["']?application\/ld\+json["']?[^>]{0,500}>/
const SCRIPT_END = /<\/script>/
const META = /<meta\b(?:(?!<meta\b)[^>]){0,5000}>/

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/(?<![-\w:.])([a-zA-Z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return out
}

function ldImages(node: any, out: string[], depth = 0): void {
  if (!node || depth > 8) return
  if (Array.isArray(node)) {
    for (const n of node) ldImages(n, out, depth + 1)
    return
  }
  if (typeof node !== 'object') return
  const type = ([] as unknown[]).concat(node['@type'] || []).map(String)
  if (type.some((t) => /product/i.test(t)) && node.image) {
    for (const img of ([] as any[]).concat(node.image)) {
      if (typeof img === 'string') out.push(img)
      else if (img && typeof img === 'object' && (img.url || img.contentUrl)) out.push(String(img.url || img.contentUrl))
    }
  }
  for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item', 'offers', 'object']) if (node[key]) ldImages(node[key], out, depth + 1)
}

const MAX_CANDIDATES = 100

/** Candidate image URLs of an HTML page, best first, resolved against the page URL. */
export function extractImageCandidates(html: string, pageUrl: string): string[] {
  const og: string[] = []
  const twitter: string[] = []
  const ld: string[] = []
  const hires: string[] = []
  const other: string[] = []
  for (const m of html.matchAll(/<(meta|link)\b(?:(?!<(?:meta|link)\b)[^>]){0,5000}>/gi)) {
    const a = attrs(m[0])
    if (m[1].toLowerCase() === 'meta') {
      const key = (a.property || a.name || a.itemprop || '').toLowerCase()
      const value = a.content
      if (!value) continue
      if (key === 'og:image' || key === 'og:image:secure_url' || key === 'og:image:url') og.push(value)
      else if (key === 'twitter:image' || key === 'twitter:image:src') twitter.push(value)
      else if (key === 'image' && a.itemprop) other.push(value)
    } else if ((a.rel || '').toLowerCase() === 'image_src' && a.href) other.push(a.href)
  }
  for (const { body } of between(html, LD_JSON, SCRIPT_END)) {
    try {
      ldImages(JSON.parse(body.trim()), ld)
    } catch {
      /* broken JSON-LD is common; ignore */
    }
  }
  // Amazon's pages state no Open Graph or JSON-LD picture: the main one in full size is
  // `data-old-hires` on the product image, the gallery `"hiRes":"…"` in the page's own script.
  for (const m of html.matchAll(/\bdata-old-hires\s*=\s*["'](https?:[^"']+)["']/gi)) hires.push(m[1])
  for (const m of html.matchAll(/"hiRes"\s*:\s*"(https?:[^"]+)"/g)) hires.push(m[1].replace(/\\\//g, '/'))
  const seen = new Set<string>()
  const result: string[] = []
  // Each is resolved against the page's address, which may be long: a few are all anyone tries.
  for (const raw of [...new Set([...og, ...ld, ...hires, ...twitter, ...other])].slice(0, MAX_CANDIDATES)) {
    let abs: URL
    try {
      abs = new URL(decodeEntities(raw.trim()), pageUrl)
    } catch {
      continue
    }
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') continue
    if (/\.svg(\?|$)/i.test(abs.pathname)) continue
    const key = abs.toString()
    if (!seen.has(key)) {
      seen.add(key)
      result.push(key)
    }
  }
  return result
}

const GTIN_KEYS = ['gtin13', 'gtin', 'gtin14', 'gtin12', 'gtin8']

/** UN/CEFACT unit codes schema.org uses in QuantitativeValue. */
const UNIT_CODES: Record<string, string> = { CMT: 'cm', MMT: 'mm', MTR: 'm', KGM: 'kg', GRM: 'g', LTR: 'l', INH: 'inch' }

/** Text of a schema.org value: a string or number, `{ name }`, or the first of a list. */
function ldText(v: any): string {
  if (Array.isArray(v)) return v.length ? ldText(v[0]) : ''
  if (typeof v === 'string' || typeof v === 'number') return decodeEntities(stripTags(String(v)))
  if (v && typeof v === 'object') return ldText(v.name ?? v['@value'] ?? '')
  return ''
}

/** A QuantitativeValue (`{ value, unitCode }`) or a plain "60 cm" as a spec. */
function ldQuantity(name: string, v: any): { name: string; value: string; unit?: string; exact?: boolean } | null {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'object' && !Array.isArray(v)) {
    const value = ldText(v.value)
    if (!value) return null
    const unit = UNIT_CODES[String(v.unitCode ?? '').toUpperCase()] ?? ldText(v.unitText)
    // A number, or one with a unit code, is written for machines.
    const exact = typeof v.value === 'number' || (!!v.unitCode && /^\d+(\.\d+)?$/.test(value))
    return { name, value, ...(unit ? { unit } : {}), ...(exact ? { exact } : {}) }
  }
  const value = ldText(v)
  return value ? { name, value, ...(typeof v === 'number' ? { exact: true } : {}) } : null
}

const stripTags = (s: string) => s.replace(/<[^<>]*>/g, ' ')

function ldFacts(node: any, raw: Record<string, any>, depth = 0): void {
  if (!node || depth > 8 || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const n of node) ldFacts(n, raw, depth + 1)
    return
  }
  const type = ([] as unknown[]).concat(node['@type'] || []).map(String)
  if (type.some((t) => /product/i.test(t))) {
    raw.sku ??= typeof node.sku === 'string' || typeof node.sku === 'number' ? String(node.sku) : undefined
    raw.gtin ??= GTIN_KEYS.map((k) => node[k]).find((v) => v !== undefined)
    raw.mpn ??= node.mpn
    for (const offer of ([] as any[]).concat(node.offers || [])) {
      if (raw.price !== undefined || !offer || typeof offer !== 'object') continue
      if (String(offer.priceCurrency ?? '').toUpperCase() === 'EUR') raw.price = offer.price ?? offer.lowPrice
    }
    for (const key of ['name', 'brand', 'category', 'color', 'description'] as const) {
      const t = ldText(node[key])
      if (t && raw[key] === undefined) raw[key] = t
    }
    const specs: any[] = (raw.specs ??= [])
    for (const [key, label] of [
      ['width', 'Width'],
      ['height', 'Height'],
      ['depth', 'Depth'],
      ['weight', 'Weight'],
    ] as const) {
      const q = ldQuantity(label, node[key])
      if (q) specs.push(q)
    }
    const material = ldText(node.material)
    if (material) specs.push({ name: 'Material', value: material })
    for (const p of ([] as any[]).concat(node.additionalProperty || [])) {
      if (!p || typeof p !== 'object') continue
      const q = ldQuantity(ldText(p.name), p)
      if (q && q.name) specs.push(q)
    }
  }
  if (type.some((t) => /^breadcrumblist$/i.test(t)) && Array.isArray(node.itemListElement)) {
    raw.crumbs ??= [...node.itemListElement]
      .sort((x: any, y: any) => Number(x?.position ?? 0) - Number(y?.position ?? 0))
      .map((x: any) => ldText(x?.name ?? x?.item?.name ?? ''))
      .filter(Boolean)
  }
  // A BuyAction's object is the product (MediaMarkt). Of a ProductGroup's variants only the one
  // the group stands for (same SKU) counts; the other colours must not lend it theirs.
  for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item', 'object']) if (node[key]) ldFacts(node[key], raw, depth + 1)
  if (node.hasVariant) {
    const variants = ([] as any[]).concat(node.hasVariant)
    // Written out once: a crafted `sku` may be a long list, and there may be many variants.
    const sku = node.sku === undefined ? undefined : String(node.sku)
    const own = sku === undefined ? [] : variants.filter((v) => v && String(v.sku) === sku)
    ldFacts(own.length ? own : variants, raw, depth + 1)
  }
}

/**
 * The data sheet that MediaMarkt and Saturn keep in their page's preloaded state (Apollo cache):
 * the feature groups of the product with this SKU, each feature a name, value and unit. The
 * cache also holds accessories and recommendations, so only the features this product's groups
 * point to are read.
 */
export function apolloFeatures(html: string, sku: string | undefined): { name: string; value: string; unit?: string; exact?: boolean }[] {
  if (!sku) return []
  const [preloaded] = between(html, /<script>window\.__PRELOADED_STATE__\s*=/, SCRIPT_END)
  if (!preloaded) return []
  let state: any
  try {
    state = JSON.parse(
      preloaded.body
        .trim()
        .replace(/;$/, '')
        .replace(/:undefined\b/g, ':null'),
    )
  } catch {
    return []
  }
  const cache = state?.apolloState
  const groups = cache?.[`GraphqlProductFeatureGroups:${sku}`]?.featureGroups
  if (!Array.isArray(groups)) return []
  const out: { name: string; value: string; unit?: string; exact?: boolean }[] = []
  const seen = new Set<string>()
  const followed = new Set<string>()
  for (const group of groups) {
    for (const ref of Array.isArray(group?.features) ? group.features : []) {
      // A feature pointed to again adds nothing, however long it is.
      if (typeof ref?.__ref === 'string') {
        if (followed.has(ref.__ref)) continue
        followed.add(ref.__ref)
      }
      const f = typeof ref?.__ref === 'string' ? cache[ref.__ref] : ref
      const name = typeof f?.name === 'string' ? f.name.trim() : ''
      const value = typeof f?.value === 'string' || typeof f?.value === 'number' ? String(f.value).trim() : ''
      if (!name || !value || seen.has(name)) continue
      seen.add(name)
      out.push({ name, value, ...(typeof f.unit === 'string' && f.unit ? { unit: f.unit } : {}), ...(typeof f.value === 'number' ? { exact: true } : {}) })
    }
  }
  return out
}

/**
 * Label – value pairs of data-sheet tables (`<th>/<td>` or two cells) and definition lists.
 * A value given as a list ("H/B/T ca. 198/66/39 cm", "Fach links: H/B/T ca. 48/18/34 cm") counts
 * with its first item; further items of the form "Label: value" become lines of their own.
 * Long values are cut at a word rather than dropped.
 */
export function tableSpecs(html: string): { name: string; value: string; table: true }[] {
  const out: { name: string; value: string; table: true }[] = []
  const text = (s: string) => decodeEntities(stripTags(s)).replace(/\s+/g, ' ').trim()
  const cut = (v: string) => (v.length <= 200 ? v : `${v.slice(0, v.lastIndexOf(' ', 197))} …`)
  const push = (name: string, value: string) => {
    // A variant picker ("Colour: choose an option …") offers values, it states none.
    if (/<select\b/i.test(value)) return
    const n = text(name).replace(/:$/, '')
    const v = cut(text(value))
    // Unrendered templates ("${ item.id }"), header rows ("Eigenschaft | Wert") are not data.
    if (/\$\{|\{\{/.test(n + v) || /^(n\.? ?[av]\.?|-+|–)$/i.test(v) || /^(wert|value|werte|values|beschreibung|description)$/i.test(v)) return
    if (n && v && n.length <= 80 && out.length < 120) out.push({ name: n, value: v, table: true })
  }
  const pair = (name: string, value: string) => {
    const items = [...between(value, /<li\b(?:(?!<li\b)[^>]){0,5000}>/, /<\/li>/, 5000)].map((li) => li.body)
    if (items.length < 2) return push(name, value)
    push(name, items[0])
    for (const item of items.slice(1)) {
      const m = text(item).match(/^([^:]{1,60}):\s*(.+)$/)
      if (m) push(m[1], m[2])
    }
  }
  for (const row of between(html, /<tr\b(?:(?!<tr\b)[^>]){0,5000}>/, /<\/tr>/, 20_000)) {
    const cells = cellsOf(row.body)
    if (cells.length === 2) pair(cells[0], cells[1])
  }
  // A term counts with the definition right after it.
  const terms = between(html, /<dt\b(?:(?!<dt\b)[^>]){0,5000}>/, /<\/dt>\s{0,200}<dd\b(?:(?!<dd\b)[^>]){0,5000}>/, 5000)
  let end: RegExpExecArray | null = null
  const ddEnd = /<\/dd>/gi
  for (const term of terms) {
    if (!end || end.index < term.after) {
      ddEnd.lastIndex = term.after
      end = ddEnd.exec(html)
      if (!end) break
    }
    if (end.index - term.after > 20_000) continue
    pair(term.body, html.slice(term.after, end.index))
    term.resume(end.index + end[0].length)
  }
  return out
}

/** The `<th>` and `<td>` contents of one table row, each closed by its own kind. */
function cellsOf(row: string): string[] {
  const open = /<(th|td)\b(?:(?!<t[hd]\b)[^>]){0,5000}>/gi
  const cells: string[] = []
  /** Where each kind closes next; -1 once it closes nowhere. */
  const next: Record<string, number> = {}
  for (let m = open.exec(row); m; m = open.exec(row)) {
    const kind = m[1].toLowerCase()
    const body = open.lastIndex
    if (next[kind] === undefined || (next[kind] >= 0 && next[kind] < body)) {
      const close = new RegExp(`</${kind}>`, 'gi')
      close.lastIndex = body
      next[kind] = close.exec(row)?.index ?? -1
    }
    if (next[kind] < 0) continue
    cells.push(row.slice(body, next[kind]))
    open.lastIndex = next[kind] + kind.length + 3
  }
  return cells
}

/** "Arvika | Shop GmbH" or "Arvika - Shop" (site name from og:site_name) → "Arvika". */
export function stripSiteName(title: string, site?: string): string {
  let t = decodeEntities(title).replace(/\s+/g, ' ').trim()
  if (site) {
    const s = decodeEntities(site).trim().toLowerCase()
    for (const sep of [' | ', ' - ', ' – ', ' · ', ' • ', ' │ '])
      if (s && t.toLowerCase().endsWith(`${sep}${s}`)) t = t.slice(0, -(sep.length + s.length)).trim()
  }
  // "Galaxy A57 bei MediaMarkt kaufen": the shop named with "bei"/"at", with or without "kaufen".
  if (site) {
    const s = decodeEntities(site)
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (s) t = t.replace(new RegExp(`\\s+(bei|at|von)\\s+${s}(\\s+(kaufen|bestellen|shoppen))?$`, 'i'), '').trim()
  }
  // A pipe almost never belongs to a product name; what follows it is the shop.
  const pipe = t.search(/ [|│] /)
  if (pipe > 0) t = t.slice(0, pipe).trim()
  // Search-engine tails: "… günstig online kaufen", "… jetzt bestellen".
  return t.replace(/\s+(jetzt\s+)?(günstig\s+)?(online\s+)?(kaufen|bestellen|shoppen)(\s+bei\s+.*)?$/i, '').trim()
}

/**
 * Microdata written on visible elements (`<span itemprop="brand">Nordhaus</span>`), read only
 * inside the part of the page that declares itself a Product – breadcrumbs carry "name" too.
 */
function microdataText(html: string): Record<string, string> {
  const start = html.search(/itemtype=["']https?:\/\/schema\.org\/Product["']/i)
  if (start < 0) return {}
  const scope = html.slice(start, start + 400_000)
  const out: Record<string, string> = {}
  /** Where the element read last closes: what stands inside it is its text, not a value of its own. */
  let done = 0
  for (const m of openTags(scope, '\\w+')) {
    const [tag, name, rest] = m
    const prop = rest.match(/(?<![-\w])itemprop=["'](\w+)["']/i)
    if (!prop || m.index < done) continue
    const body = closedBy(scope, m.index + tag.length, name, 2000)
    if (body === null) continue
    done = m.index + tag.length + body.length + name.length + 3
    const key = prop[1].toLowerCase()
    // A brand with parts of its own names itself in one; what else stands there is not its name.
    const named = /(?<![-\w])itemscope\b/i.test(rest)
      ? [...body.matchAll(/<meta\b[^<>]*>/gi)].map((x) => attrs(x[0])).find((a) => a.itemprop === 'name')?.content
      : undefined
    // A machine value in `content` ("1234.50") wins over the shown text ("1.234,50 €").
    const text = (attrs(tag).content ?? named ?? decodeEntities(stripTags(body))).replace(/\s+/g, ' ').trim()
    if (text && !(key in out)) out[key] = text
  }
  return out
}

/**
 * The visible text of the page part that declares itself a Product (bounded), for dimensions
 * named in running text. Short descriptions often carry no itemprop of their own. Different
 * values further down (size variants, recommendations) make the dimension contradictory, and
 * a contradictory dimension is left empty (src/domain/page-import.ts).
 */
function productText(html: string): string {
  const start = html.search(/itemtype=["']https?:\/\/schema\.org\/Product["']/i)
  return start < 0 ? '' : decodeEntities(stripTags(html.slice(start, start + 60_000).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' '))).replace(/\s+/g, ' ')
}

/**
 * Dimensions named in running text: "eine Gesamtbreite von 130 cm, eine Höhe von 196 cm".
 * Only a named dimension with one number and a unit counts; "39-43 cm" does not.
 */
export function proseDimensions(text: string): { name: string; value: string; unit: string; table: true }[] {
  const out: { name: string; value: string; unit: string; table: true }[] = []
  const re = /\b(gesamt)?(breite|höhe|hoehe|tiefe|gewicht)\s*(?:von|:|beträgt|betraegt)?\s*(?:ca\.?\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm|m|kg|g)\b(?!\s*[-–])/gi
  const seen = new Set<string>()
  for (const m of text.replace(/\s+/g, ' ').matchAll(re)) {
    const name = m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase()
    // Every mention counts (also repeated ones): differing values must show as a contradiction.
    if (seen.has(`${name} ${m[3]}`)) continue
    seen.add(`${name} ${m[3]}`)
    out.push({ name, value: m[3], unit: m[4].toLowerCase(), table: true })
  }
  return out
}

/** Markup that is not shown, whose text is not even markup. */
const UNSHOWN = [/<!--/, /<script\b/, /<style\b/, /<template\b/, /<noscript\b/, /<svg\b/].map(
  (open) => [open, new RegExp(open.source === '<!--' ? '--!?>' : `</${open.source.slice(1, -2)}>`)] as const,
)
const BLOCK = /^(br|p|li|ul|ol|div|tr|table|dt|dd|dl|h[1-6]|section|article)$/i
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i
/** Not about this product: the site's frame, pickers, what others wrote and what else is for sale. */
const ELSEWHERE_TAG = /^(header|nav|footer|aside|dialog|select|textarea)$/i
/* Also in src/page-reader.js. A class that only mentions them ("has-reviews") does not count. */
const ELSEWHERE_NAME = /(^|\s)(woocommerce-|product-)?(reviews?|related|recommend|upsell|cross-?sell|bewertung)/i

/** The page without the parts that are elsewhere, in one pass: each ends where its own tag closes. */
function ownParts(html: string): string {
  let out = ''
  let kept = 0
  let inside = ''
  let depth = 0
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9]*)(?![a-z0-9])([^<>]*)>/gi)) {
    const [tag, closing, name, rest] = m
    const kind = name.toLowerCase()
    if (inside) {
      if (kind !== inside) continue
      depth += closing ? -1 : 1
      if (depth) continue
      inside = ''
      kept = m.index + tag.length
    } else if (!closing && !VOID.test(kind) && !/^(html|body|main)$/.test(kind)) {
      const named = /(?:class|id|itemprop)\s*=/i.test(rest) ? attrs(tag) : {}
      if (!ELSEWHERE_TAG.test(kind) && ![named.class, named.id, named.itemprop].some((v) => v && ELSEWHERE_NAME.test(v))) continue
      out += `${html.slice(kept, m.index)}<br>`
      inside = kind
      depth = 1
    }
  }
  // One that never closes takes the rest with it: better nothing than a stranger's value.
  return inside ? out : out + html.slice(kept)
}

/** The text of a page or description, one line per block, however its source is wrapped. */
function textLines(html: string): string[] {
  let source = html
  for (const [open, close] of UNSHOWN) {
    let shown = ''
    let at = 0
    for (const hidden of between(source, open, close)) {
      shown += `${source.slice(at, hidden.start)}<br>`
      at = hidden.after
    }
    source = shown + source.slice(at)
  }
  source = ownParts(source)
  // Plain text ("description" in structured data) brings its own line breaks; markup does not.
  const wrapped = /<(br|p|li|div)\b/i.test(source) ? source.replace(/\s+/g, ' ') : source
  const marked = wrapped.replace(/<\/?([a-z][a-z0-9]*)(?![a-z0-9])[^<>]*>/gi, (_, tag: string) => (BLOCK.test(tag) ? '\n' : ' '))
  return decodeEntities(marked)
    .split(/[\r\n]+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line && line.length <= 600)
}

/* Also in src/page-reader.js, which picks the same lines from the open page. */
const MEASURE = '(?:(?:gesamt|außen|aussen|artikel|produkt|netto)[- ]?|(?:product|overall|net) )?(?:breite|höhe|hoehe|tiefe|gewicht|width|height|depth|weight)'
const SIZE = '(?:(?:produkt|artikel|außen|aussen)[- ]?|(?:product|overall) )?(?:maße|masse|abmessungen|abmessung|größe|groesse|size|dimensions|format)'
const LABEL = new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:(${MEASURE}|${SIZE})|material|farbe|colou?r)(?: ?\([^()]{0,30}\))?\s{0,3}(:?)\s{0,3}`, 'giu')
const BULLETS = /^[\s•·*✔✓–-]{0,5}$/

/** Without the separators at its end – read from the back: `[…]+$` retries from every one. */
function trimEnd(s: string): string {
  let end = s.length
  while (end && /[\s,;|/]/.test(s[end - 1])) end--
  return s.slice(0, end)
}

/**
 * Size, weight, material and colour written as labelled lines ("Maße (B x H x T): 60 x 180 x 55 cm",
 * "Product weight: 350g"). A label counts at the start of its line, or right after the measure
 * before it ("152 x 88 x 42 mm Gewicht: 260 g") – "Verpackung Breite:" is not the product's.
 */
export function labelledSpecs(lines: string[]): { name: string; value: string; table: true }[] {
  const out: { name: string; value: string; table: true }[] = []
  const seen = new Set<string>()
  // After a heading such as "Verpackung" the measures that follow it are not the product's.
  let foreign = false
  for (const line of lines) {
    const found: { at: number; from: number; name: string; measure: boolean; colon: boolean }[] = []
    for (const m of line.matchAll(LABEL)) {
      const last = found.at(-1)
      const starts = last ? /\d\s?(mm|cm|m|kg|g)\s?[,;|/]?\s?$/i.test(line.slice(last.from, m.index)) : BULLETS.test(line.slice(0, m.index))
      if (!starts) {
        if (!last) break
        continue
      }
      const name = m[0].replace(/[\s:]+$/, '')
      found.push({ at: m.index, from: m.index + m[0].length, name, measure: !!m[1], colon: !!m[2] })
    }
    if (!found.length) foreign = line.length <= 60 && !/\d/.test(line) && /verpackung|packag|paket|karton|display|bildschirm|screen|sitz/i.test(line)
    for (const [i, label] of found.entries()) {
      if (foreign && label.measure) continue
      const value = trimEnd(line.slice(label.from, found[i + 1]?.at).split(' | ')[0])
      // A measure starts with its number ("ca. 51 kg", "H175 x B130"); without a colon only that counts.
      const fits = label.measure
        ? /^(ca\.? ?)?([bhtwdl] ?:? ?)?\d/i.test(value) && value.length <= 80
        : label.colon && !!value && value.length <= 80 && value.split(' ').length <= 8
      const key = `${label.name} ${value}`.toLowerCase()
      if (!fits || seen.has(key) || out.length >= 30) continue
      seen.add(key)
      out.push({ name: label.name, value, table: true })
    }
  }
  return out
}

/** Any other "Label: value" line. Only ever fills a field the comparison already has. */
function statedLines(lines: string[]): { name: string; value: string }[] {
  const out = new Map<string, { name: string; value: string }>()
  for (const line of lines) {
    // Size, weight, material and colour are data-sheet lines already (labelledSpecs).
    if (labelledSpecs([line]).length) continue
    const m = line.match(/^[\s•·*✔✓–-]{0,5}(\p{L}[^:]{1,40}):\s+(.{1,120})$/u)
    // Two labels on one line ("Anzeige: LCD, Strom: Akku") are not one value.
    if (m && !/\p{L}:\s/u.test(m[2]) && !out.has(m[1].toLowerCase())) out.set(m[1].toLowerCase(), { name: m[1].trim(), value: m[2] })
    if (out.size >= 40) break
  }
  return [...out.values()]
}

/**
 * What a page states about its product: JSON-LD first, then microdata and Open Graph, the
 * breadcrumb as the kind of product, and data-sheet tables. Only well-formed values survive.
 */
export function extractProductFacts(html: string): ProductFacts {
  const raw: Record<string, any> = {}
  for (const { body } of between(html, LD_JSON, SCRIPT_END)) {
    try {
      ldFacts(JSON.parse(body.trim()), raw)
    } catch {
      /* broken JSON-LD is common; ignore */
    }
  }
  const meta: Record<string, string> = {}
  for (const m of html.matchAll(new RegExp(META, 'gi'))) {
    const a = attrs(m[0])
    const key = (a.itemprop || a.property || a.name || '').toLowerCase()
    if (key && a.content && !(key in meta)) meta[key] = a.content
  }
  const micro = microdataText(html)
  for (const [k, v] of Object.entries(micro)) if (!(k in meta)) meta[k] = v
  raw.gtin ??= GTIN_KEYS.map((k) => meta[k]).find((v) => v !== undefined)
  raw.mpn ??= meta.mpn
  if (raw.price === undefined && (meta.pricecurrency ?? meta['product:price:currency'] ?? '').toUpperCase() === 'EUR')
    raw.price = meta.price ?? meta['product:price:amount']
  // Amazon: the price of the buy box, in the data the page keeps for it (euros only).
  const buybox = html.match(/"desktop_buybox_group_1"\s*:\s*\[\s*\{[^{}]*?"priceAmount"\s*:\s*(\d+(?:\.\d+)?)\s*,\s*"currencySymbol"\s*:\s*"€"/)
  if (raw.price === undefined && buybox) raw.price = Number(buybox[1])
  // Amazon: the title shown above the product (its pages have no og:title).
  for (const m of openTags(html, 'span')) {
    if (!/\bid=["']productTitle["']/i.test(m[2])) continue
    const shown = closedBy(html, m.index + m[0].length, 'span', 1000)
    if (!shown) continue
    raw.name ??= decodeEntities(stripTags(shown)).replace(/\s+/g, ' ').trim() || undefined
    break
  }
  // The page title before a generic itemprop "name" (often a breadcrumb step such as "Startseite"),
  // without the shop's name appended ("Regal Arvika | Shop GmbH").
  raw.name ??= stripSiteName(meta['og:title'] ?? meta.name ?? '', meta['og:site_name'])
  // "Hersteller: Nordhaus" → "Nordhaus"
  raw.brand ??= (meta.brand ?? meta['product:brand'] ?? meta['og:brand'])?.replace(/^(hersteller|marke|brand|manufacturer)\s*:\s*/i, '')
  raw.color ??= meta.color ?? meta['product:color']
  raw.description ??= meta.description ?? meta['og:description']
  // The breadcrumb's last step that is not the product itself names its kind ("Kleiderschränke").
  const crumbs: string[] = raw.crumbs ?? []
  const own = String(raw.name ?? '').toLowerCase()
  raw.category ??= meta.category ?? meta['product:category'] ?? [...crumbs].reverse().find((c) => c.toLowerCase() !== own && !own.startsWith(c.toLowerCase()))
  const table = tableSpecs(html)
  // A data sheet that names the brand or the GTIN ("Marke", "Global Trade Identification
  // Number", as Amazon's does) fills them when nothing better stated them.
  const sheet = (re: RegExp) => table.find((t) => re.test(t.name))?.value
  raw.brand ??= sheet(/^(marke|brand)$/i) ?? sheet(/^(hersteller|manufacturer)$/i)
  raw.gtin ??= sheet(/^(ean|gtin|ean[- ]?code|global trade identification number)$/i)?.split(/[\s,;]+/)[0]
  const lines = [...textLines(html), ...textLines(String(raw.description ?? ''))]
  raw.lines = statedLines(lines)
  // A table row is a line of text too: what the data sheet already says is not said twice.
  const same = (s: { name: string; value: string }) => `${s.name} ${s.value}`.toLowerCase()
  const listed = new Set(table.map(same))
  raw.specs = [
    ...(raw.specs ?? []),
    ...apolloFeatures(html, raw.sku),
    ...table,
    ...labelledSpecs(lines).filter((s) => !listed.has(same(s))),
    ...proseDimensions(`${stripTags(String(raw.description ?? ''))} ${productText(html)}`),
  ]
  return cleanFacts(raw)
}
