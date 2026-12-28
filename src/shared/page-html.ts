/** How a shop page's HTML is matched as text; used by page-facts.ts and page-products.ts. */

/** The named characters shops write, each before what it stands for: signs, and letters of German and its neighbours. */
const NAMED =
  'amp & quot " apos \' lt < gt > euro € times × deg ° ndash – mdash — reg ® trade ™ sup2 ² sup3 ³ frac12 ½ bull • middot · hellip … bdquo „ ldquo “ rdquo ” lsquo ‘ rsquo ’ ' +
  'auml ä ouml ö uuml ü Auml Ä Ouml Ö Uuml Ü szlig ß eacute é egrave è agrave à ccedil ç oslash ø aring å'
const ENTITIES = new Map([['nbsp', ' '], ['shy', ''], ...[...NAMED.matchAll(/(\S+) (\S+)/g)].map((m) => [m[1], m[2]] as const)] as [string, string][])
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d{0,2});/gi, (all: string, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all
    }
    return ENTITIES.get(e) ?? (/^(amp|quot|lt|gt|nbsp)$/i.test(e) ? ENTITIES.get(e.toLowerCase())! : all)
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
export function* between(html: string, open: RegExp, close: RegExp, max = Infinity) {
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

export const LD_JSON = /<script\b[^>]{0,500}?type\s*=\s*["']?application\/ld\+json["']?[^>]{0,500}>/
export const SCRIPT_END = /<\/script>/
export function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of tag.matchAll(/(?<![-\w:.])([a-zA-Z_:][-\w:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return out
}

export const stripTags = (s: string) => s.replace(/<[^<>]*>/g, ' ')
