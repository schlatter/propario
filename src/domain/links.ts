/**
 * When two product links mean the same page: same host (with or without www), same path (with
 * or without a trailing slash), same query apart from tracking parameters, any #fragment.
 */
const TRACKING =
  /^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|mc_cid|mc_eid|srsltid|_ga|ref|refid|affiliate|partner|campaign|cmpid|wt_mc|sc_src|emid|provid|mcid)$/i

/** Amazon's own shops, by name: `amazon.xyz` or `amazon.com.de` belong to someone else. */
const AMAZON = /^([a-z]+\.)?amazon\.(de|com|fr|it|es|nl|pl|se|ie|at|ca|in|eg|sa|ae|sg|cn|co\.uk|co\.jp|co\.za|com\.be|com\.au|com\.br|com\.mx|com\.tr)$/i

/** Amazon's product number (ASIN) in an address, with the part of the path up to it. */
function amazonProduct(u: URL): { path: string; asin: string } | null {
  if (!AMAZON.test(u.hostname)) return null
  const m = u.pathname.match(/^(?:.*?)\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?=\/|$)/i)
  return m ? { path: m[0], asin: m[1].toUpperCase() } : null
}
/** What an Amazon address may keep: the chosen variant and seller. Everything else is about the click. */
const AMAZON_KEEP = /^(th|psc|smid|m)$/

export function linkKey(url: string): string {
  try {
    const u = new URL(url.trim())
    // One product, many addresses: with its title, a search's or an ad's parameters, or none.
    const amazon = amazonProduct(u)
    if (amazon) return `${u.hostname.toLowerCase().replace(/^(www|m|smile)\./, '')}/dp/${amazon.asin}`
    const params = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b))
    const query = params.length ? `?${new URLSearchParams(params).toString()}` : ''
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '') || '/'}${query}`
  } catch {
    return url.trim()
  }
}

/** The link without tracking parameters (utm_…, gclid …), as Propario keeps it; anything else unchanged. */
export function withoutTracking(url: string): string {
  try {
    const u = new URL(url.trim())
    const amazon = amazonProduct(u)
    if (amazon) {
      u.pathname = amazon.path
      u.hash = ''
    }
    for (const k of [...u.searchParams.keys()]) if (amazon ? !AMAZON_KEEP.test(k) : TRACKING.test(k)) u.searchParams.delete(k)
    return u.href
  } catch {
    return url.trim()
  }
}

/**
 * The product's own address behind one of Amazon's short links (what its app shares), given where
 * it led; null for any other link, or when it led to something else such as a bot check.
 */
export function behindShortLink(link: string, page: string): string | null {
  try {
    if (!/^(www\.)?(amzn\.(eu|to|asia)|a\.co)$/i.test(new URL(link).hostname)) return null
    return amazonProduct(new URL(page)) ? withoutTracking(page) : null
  } catch {
    return null
  }
}

/** A link as it was meant: text copied as Markdown writes `\\&` and `\\_` for `&` and `_`. */
export const unescapeLinks = (text: string) => text.replace(/\\([&_=?#~*-])/g, '$1')

export const sameLink = (a: string, b: string) => !!a && !!b && linkKey(a) === linkKey(b)

/** Whether a product is this link's: its own address, or one of its further links (a short link that was followed). */
export const hasLink = (p: { url: string; links?: string[] }, url: string) => sameLink(p.url, url) || (p.links ?? []).some((l) => sameLink(l, url))

/**
 * The product link in what another app shares: `url` when it is one, else the first http(s)
 * link in the text or title ("Look at this: https://…" – where many Android apps put it).
 */
export function sharedLink(shared: { url?: string | null; text?: string | null; title?: string | null }): string | null {
  for (const candidate of [shared.url, shared.text, shared.title]) {
    const m = (candidate ?? '').match(/https?:\/\/[^\s<>"']+/i)
    if (m) return m[0].replace(/[.,;:!?)\]]+$/, '')
  }
  return null
}

/**
 * Every http(s) link in a free text, once each (the same page twice counts once), in the order
 * written. Markdown's escapes (`\&`, `\_`) are read as the character; brackets and quotes end a
 * link, so `[url](url)` gives the link itself; a full stop or comma after it is not part of it.
 */
export function linksIn(text: string): string[] {
  const seen = new Set<string>()
  const links: string[] = []
  const plain = unescapeLinks(text)
  for (const raw of plain.match(/https?:\/\/[^\s<>"'()[\]\\]+/gi) ?? []) {
    const url = raw.replace(/[.,;:!?]+$/, '')
    const key = linkKey(url)
    if (seen.has(key)) continue
    seen.add(key)
    links.push(url)
  }
  return links
}
