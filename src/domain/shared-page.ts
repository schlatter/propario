/**
 * What a person's own browser hands to Propario about a product: the "Add to Propario" bookmark
 * (src/page-reader.js) sends the open shop page's product parts, the share sheet a title. Both are
 * untrusted – any site can open Propario's share address – so they go through the same parser
 * and checks as a page the server read, and nothing is saved before a comparison or product is chosen.
 */
import { extractImageCandidates, extractProductFacts, stripSiteName } from '../shared/page-facts.ts'
import { MAX_ADDRESS, pageProduct } from '../shared/page-products.ts'
import { SMALL } from './url-facts.ts'
import { cleanFacts, type ProductFacts } from '../shared/product-facts.ts'

/** The bookmark sends at most 300 000 characters of page (plus line breaks); encoded they are longer. */
const MAX_HASH = 2_000_000
const MAX_HTML = 320_000

export interface SharedPage {
  url: string
  facts: ProductFacts
  /** Sent by a bookmark saved before it kept a page's products apart: it should be set up again. */
  outdated: boolean
}

/** A shared title as a product name: without the shop's name; nothing when it is a link or too long. */
export function sharedName(title: string | null | undefined): string | undefined {
  const t = (title ?? '').slice(0, 300).trim()
  if (!t || /https?:\/\/|^www\./i.test(t)) return undefined
  return cleanFacts({ name: stripSiteName(t) }).name
}

/** How a message begins that talks about the product instead of naming it. */
const CHAT = /^(schau|guck|sieh|see|hey|hallo|hello|hi|ich|gefunden|found|empfehlung)(?=[\s,:!]|$)/i
const message = (t: string) => CHAT.test(t) || /[:!?]$/.test(t)

/** Written like a name: at least two words, each with a capital or digit except "auf", "with" … inside. */
function nameLike(line: string): boolean {
  const words = line.split(/\s+/)
  return words.length >= 2 && !SMALL.has(words[0].toLowerCase()) && words.every((w) => SMALL.has(w) || !/^\p{Ll}/u.test(w))
}

/** What an app's share names the product: its title, and – less sure – the words before the link. */
export interface SharedNames {
  title?: string
  text?: string
}

/**
 * The names in a share. Many Android apps send no title but "Regal Cleo https://…". People also
 * write messages there, so the text counts only as one line before the link with nothing after it
 * and only when written like a name; it is used last, after what the address says.
 */
export function sharedNames(title: string | null | undefined, text: string | null | undefined): SharedNames {
  const names: SharedNames = {}
  const t = (title ?? '').trim()
  // A title such as "Amazon.de" is the shop.
  if (!message(t) && !/^\S+\.[a-z]{2,}$/i.test(t)) names.title = sharedName(t)
  const all = (text ?? '').slice(0, 2000).trim()
  const before = all.slice(0, Math.max(0, all.search(/https?:\/\/\S+$/i))).trim()
  const line = before.includes('\n') ? '' : before.replace(/^["“”„]+|["“”„]+$/g, '')
  if (line && !message(line) && nameLike(line)) names.text = sharedName(line)
  return names
}

/** The page the bookmark sent (`#page=…`), or null when there is none or it cannot be read. */
export function readSharedPage(hash: string): SharedPage | null {
  if (!hash.startsWith('#page=') || hash.length > MAX_HASH) return null
  try {
    const sent = JSON.parse(decodeURIComponent(hash.slice('#page='.length))) as { v?: unknown; url?: unknown; title?: unknown; html?: unknown }
    if (typeof sent.url !== 'string' || typeof sent.html !== 'string' || sent.html.length > MAX_HTML || sent.url.length > MAX_ADDRESS) return null
    const url = new URL(sent.url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    url.username = ''
    url.password = ''
    const outdated = sent.v !== 2
    const page = { url: url.href, title: typeof sent.title === 'string' ? sent.title.slice(0, 300) : undefined, mixed: outdated }
    const facts = cleanFacts({ ...extractProductFacts(sent.html, page), images: extractImageCandidates(sent.html, url.href, page) })
    // The page's title only names a page that showed something of a product: not "Just a moment…".
    const product = Object.keys(facts).some((k) => k !== 'description')
    // Nor when the page names another product than the one read.
    const name = facts.name ?? (product && page.title && pageProduct(sent.html, page).whole ? sharedName(page.title) : undefined)
    return { url: url.href, facts: { ...facts, ...(name ? { name } : {}) }, outdated }
  } catch {
    return null
  }
}

/** The bookmark's address: the reader, told where this Propario takes pages. */
export function bookmarklet(reader: string, target: string): string {
  const code = reader.replace(/^\/\*\*[\s\S]*?\*\/\s*/, '').replace("'__SHARE__'", () => JSON.stringify(target))
  return `javascript:${encodeURIComponent(code)}`
}
