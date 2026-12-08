/**
 * What a person's own browser hands to Propario about a product: the "Add to Propario" bookmark
 * (src/page-reader.js) sends the open shop page's product parts, the share sheet a title. Both are
 * untrusted – any site can open Propario's share address – so they go through the same parser
 * and checks as a page the server read, and nothing is saved before a comparison is chosen.
 */
import { extractImageCandidates, extractProductFacts, stripSiteName } from '../shared/page-facts.ts'
import { cleanFacts, type ProductFacts } from '../shared/product-facts.ts'

/** The bookmark sends at most 300 000 characters of page (plus line breaks); encoded they are longer. */
const MAX_HASH = 2_000_000
const MAX_HTML = 320_000

export interface SharedPage {
  url: string
  facts: ProductFacts
}

/** A shared title as a product name: without the shop's name; nothing when it is a link or too long. */
export function sharedName(title: string | null | undefined): string | undefined {
  const t = (title ?? '').slice(0, 300).trim()
  if (!t || /https?:\/\/|^www\./i.test(t)) return undefined
  return cleanFacts({ name: stripSiteName(t) }).name
}

/** The page the bookmark sent (`#page=…`), or null when there is none or it cannot be read. */
export function readSharedPage(hash: string): SharedPage | null {
  if (!hash.startsWith('#page=') || hash.length > MAX_HASH) return null
  try {
    const sent = JSON.parse(decodeURIComponent(hash.slice('#page='.length))) as { url?: unknown; title?: unknown; html?: unknown }
    if (typeof sent.url !== 'string' || typeof sent.html !== 'string' || sent.html.length > MAX_HTML) return null
    const url = new URL(sent.url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.username = ''
    url.password = ''
    const facts = cleanFacts({ ...extractProductFacts(sent.html), images: extractImageCandidates(sent.html, url.href) })
    // The page's title only names a page that showed something of a product: not "Just a moment…".
    const product = Object.keys(facts).some((k) => k !== 'description')
    const name = facts.name ?? (product && typeof sent.title === 'string' ? sharedName(sent.title) : undefined)
    return { url: url.href, facts: { ...facts, ...(name ? { name } : {}) } }
  } catch {
    return null
  }
}

/** The bookmark's address: the reader, told where this Propario takes pages. */
export function bookmarklet(reader: string, target: string): string {
  const code = reader.replace(/^\/\*\*[\s\S]*?\*\/\s*/, '').replace("'__SHARE__'", () => JSON.stringify(target))
  return `javascript:${encodeURIComponent(code)}`
}
