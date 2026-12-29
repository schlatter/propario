/**
 * Reads a shop page's HTML: its pictures and what it states about the product. Used by the server
 * on the one page it fetches (server/product-image.ts) and by the browser on what a person's own
 * browser read from the open page (src/domain/shared-page.ts). The HTML is untrusted input: it is
 * only matched as text, never rendered, and only well-formed facts survive (product-facts.ts).
 */
import { attrs, between, decodeEntities, SCRIPT_END, stripTags } from './page-html.ts'
import { amount, isEuro, pageProduct, type PageSource } from './page-products.ts'
import { cleanFacts, FACT_LIMITS, type ProductFacts } from './product-facts.ts'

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

const GTIN_KEYS = ['gtin13', 'gtin', 'gtin14', 'gtin12', 'gtin8']
const MAX_CANDIDATES = 100

/** Candidate image URLs of an HTML page, best first, resolved against the page URL. */
export function extractImageCandidates(html: string, pageUrl: string, page: PageSource = {}): string[] {
  const og: string[] = []
  const twitter: string[] = []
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
    } else if ((a.rel || '').toLowerCase() === 'image_src' && a.href) other.push(a.href)
  }
  const { pictures, whole, sure, all } = pageProduct(html, { ...page, url: pageUrl })
  if (whole) other.unshift(...all('image'))
  // Amazon's pages state no Open Graph or JSON-LD picture: the main one in full size is
  // `data-old-hires` on the product image, the gallery `"hiRes":"…"` in the page's own script.
  for (const m of html.matchAll(/\bdata-old-hires\s*=\s*["'](https?:[^"']+)["']/gi)) hires.push(m[1])
  for (const m of html.matchAll(/"hiRes"\s*:\s*"(https?:[^"]+)"/g)) hires.push(m[1].replace(/\\\//g, '/'))
  const seen = new Set<string>()
  const result: string[] = []
  // The page's own picture first – unless the page is not surely about this product, which then shows only its own.
  const candidates = [...new Set(!whole && (sure || pictures.length) ? pictures : [...og, ...pictures, ...hires, ...twitter, ...other])]
  // Each is resolved against the page's address, which may be long: a few are all anyone tries.
  for (const raw of candidates.slice(0, MAX_CANDIDATES)) {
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
 * The data sheet that Höffner keeps in its page's preloaded state: sections of lines, each a label
 * with one or more values. Only that of the article with this SKU; the same list also holds
 * highlights without a label. "4 Stück" is the number 4.
 */
export function articleFeatures(html: string, sku: string | undefined): { name: string; value: string; table: true }[] {
  if (!sku) return []
  const [preloaded] = between(html, /<script>window\.__staticRouterHydrationData\s*=\s*JSON\.parse\(/, SCRIPT_END)
  if (!preloaded) return []
  let routes: any
  try {
    // The state is JSON written as a string.
    routes = JSON.parse(JSON.parse(preloaded.body.trim().replace(/\);?$/, '')))?.loaderData
  } catch {
    return []
  }
  // Only of an object: the values of a long string would be its characters, millions of them.
  if (!routes || typeof routes !== 'object') return []
  const article = Object.values<any>(routes).find((route) => route?.articleInfo?.article?.articleNo === sku)?.articleInfo.article
  const out: { name: string; value: string; table: true }[] = []
  for (const section of Array.isArray(article?.productSpecifications) ? article.productSpecifications : []) {
    if (typeof section?.name === 'string' && /verpackung|packstück|paket|karton/i.test(section.name)) continue
    for (const line of Array.isArray(section?.values) ? section.values : []) {
      if (out.length >= FACT_LIMITS.specs) return out
      if (typeof line?.label !== 'string' || !Array.isArray(line.values)) continue
      const values = line.values.slice(0, 20).filter((v: unknown) => typeof v === 'string')
      out.push({ name: line.label, value: values.join(', ').replace(/^(\d+) Stück$/, '$1'), table: true })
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
 * Dimensions named in the running text of the part that declares itself the product – short
 * descriptions often carry no itemprop of their own – and of its description: "eine Gesamtbreite
 * von 130 cm, eine Höhe von 196 cm". Only a named dimension with one number and a unit counts; "39-43 cm" does not. Different values
 * further down (size variants) contradict each other, and such a dimension is left empty
 * (src/domain/page-import.ts).
 */
export function proseDimensions(text: string): { name: string; value: string; unit: string; table: true; text: true }[] {
  const out: { name: string; value: string; unit: string; table: true; text: true }[] = []
  const re = /\b(gesamt)?(breite|höhe|hoehe|tiefe|gewicht)\s*(?:von|:|beträgt|betraegt)?\s*(?:ca\.?\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm|m|kg|g)\b(?!\s*[-–])/gi
  const seen = new Set<string>()
  for (const m of text.replace(/\s+/g, ' ').matchAll(re)) {
    const name = m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase()
    // Every mention counts (also repeated ones): differing values must show as a contradiction.
    if (seen.has(`${name} ${m[3]}`)) continue
    seen.add(`${name} ${m[3]}`)
    out.push({ name, value: m[3], unit: m[4].toLowerCase(), table: true, text: true })
  }
  return out
}

/** Markup that is not shown, whose text is not even markup. */
const UNSHOWN = [/<!--/, /<script\b/, /<style\b/, /<template\b/, /<noscript\b/, /<svg\b/].map(
  (open) => [open, new RegExp(open.source === '<!--' ? '--!?>' : `</${open.source.slice(1, -2)}>`)] as const,
)
const BLOCK = /^(br|p|li|ul|ol|div|tr|table|dt|dd|dl|h[1-6]|section|article)$/i
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i
/** Not about this product: the site's frame, pickers, what others wrote, what else is for sale and the carton. */
const ELSEWHERE_TAG = /^(header|nav|footer|aside|dialog|select|textarea)$/i
/* Also in src/page-reader.js. A class that only mentions them ("has-reviews") does not count. */
const ELSEWHERE_NAME =
  /(^|\s)(woocommerce-|product-)?(reviews?|related|recommend|upsell|cross-?sell|bewertung)|(^|\s)((?!(has|with|without|no|show|hide|and|und)-)[a-z]{1,20}-){1,3}reviews(?=\s|$)|(^|\s)((?!(has|with|without|no|show|hide|and|und)-)[a-z]{1,20}-){0,3}(packaging|verpackung)(?=\s|$)/i

const PACKAGING = /(packaging|verpackung)(\s|$)/i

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
      const names = [named.class, named.id, named.itemprop].filter((v) => v && ELSEWHERE_NAME.test(v))
      if (!ELSEWHERE_TAG.test(kind) && !names.length) continue
      // Of the carton its heading stays, for the measures that may stand behind the part (labelledSpecs).
      out += `${html.slice(kept, m.index)}<br>${names.some((v) => PACKAGING.test(v!)) ? 'Verpackung<br>' : ''}`
      inside = kind
      depth = 1
    }
  }
  // One that never closes takes the rest with it: better nothing than a stranger's value.
  return inside ? out : out + html.slice(kept)
}

/**
 * Where rows stand as spans side by side, the end of one before the next: behind "Höhe: 71 cm" comes a
 * span with a label of its own or a bold heading of a parcel, or any value is followed by a span whose label is a span too.
 * Never behind a label alone: "Breite:" and its "60 cm" stay together. Also in src/page-reader.js.
 */
const NEXT_ROW =
  /<\/span>(?<=:[^<>]{0,80}[^<>;:\s] ?<\/span>) ?(?=<span\b[^<>]{0,1000}> ?(?:<(?:b|strong)> ?[^<>]{0,20}(?:pack|paket|karton)|\p{L}[^<>:\d]{2,40}:))|<\/span>(?<=[^<>;:\s] ?<\/span>) ?(?=<span\b[^<>]{0,1000}> ?<span\b[^<>]{0,1000}> ?\p{L}[^<>:\d]{2,40}:)/giu

/**
 * A block's rows, if it starts with a size, weight, material or colour. Any other start may say whose they
 * are ("Verpackung:", "Sitz:", "Kommode Ada"), so the block stays one line, and so does all from
 * a parcel, an accessory or a heading such as "Sitz" on; "Sitzhöhe: 45 cm" is a row like any other.
 */
const endsOwnRows = (row: string) =>
  /verpackung|packag|packst|paket|karton|zubehör|accessor/i.test(row) || (NOT_THE_PRODUCT.test(row) && !/\d/.test(row) && !LABELLED.test(row))
function rowsOf(block: string): string[] {
  const rows = block.split(ROW_END).map((row) => row.replace(/\s+/g, ' ').trim())
  const parcel = rows.length > 1 && STARTS_LABELLED.test(rows[0]) ? rows.findIndex(endsOwnRows) : 0
  return parcel < 0 ? rows : [...rows.slice(0, parcel), rows.slice(parcel).join(' ').trim()]
}

/** The text of a page or description, one line per block, however its source is wrapped. */
function textLines(html: string, longest = 600): string[] {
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
  const marked = wrapped
    .replace(NEXT_ROW, `</span>${ROW_END}`)
    .replace(/<\/?([a-z][a-z0-9]*)(?![a-z0-9])[^<>]*>/gi, (_, tag: string) => (BLOCK.test(tag) ? '\n' : ' '))
  return decodeEntities(marked)
    .split(/[\r\n]+/)
    .flatMap(rowsOf)
    .filter((line) => line && line.length <= longest)
}

/* Also in src/page-reader.js, which picks the same lines from the open page. */
const MEASURE =
  '(?:(?:gesamt|außen|aussen|artikel|produkt|netto)[- ]?|(?:product|overall|net) )?(?:breite|höhe|hoehe|tiefe(?:/ausladung)?|gewicht|width|height|depth|weight)'
const SIZE = '(?:(?:produkt|artikel|außen|aussen|stell)[- ]?|(?:product|overall) )?(?:maße|masse|abmessungen|abmessung|größe|groesse|size|dimensions|format)'
const LABEL = new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:(${MEASURE}|${SIZE})|material|farbe|colou?r)(?: ?\([^()]{0,30}\))?\s{0,3}(:?)\s{0,3}`, 'giu')
/** "BxHxT" in front of the numbers. */
const ORDER = '(?:(?:[bhtwdl] ?[x×*/] ?){1,2}[bhtwdl] ?:? ?)?'
const STARTS_LABELLED = new RegExp(
  String.raw`^[\s•·*✔✓–-]{0,5}(?:${MEASURE}|${SIZE}|material|farbe|colou?r)(?: ?\([^()]{0,30}\))?\s{0,3}(?::|${ORDER}(?:ca\.? ?)?(?:[bhtwdl] ?:? ?)?\d)`,
  'i',
)
/** Headings whose sizes are not the product's; also in src/page-reader.js. */
const NOT_THE_PRODUCT = /verpackung|packag|packst|paket|karton|display|bildschirm|screen|sitz/i
const ROW_END = '\u0001'
const SIZE_LABEL = new RegExp(`^${SIZE}$`, 'i')
const BULLETS = /^[\s•·*✔✓–-]{0,5}$/

/* These three also in src/page-reader.js. */
/** The heading of one of several parcels: "Packstück 1", "Paket 2 von 3:", "1. Karton". "Box 4" may be a product. */
const PARCEL =
  /^((packstück|paket|karton|kollo|package|parcel|box(?= ?\d{1,2} ?\(?(of|von|\/))) ?((nr|no)\.? ?|# ?)?\d{1,2}|\d{1,2}\. ?(packstück|paket|karton|kollo|package|parcel))( ?\(?(von|of|\/) ?\d{1,2}\)?)? ?(:.*)?$/i
const LABELLED = /^[^:]{1,40}: ?\S/
/** A measure's name alone, its value in the next block. */
const MEASURE_NAME = /^(länge|breite|höhe|hoehe|tiefe|gewicht|volumen|length|width|height|depth|weight|volume):?$/i

/**
 * The lines without the parcels a product comes in: from such a heading on, every short line with
 * a number or only a measure's name is the parcel's, until one that is no "Label: value" line ("Retoure:").
 */
function withoutParcels(lines: string[]): string[] {
  let parcel = false
  return lines.filter((line) => {
    const short = line.length <= 60
    if (short && PARCEL.test(line)) parcel = true
    else if (!parcel) return true
    else if (!short || !(/\d/.test(line) || MEASURE_NAME.test(line))) {
      parcel = short && LABELLED.test(line)
      return true
    }
    return false
  })
}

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
      // "Größe: Breite: 140 cm": the second one names what the first announces.
      const announced = last?.colon && SIZE_LABEL.test(last.name) && !line.slice(last.from, m.index).trim()
      const starts = last ? announced || /\d\s?(mm|cm|m|kg|g)\s?[,;|/]?\s?$/i.test(line.slice(last.from, m.index)) : BULLETS.test(line.slice(0, m.index))
      if (!starts) {
        if (!last) break
        continue
      }
      const name = m[0].replace(/[\s:]+$/, '')
      found.push({ at: m.index, from: m.index + m[0].length, name, measure: !!m[1], colon: !!m[2] })
    }
    if (!found.length) foreign = line.length <= 60 && !/\d/.test(line) && NOT_THE_PRODUCT.test(line)
    for (const [i, label] of found.entries()) {
      if (foreign && label.measure) continue
      const value = trimEnd(line.slice(label.from, found[i + 1]?.at).split(' | ')[0])
      // A measure starts with its number ("ca. 51 kg", "H175 x B130", "BxHxT ca. 60 x 70 x 35 cm"); without a colon only that counts.
      const fits = label.measure
        ? /^((?:[bhtwdl] ?[x×*/] ?){1,2}[bhtwdl] ?:? ?)?(ca\.? ?)?([bhtwdl] ?:? ?)?\d/i.test(value) && value.length <= 80
        : label.colon && !!value && value.length <= 80 && value.split(' ').length <= 8
      const key = `${label.name} ${value}`.toLowerCase()
      if (!fits || seen.has(key) || out.length >= 30) continue
      seen.add(key)
      out.push({ name: label.name, value, table: true })
    }
  }
  return out
}

/**
 * Rows of a data sheet written as a list, whose two parts say by their class that they belong together:
 * `<li><span class="size-name">Sitzhöhe</span><span class="size-value">45 cm</span></li>`. Only those
 * among the page's own `lines`, and never a size, weight, material or colour: labelledSpecs reads those,
 * and knows the headings above them.
 */
const SIZE_NAME = new RegExp(String.raw`^(?:${MEASURE}|${SIZE}|eigengewicht|gewicht netto|[bhtwd])(?: ?\([^()]{0,30}\))? ?:?$`, 'i')
function listSpecs(html: string, lines: string[]): { name: string; value: string; table: true }[] {
  const out: { name: string; value: string; table: true }[] = []
  const own = new Set(lines)
  const row =
    /<li\b[^<>]{0,1000}>\s{0,100}<(span|div|p|b|strong)\b([^<>]{1,1000})>([^<>]{1,80})<\/\1>\s{0,100}<(span|div|p|b|strong)\b([^<>]{1,1000})>([^<>]{1,200})<\/\4>\s{0,100}<\/li>/gi
  const classes = (rest: string) => (attrs(`<i ${rest}>`).class ?? '').split(/\s+/)
  const text = (s: string) => decodeEntities(s).replace(/\s+/g, ' ').trim()
  for (const m of html.matchAll(row)) {
    if (out.length >= 30) break
    const values = classes(m[5])
    if (!classes(m[2]).some((c) => /(^|[-_])(name|label|key)$/i.test(c) && values.includes(c.replace(/(name|label|key)$/i, 'value')))) continue
    const [name, value] = [text(m[3]), text(m[6])]
    const line = `${name} ${value}`
    if (!name || !/[\p{L}\p{N}]/u.test(value) || /\$\{|\{\{/.test(line) || !own.has(line) || SIZE_NAME.test(name) || labelledSpecs([line]).length) continue
    out.push({ name: name.replace(/ ?:$/, ''), value, table: true })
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
 * What a page states about its product: JSON-LD and microdata first (page-products.ts), then Open
 * Graph, the breadcrumb as the kind of product, and data-sheet tables. Only well-formed values
 * survive. When the page does not tell which of several products it is about, the first one keeps
 * its name but gets no price and nothing from elsewhere on the page: empty is better than wrong.
 */
export function extractProductFacts(html: string, page: PageSource = {}): ProductFacts {
  const found = pageProduct(html, page)
  const { sure, whole, first, only } = found
  // Where only a part of the page is surely about it, tables and lines count from there alone.
  const shown = whole ? found.own : found.part
  const raw: Record<string, any> = { ...found.raw }
  if (!sure) delete raw.price
  if (whole) {
    raw.gtin ??= GTIN_KEYS.map(only).find((v) => v !== undefined)
    raw.mpn ??= only('mpn')
    if (isEuro(only('pricecurrency'))) raw.price ??= amount(only('price'))
    if (isEuro(first('product:price:currency'))) raw.price ??= amount(first('product:price:amount'))
    // Amazon: the price of the buy box, in the data the page keeps for it (euros only).
    const buybox = html.match(/"desktop_buybox_group_1"\s*:\s*\[\s*\{[^{}]*?"priceAmount"\s*:\s*(\d+(?:\.\d+)?)\s*,\s*"currencySymbol"\s*:\s*"€"/)
    if (buybox) raw.price ??= Number(buybox[1])
  }
  // Amazon: the title shown above the product (its pages have no og:title).
  for (const m of openTags(shown, 'span')) {
    if (!/\bid=["']productTitle["']/i.test(m[2])) continue
    const title = closedBy(shown, m.index + m[0].length, 'span', 1000)
    if (!title) continue
    raw.name ??= decodeEntities(stripTags(title)).replace(/\s+/g, ' ').trim() || undefined
    break
  }
  // The page title before a generic itemprop "name" (often a breadcrumb step such as "Startseite"),
  // without the shop's name appended ("Regal Arvika | Shop GmbH").
  if (whole) raw.name ??= stripSiteName(first('og:title') ?? first('name') ?? '', first('og:site_name'))
  if (whole) {
    raw.brand ??= only('brand') ?? first('product:brand') ?? first('og:brand')
    raw.color ??= only('color') ?? first('product:color')
    raw.description ??= first('description') ?? first('og:description')
    raw.category ??= only('category') ?? first('product:category')
  }
  // "Hersteller: Nordhaus" → "Nordhaus"
  raw.brand = raw.brand?.replace(/^(hersteller|marke|brand|manufacturer)\s*:\s*/i, '')
  // The breadcrumb's last step that is not the product itself names its kind ("Kleiderschränke").
  const own = String(raw.name ?? '').toLowerCase()
  if (whole) raw.category ??= [...found.crumbs].reverse().find((c) => c.toLowerCase() !== own && !own.startsWith(c.toLowerCase()))
  const ownLines = withoutParcels(textLines(shown))
  const table = [...tableSpecs(shown), ...listSpecs(shown, ownLines)]
  if (whole) {
    // A data sheet that names the brand or the GTIN ("Marke", "Global Trade Identification
    // Number", as Amazon's does) fills them when nothing better stated them.
    const sheet = (re: RegExp) => table.find((t) => re.test(t.name))?.value
    raw.brand ??= sheet(/^(marke|brand)$/i) ?? sheet(/^(hersteller|manufacturer)$/i)
    raw.gtin ??= sheet(/^(ean|gtin|ean[- ]?code|global trade identification number)$/i)?.split(/[\s,;]+/)[0]
  }
  const description = String(raw.description ?? '')
  const lines = [...ownLines, ...withoutParcels(textLines(description))]
  raw.lines = statedLines(lines)
  // A table row is a line of text too: what the data sheet already says is not said twice.
  const same = (s: { name: string; value: string }) => `${s.name} ${s.value}`.toLowerCase()
  const listed = new Set(table.map(same))
  raw.specs = [
    ...(raw.specs ?? []),
    ...apolloFeatures(html, raw.sku),
    ...articleFeatures(html, raw.sku),
    ...table,
    ...labelledSpecs(lines)
      .filter((s) => !listed.has(same(s)))
      .map((s) => ({ ...s, text: true })),
    ...proseDimensions([description, found.part].flatMap((part) => withoutParcels(textLines(part, Infinity))).join(' ')),
  ]
  return cleanFacts(raw)
}
