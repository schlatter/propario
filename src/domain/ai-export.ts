/**
 * A comparison as plain text for one's own AI ("Copy for my AI"): requirements with their
 * priority, the budget, and every product with its price, fields, verdicts, outside ratings and
 * the notes everyone in the comparison sees – with a request: help to decide (the default), more
 * products to look at, or the person's own question. Nothing leaves Propario
 * by itself; the person pastes it where they choose. Names of people are left out: ratings
 * appear as stars only, and each person's verdicts under a letter (A is the one copying), with
 * the taste they add up to (src/domain/taste.ts), so an AI can suggest what fits it.
 *
 * It ends with the products as a table the AI can answer with: pasted back into "Add or update
 * products" (src/import/merge.ts), its rows update the products they name and add new ones.
 */
import { toCents, written, decimalOf } from './values'
import type { Product, Project, PropertyDef, Requirement } from '../db/types'
import type { Formatters } from '../i18n'
import type { Messages } from '../i18n/en'
import { isFavorite, statusOf } from './verdict.ts'
import { linkKey, unescapeLinks, withoutTracking } from './links.ts'
import { displayName, exclusionText, formatValue } from './display.ts'
import { evaluate, isBudget, isComplete, opText, type Summary } from './requirements.ts'
import { reviewSummary } from './reviews.ts'
import { productTargetFor, reqTargetFor } from '../import/synonyms.ts'
import type { Cell, Grid } from '../import/excel'
import { markdownGrids } from '../import/table-text.ts'
import { leanText, rowName, taste, type Lean, type Taste } from './taste.ts'

interface Input {
  project: Project
  products: Product[]
  properties: PropertyDef[]
  rules: Requirement[]
  propMap: Map<string, PropertyDef>
  summaries: Map<string, Summary>
  /** The person copying: their verdicts are A's. */
  me?: string
}

/** People as letters, A first: names stay in Propario. */
const letter = (i: number) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '')

/**
 * Who gets which letter: the person copying first (A, even with only neutral verdicts or none),
 * then everyone with a verdict or star, in the order of the products.
 */
export function lettered(products: Product[], me?: string): string[] {
  const ids = new Set<string>(me ? [me] : [])
  for (const p of products) {
    if (p.ownedFrom) continue
    for (const id of Object.keys(p.votes ?? {})) ids.add(id)
    for (const [id, on] of Object.entries(p.favorites ?? {})) if (on) ids.add(id)
  }
  return [...ids]
}

/** The products table's verdicts column; src/import/synonyms.ts ignores exactly this header when reading back. */
export const verdictsColumn = (m: Messages) => `${m.verdict.column} (A, B …)`

/** Each person's verdict and star on one product, by letter: "A: Like ★; B: Dislike". */
function verdictsOf(p: Product, people: string[], m: Messages): string {
  return people
    .map((id, i) => {
      const v = p.votes?.[id]
      const parts = [v ? m.verdict.short[v] : '', p.favorites?.[id] !== undefined && isFavorite(p, id) ? '★' : ''].filter(Boolean)
      return parts.length ? `${letter(i)}: ${parts.join(' ')}` : ''
    })
    .filter(Boolean)
    .join('; ')
}

/** The taste section: together, then each person's own lean where it differs, then where people part. */
function tasteLines(t: Taste, people: string[], m: Messages, fmt: Formatters): string[] {
  if (!t.rows.length) return []
  const say = (lean: Lean, row: Taste['rows'][number]) => {
    const x = leanText(lean, row.prop, m, fmt)
    const of = (s: string) => (s ? ` (${s})` : '')
    return [x.liked && `${m.taste.liked} ${x.liked}${of(x.likedOf)}`, x.disliked && `${m.taste.disliked} ${x.disliked}${of(x.dislikedOf)}`]
      .filter(Boolean)
      .join(', ')
  }
  const lines = [`## ${m.ai.tasteTitle}`, '', m.ai.tasteHint, '']
  for (const row of t.rows) {
    const parts = [
      ...(row.together ? [`${t.people.length > 1 ? `${m.taste.together}: ` : ''}${say(row.together, row)}`] : []),
      ...(t.people.length > 1
        ? t.people.map((id) => [people.indexOf(id), row.people.get(id)] as const).flatMap(([i, l]) => (l ? [`${letter(i)}: ${say(l, row)}`] : []))
        : []),
    ]
    lines.push(`- ${rowName(row, m)}: ${parts.join(' · ')}${row.differs ? ` (${m.taste.differs})` : ''}`)
  }
  return [...lines, '']
}

/** A requirement's rule after its words, as " – Depth (cm) ≤ 40"; nothing when it is checked by hand. */
function ruleOf(r: Requirement, propMap: Map<string, PropertyDef>, m: Messages, fmt: Formatters): string {
  const c = r.condition
  if (!c || !isComplete(c)) return ''
  const field = c.target.kind === 'property' ? propMap.get(c.target.propertyId) : null
  const target = c.target.kind !== 'property' ? m.field[c.target.kind] : field ? withUnit(field) : '?'
  return ` – ${target} ${opText(c.op, m)}${c.value !== undefined && c.value !== '' ? ` ${written(c.value, fmt.decimal)}` : ''}`
}

/** A field's name with its unit, unless the name says it already, as a word of its own: "Weight" does not say "g". */
const withUnit = (p: PropertyDef) => {
  const at = p.unit ? p.name.toLowerCase().lastIndexOf(p.unit.toLowerCase()) : -1
  const says = at >= 0 && !/\p{L}$/u.test(p.name.slice(0, at)) && !/^\p{L}/u.test(p.name.slice(at + p.unit.length))
  return p.unit && !says ? `${p.name} (${p.unit})` : p.name
}

export function comparisonForAi(d: Input, m: Messages, fmt: Formatters, request = m.ai.prompt): string {
  const lines: string[] = [`# ${d.project.name}${d.project.category ? ` (${d.project.category})` : ''}`, '', request.trim() || m.ai.prompt, '']
  if (d.project.description) lines.push(d.project.description, '')

  if (d.rules.length) {
    lines.push(`## ${m.product.requirements}`)
    for (const r of d.rules) lines.push(`- [${m.priority[r.priority]}] ${r.label}${ruleOf(r, d.propMap, m, fmt)}${r.description ? ` – ${r.description}` : ''}`)
    lines.push('')
  }
  const t = taste(d.products, d.properties, d.me)
  const people = lettered(d.products, d.me)
  lines.push(...tasteLines(t, people, m, fmt))

  lines.push(`## ${m.ai.products(d.products.length)}`)
  for (const p of d.products) {
    const status =
      p.candidate === 'excluded'
        ? `${m.candidate.excluded}${exclusionText(p, m) ? `: ${exclusionText(p, m)}` : ''}`
        : `${m.candidate[statusOf(p)]}${isFavorite(p) ? `, ${m.verdict.favorite}` : ''}`
    lines.push('', `### ${displayName(p, m)} – ${status}${d.project.decisionProductId === p.id ? ` – ${m.project.decision}` : ''}`)
    const price = p.price !== null ? `${fmt.money(p.price)}${p.priceDate ? ` (${fmt.date(p.priceDate)})` : ''}` : p.priceNote
    if (price) lines.push(`- ${m.field.price}: ${price}${p.retailer ? `, ${p.retailer}` : ''}`)
    if (p.url) lines.push(`- ${m.field.url}: ${p.url}`)
    for (const [label, v] of [
      [m.field.productType, p.productType],
      [m.field.variant, p.variant],
    ] as const)
      if (v) lines.push(`- ${label}: ${v}`)
    const values = d.properties
      .map((prop) => [prop.name, formatValue(prop, p.values?.[prop.id], m, fmt)] as const)
      .filter(([, v]) => v)
      .map(([k, v]) => `${k}: ${v}`)
    if (values.length) lines.push(`- ${m.product.properties}: ${values.join('; ')}`)
    const failed = d.rules.filter((r) => evaluate(r, p, d.propMap) === 'fail').map((r) => r.label)
    const open = d.rules.filter((r) => r.priority !== 'info' && evaluate(r, p, d.propMap) === 'unknown').map((r) => r.label)
    if (failed.length) lines.push(`- ${m.ai.notMet}: ${failed.join(', ')}`)
    if (open.length) lines.push(`- ${m.ai.unknown}: ${open.join(', ')}`)
    const s = d.summaries.get(p.id)
    if (s?.fit !== null && s?.fit !== undefined) lines.push(`- ${m.check.fit}: ${s.fit} %`)
    const reviews = reviewSummary(p.reviews, 'product')
    if (reviews.sources) lines.push(`- ${m.review.column}: ${reviews.score}/100 (${m.review.sources(reviews.sources)})`)
    const stars = p.ratings.map((r) => r.stars).filter((x): x is number => x !== null)
    if (stars.length) lines.push(`- ${m.field.ratings}: ${stars.map((x) => `${x}/5`).join(', ')}`)
    const verdicts = verdictsOf(p, people, m)
    if (verdicts) lines.push(`- ${m.verdict.column}: ${verdicts}`)
    for (const [label, v] of [
      [m.field.pros, p.pros],
      [m.field.cons, p.cons],
      [m.field.overall, p.overall],
      [m.field.comments, p.comments],
    ] as const)
      if (v.trim()) lines.push(`- ${label}: ${v.trim().replace(/\s*\n\s*/g, ' / ')}`)
  }
  lines.push('', `## ${m.ai.tableTitle}`, '', `${m.ai.tableHint} ${m.ai.linkRule}`, '', ...productTable(d, m, people))
  return lines.join('\n') + '\n'
}

/**
 * The start of a comparison for one's own AI: what the person wrote (a name is enough; goal,
 * budget, requirements and product links where they are there) with one request: a few criteria
 * and products at once, no questions first, and every later reply with the whole tables again, so
 * one can stop at any time. Propario reads the two tables back: requirements with a rule it can
 * check (src/import/merge.ts `planRequirements`), and products with their links and the values
 * those rules look at (`planMerge`).
 */
export function startForAi(d: Pick<Input, 'project' | 'products' | 'rules' | 'propMap'>, m: Messages, fmt: Formatters): string {
  const p = d.project
  const lines: string[] = [`# ${p.name}${p.category ? ` (${p.category})` : ''}`, '', m.ai.startPrompt, '']
  if (p.description.trim()) lines.push(`## ${m.project.descriptionLabel}`, '', p.description.trim(), '')
  if (d.rules.length) {
    lines.push(`## ${m.product.requirements}`)
    // The budget is one of them (`withBudget`), and its words are its rule.
    for (const r of d.rules) lines.push(`- [${m.priority[r.priority]}] ${r.label}${isBudget(r) ? '' : ruleOf(r, d.propMap, m, fmt)}`)
    lines.push('')
  }
  const known = d.products.filter((x) => x.url || displayName(x, m))
  if (known.length) {
    lines.push(`## ${m.ai.products(known.length)}`)
    for (const x of known) lines.push(`- ${displayName(x, m)}${x.url ? `: ${x.url}` : ''}`)
    lines.push('')
  }
  const row = (cells: string[]) => `| ${cells.join(' | ')} |`
  const sep = (n: number) => `|${' --- |'.repeat(n)}`
  const reqHead = [m.field.priority, m.field.requirement, m.field.rule, m.field.description]
  const productHead = [m.field.url, m.field.brand, m.field.model, m.field.price, '…']
  lines.push(
    `## ${m.ai.startFormatTitle}`,
    '',
    `${m.ai.startFormat} ${m.ai.linkRule}`,
    '',
    row(reqHead),
    sep(reqHead.length),
    '',
    row(productHead),
    sep(productHead.length),
    '',
  )
  return lines.join('\n')
}

/**
 * Cells as Markdown keeps them: backslashes and pipes escaped (backslashes first, so `a\|b` cannot
 * turn into an escaped backslash and a real pipe), no line breaks. src/import/table-text.ts reads
 * them back.
 */
const mdCell = (s: string) =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' / ')
    .trim()

/**
 * The products as a Markdown table; values plain (numbers without unit, dates ISO) so they read back
 * exactly. With `t`, a last column holds the verdicts by letter; reading the table back ignores it
 * (src/import/synonyms.ts), so an AI that keeps it changes nothing.
 */
export function productTable(d: Pick<Input, 'products' | 'properties'>, m: Messages, people: string[] = []): string[] {
  const own: [string, (p: Product) => string][] = (
    [
      ['url', m.field.url],
      ['brand', m.field.brand],
      ['model', m.field.model],
      ['variant', m.field.variant],
      ['productType', m.field.productType],
      ['price', m.field.price],
      ['retailer', m.field.retailer],
      ['gtin', m.field.gtin],
      ['mpn', m.field.mpn],
    ] as const
  )
    // Link, name and price always; the rest only when some product has it.
    .filter(([key]) => ['url', 'brand', 'model', 'price'].includes(key) || d.products.some((p) => p[key]))
    .map(([key, label]) => [label, (p: Product) => (key === 'price' ? (p.price === null ? '' : String(toCents(p.price))) : String(p[key] ?? ''))])
  const fields: [string, (p: Product) => string][] = d.properties.map((prop) => [
    withUnit(prop),
    (p) => {
      const v = p.values?.[prop.id]
      if (v === null || v === undefined) return ''
      if (typeof v === 'boolean') return v ? m.common.yes : m.common.no
      return written(v, decimalOf(m.locale))
    },
  ])
  const verdicts: [string, (p: Product) => string][] = d.products.some((p) => verdictsOf(p, people, m))
    ? [[verdictsColumn(m), (p) => verdictsOf(p, people, m)]]
    : []
  const cols = [...own, ...fields, ...verdicts]
  const row = (cells: string[]) => `| ${cells.map(mdCell).join(' | ')} |`
  return [row(cols.map(([h]) => h)), `|${cols.map(() => ' --- |').join('')}`, ...d.products.map((p) => row(cols.map(([, get]) => get(p))))]
}

/** A column that says which product a row is. */
const NAMES_PRODUCT = new Set(['url', 'link', 'brand', 'model', 'gtin'])

const isLink = (c: Cell | null) => /^https?:\/\//i.test(c?.link ?? c?.w ?? '')

export interface AnswerTables {
  /** In the order of the text; only tables with rows that the import can read. */
  products: Grid[]
  requirements: Grid[]
  /** The one of each kind that is read unless the person chooses another; -1 when there is none. */
  product: number
  requirement: number
}

/** Whether a column header is a field of the comparison. */
type IsField = (header: string) => boolean

/**
 * The tables of an AI's answer, by kind, told apart as the import does (src/import/excel.ts
 * `detectHeader`). A long chat holds several of a kind: proposals first, the final one at the end,
 * so the last is read – of the product tables the last with product links and a price or brand, as
 * a short one after it only sums up or names sources.
 */
export function answerTables(text: string, isField: IsField = () => false): AnswerTables {
  const products: Grid[] = []
  const requirements: Grid[] = []
  for (const grid of markdownGrids(text)) {
    if (grid.length < 2) continue
    const names = grid[0].map((c) => c?.w ?? '')
    const about = new Set(names.map(reqTargetFor))
    if (about.has('priority') && about.has('label')) requirements.push(grid)
    else if (namesProducts(names, isField)) products.push(grid)
  }
  const last = (f: (g: Grid) => boolean) => products.findLastIndex(f)
  const full = last((g) => {
    const targets = g[0].map((c) => productTargetFor(c?.w ?? ''))
    return (targets.includes('price') || targets.includes('brand')) && g.slice(1).some((row) => row.some((c, i) => LINK.has(targets[i] ?? '') && isLink(c)))
  })
  // "Priority | Name | Price | Link" can be meant as either; one without a price or link is surely about requirements.
  const plain = requirements.findLastIndex((g) => !g[0].some((c) => ABOUT_PRODUCT.has(productTargetFor(c?.w ?? '') ?? '')))
  const linked = last((g) => g.slice(1).some((row) => row.some(isLink)))
  return {
    products,
    requirements,
    product: full >= 0 ? full : linked >= 0 ? linked : products.length - 1,
    requirement: plain >= 0 ? plain : requirements.length - 1,
  }
}
const LINK = new Set(['url', 'link'])
const ABOUT_PRODUCT = new Set(['url', 'link', 'price'])

/** A column that says which product a row is, and one more that says something about it. */
function namesProducts(names: string[], isField: IsField): boolean {
  const targets = new Set<string>()
  let fields = 0
  for (const n of names) {
    const t = productTargetFor(n)
    if (t && t !== 'ignore' && !targets.has(t)) targets.add(t)
    else if (n && isField(n)) fields++
  }
  return [...NAMES_PRODUCT].some((t) => targets.has(t)) && targets.size + fields >= 2
}

/**
 * Whether a table lost its format on the way: marked and copied from the chat's page, its cells
 * stand one below the other or between tabs. Seen by its header: three of the names we ask for in
 * a row. Not when a table of products is there, and a list ("- Price") is none.
 */
export function lostTable(text: string): boolean {
  let run = 0
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('|')) continue
    for (const cell of line.split('\t')) {
      const word = cell.trim()
      if (!word) continue
      run =
        word.length <= MAX_HEADER && /^\p{L}/u.test(word) && (HEADER.has(reqTargetFor(word) ?? '') || HEADER.has(productTargetFor(word) ?? '')) ? run + 1 : 0
      if (run === 3) return !answerTables(text).products.length
    }
  }
  return false
}
const HEADER = new Set(['priority', 'label', 'rule', 'description', 'url', 'brand', 'model', 'price'])
const MAX_HEADER = 40

/**
 * An AI's answer as the panel shows it: the prose to read – without Markdown's emphasis marks and
 * without its tables – and what the tables hold that will be read (`answerTables`). A table with
 * priority and requirement columns holds requirements, one with a link, brand or model column
 * products (`linked`: with addresses to read); any other table, such as pros and cons, is neither. The tables themselves are read only
 * by "Add or update products".
 */
export function splitAnswer(text: string, isField?: IsField): { prose: string; rows: number; requirements: number; linked: boolean } {
  const prose = text
    .split('\n')
    // The tables, and the code block they were asked for in.
    .filter((l) => !/^\s*(\||```)/.test(l))
    .join('\n')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  const t = answerTables(text, isField)
  const products = t.products[t.product]?.slice(1) ?? []
  return { prose, rows: products.length, requirements: (t.requirements[t.requirement]?.length ?? 1) - 1, linked: products.some((row) => row.some(isLink)) }
}

const MAX_LINKS = 20

/** A picture or a site's icon, as a chat puts them between its sentences: never a product page. */
const PICTURE = /^https?:\/\/(images\.openai\.com\/|[^?#]*\/s2\/favicons\?|[^?#]*\.(avif|gif|jpe?g|png|svg|webp)([?#]|$))/i

/**
 * The product links an answer names in its text – as it does after searching the web – that the
 * comparison does not have yet: each once, without trailing punctuation or pictures, at most 20.
 * None when the answer has a table of products: that is what to take, and adding links beside it
 * would make each product twice. Not asked when that table was lost in copying
 * (`lostTable`): its links are the sources too. Which of them are products the person decides; Propario then
 * reads each page itself. Tracking parameters (utm_source=chatgpt.com …) are dropped.
 */
export function answerLinks(text: string, known: { url: string; links?: string[] }[]): string[] {
  const have = new Set(
    known
      .flatMap((p) => [p.url, ...(p.links ?? [])])
      .filter(Boolean)
      .map(linkKey),
  )
  const out = new Map<string, string>()
  const { prose, rows } = splitAnswer(text)
  if (rows) return []
  for (const [raw] of unescapeLinks(prose).matchAll(/https?:\/\/[^\s<>"'()[\]|]+/gi)) {
    const url = raw.replace(/[.,;:!?*_]+$/, '')
    if (PICTURE.test(url)) continue
    const key = linkKey(url)
    if (!have.has(key) && !out.has(key)) out.set(key, withoutTracking(url))
    if (out.size >= MAX_LINKS) break
  }
  return [...out.values()]
}
