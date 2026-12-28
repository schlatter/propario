/**
 * Product image fetcher: given a product page (or a direct image URL), find the page's main
 * image (Open Graph, Twitter card, JSON-LD Product, image_src) and return its bytes – plus the
 * facts the same page states about the product (GTIN, MPN, euro price), so nothing is read twice.
 *
 * Runs server-side because browsers cannot read other sites' pages (CORS). Called by the API
 * (signed-in users only, rate limited); the browser shrinks the result and stores it on this
 * server, so pictures are fetched once and then served from here.
 *
 * Safety: only http(s) on ports 80/443, every DNS answer (including redirect hops) must be a
 * public address and not this server's own, size and time limits, no cookies, SVG refused. Sites
 * that refuse automated requests are reported as "blocked" – there is deliberately no attempt to
 * get around that.
 */
import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import zlib from 'node:zlib'
import { extractImageCandidates, extractProductFacts } from '../src/shared/page-facts.ts'
import type { ProductFacts } from '../src/shared/product-facts.ts'
import { figuresIn, isPartsList } from '../src/shared/set-figures.ts'

export { apolloFeatures, extractImageCandidates, extractProductFacts, proseDimensions, stripSiteName, tableSpecs } from '../src/shared/page-facts.ts'

const MAX_HTML = 4 * 1024 * 1024
const MAX_IMAGE = 10 * 1024 * 1024
const TIMEOUT_MS = 15000
const MAX_REDIRECTS = 5

export class ImageFetchError extends Error {
  code: string
  status: number
  /** What the page said about the product, when it was read but no picture came of it. */
  facts?: ProductFacts
  /** The address that answered, after redirects: a short link names no product, the page behind it does. */
  page?: string
  constructor(code: string, status = 502) {
    super(code)
    this.code = code
    this.status = status
  }
}

const MEASURED = /breite|höhe|tiefe|gewicht|maße|abmessung|width|height|depth|weight|size|dimension/i

/**
 * Facts for the `X-Product-Facts` header: base64url JSON, at most about 6 KB. Text lines and then
 * table specs go first when it is too long, then the description – structured data is the most reliable.
 */
export function encodeFacts(facts: ProductFacts): string {
  const enc = (f: ProductFacts) => Buffer.from(JSON.stringify(f)).toString('base64url')
  let f: ProductFacts = facts
  let out = enc(f)
  if (out.length > 6000) f = { ...f, lines: undefined }
  // Of the table lines, size and weight stay longest.
  if ((out = enc(f)).length > 6000) f = { ...f, specs: f.specs?.filter((s) => !s.table || MEASURED.test(s.name)) }
  if ((out = enc(f)).length > 6000) f = { ...f, specs: f.specs?.filter((s) => !s.table) }
  if ((out = enc(f)).length > 6000) f = { ...f, description: undefined }
  if ((out = enc(f)).length > 6000) f = { ...f, images: f.images?.slice(0, 3) }
  while ((out = enc(f)).length > 6000 && f.specs?.length) f = { ...f, specs: f.specs.slice(0, -5) }
  return out
}

const blocked = new net.BlockList()
for (const [net4, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as [string, number][])
  blocked.addSubnet(net4, bits, 'ipv4')
for (const [net6, bits] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['2001:db8::', 32],
  ['64:ff9b::', 96],
] as [string, number][])
  blocked.addSubnet(net6, bits, 'ipv6')

/** True for loopback, private, link-local and other non-public addresses. */
export function isForbiddenAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return blocked.check(ip, 'ipv4')
  if (net.isIPv6(ip)) {
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
    if (mapped) return blocked.check(mapped[1], 'ipv4')
    return blocked.check(ip, 'ipv6')
  }
  return true
}

/**
 * The public addresses of this server, from the name in ORIGIN. Other services behind the same
 * address may trust requests that come from the server itself, so a link must not lead there.
 * A name that does not exist has no address to protect; any other DNS failure refuses the fetch.
 */
async function ownAddresses(origin: string): Promise<net.BlockList> {
  const own = new net.BlockList()
  const host = new URL(origin).hostname.replace(/^\[|\]$/g, '')
  const answers = await dns.promises.lookup(host, { all: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOTFOUND') return []
    throw new ImageFetchError('failed', 502)
  })
  for (const a of answers) own.addAddress(a.address, a.family === 6 ? 'ipv6' : 'ipv4')
  return own
}

const isOwnAddress = (ip: string, own?: net.BlockList) => !!own?.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4')

/**
 * dns.lookup replacement that refuses non-public answers and this server's own (checked at connect
 * time, so redirects and DNS rebinding are covered).
 */
type LookupCallback = (err: Error | null, address?: any, family?: number) => void
const safeLookup =
  (own?: net.BlockList) =>
  (hostname: string, options: dns.LookupOptions, callback: LookupCallback): void => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err)
      const list = addresses as dns.LookupAddress[]
      if (!list.length || list.some((a) => isForbiddenAddress(a.address) || isOwnAddress(a.address, own))) {
        return callback(new ImageFetchError('forbidden-address', 422))
      }
      if (options && options.all) return callback(null, list)
      callback(null, list[0].address, list[0].family)
    })
  }

export function checkUrl(raw: string, allowPrivate = false, own?: net.BlockList): URL {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw new ImageFetchError('invalid-url', 400)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ImageFetchError('invalid-url', 400)
  if (u.username || u.password) throw new ImageFetchError('invalid-url', 400)
  if (!allowPrivate && u.port && u.port !== '80' && u.port !== '443') throw new ImageFetchError('invalid-url', 400)
  // IP literals never reach the DNS lookup, so check them here.
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (!allowPrivate && net.isIP(host) && (isForbiddenAddress(host) || isOwnAddress(host, own))) throw new ImageFetchError('forbidden-address', 422)
  return u
}

function decompress(res: http.IncomingMessage): NodeJS.ReadableStream {
  const enc = String(res.headers['content-encoding'] || '').toLowerCase()
  if (enc === 'gzip' || enc === 'x-gzip') return res.pipe(zlib.createGunzip())
  if (enc === 'deflate') return res.pipe(zlib.createInflate())
  if (enc === 'br') return res.pipe(zlib.createBrotliDecompress())
  return res
}

interface GetOptions {
  accept: string
  maxBytes: number
  userAgent: string
  allowPrivate: boolean
  /** Required, so that no redirect, retry or picture can forget to pass it on. */
  own: net.BlockList | undefined
  deadline: number
  hops?: number
}
interface Got {
  status: number
  type: string
  body: Buffer
  url: string
}

/** GET with manual redirects; every hop goes through safeLookup. */
function get(url: string, { accept, maxBytes, userAgent, allowPrivate, own, deadline, hops = 0 }: GetOptions): Promise<Got> {
  let timer: NodeJS.Timeout
  return new Promise<Got>((resolve, reject) => {
    const u = checkUrl(url, allowPrivate, own)
    const lib = u.protocol === 'https:' ? https : http
    const left = deadline - Date.now()
    if (left <= 0) return reject(new ImageFetchError('timeout', 504))
    // One limit for the whole answer: a page that keeps sending a little is stopped too.
    let body: NodeJS.ReadableStream | undefined
    timer = setTimeout(() => {
      reject(new ImageFetchError('timeout', 504))
      req.destroy()
      ;(body as unknown as { destroy(): void } | undefined)?.destroy()
    }, left)
    const req = lib.get(
      u,
      {
        headers: {
          'user-agent': userAgent,
          accept,
          'accept-language': 'de-DE,de;q=0.9,en;q=0.8',
          'accept-encoding': 'gzip, deflate, br',
        },
        lookup: allowPrivate ? undefined : safeLookup(own),
      },
      (res) => {
        const status = res.statusCode || 0
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy() // its body is of no use and may never end
          if (hops >= MAX_REDIRECTS) return reject(new ImageFetchError('failed', 502))
          let next
          try {
            next = new URL(res.headers.location, u).toString()
          } catch {
            return reject(new ImageFetchError('failed', 502))
          }
          return get(next, { accept, maxBytes, userAgent, allowPrivate, own, deadline, hops: hops + 1 }).then(resolve, reject)
        }
        const length = Number(res.headers['content-length'] || 0)
        if (length > maxBytes) {
          res.destroy()
          return reject(new ImageFetchError('too-large', 422))
        }
        const chunks: Buffer[] = []
        let size = 0
        const stream = decompress(res)
        body = stream
        // Broken off: a decompressor would wait for the rest for ever.
        res.on('error', () => reject(new ImageFetchError('failed', 502)))
        stream.on('data', (c: Buffer) => {
          size += c.length
          if (size > maxBytes) {
            res.destroy()
            ;(stream as unknown as { destroy(): void }).destroy()
            reject(new ImageFetchError('too-large', 422))
          } else chunks.push(c)
        })
        stream.on('end', () =>
          resolve({ status, type: String(res.headers['content-type'] || '').toLowerCase(), body: Buffer.concat(chunks), url: u.toString() }),
        )
        stream.on('error', () => {
          reject(new ImageFetchError('failed', 502))
          res.destroy()
        })
      },
    )
    req.on('error', (e: NodeJS.ErrnoException) =>
      reject(e instanceof ImageFetchError ? e : new ImageFetchError(e && e.code === 'ENOTFOUND' ? 'not-found' : 'failed', 502)),
    )
  }).finally(() => clearTimeout(timer))
}

function statusError(status: number): ImageFetchError {
  if (status === 404 || status === 410) return new ImageFetchError('not-found', 422)
  if (status === 401 || status === 403 || status === 429 || status === 400 || status === 503) return new ImageFetchError('blocked', 422)
  return new ImageFetchError('failed', 502)
}

/**
 * A bot check instead of the page: Amazon answers addresses of data centres with a captcha page
 * (status 200, a few kB), others with a challenge. Asked only when nothing of a product was found,
 * so a real product page with a captcha in its newsletter form is never taken for one.
 */
export function isChallengePage(html: string): boolean {
  return /validatecaptcha|captcha|challenge-platform|cf-chl-|cf_chl_/i.test(html)
}

/**
 * The picture types passed on, each written by us. The shop's header is never copied: browsers
 * read `image/png, text/html` as HTML, which would run on Propario's own origin. SVG can hold script.
 */
const PICTURE_TYPES: Record<string, string> = {
  'image/png': 'image/png',
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/webp': 'image/webp',
  'image/gif': 'image/gif',
  'image/avif': 'image/avif',
}
const pictureType = (header: string): string | undefined => PICTURE_TYPES[header.split(';')[0].trim().toLowerCase()]

export interface FetchOptions {
  userAgent?: string
  allowPrivate?: boolean
  /** This instance's public address (ORIGIN): links to the same server are refused. */
  origin?: string
  timeoutMs?: number
}

/**
 * Page text in its declared encoding (header, then `<meta charset>`), UTF-8 otherwise. Shops
 * still serve ISO-8859-1; read as UTF-8 their umlauts become "�".
 */
export function decodeHtml(body: Buffer, contentType: string): string {
  const head = body.subarray(0, 4096).toString('latin1')
  const declared = contentType.match(/charset=["']?([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(declared.toLowerCase()).decode(body)
  } catch {
    return new TextDecoder('utf-8').decode(body)
  }
}

/**
 * Only the HTML of a product page, through the same guarded client (for checks such as
 * scripts/check-shop-pages.ts). Same limits, same refusal of bot walls.
 */
export async function fetchProductPage(url: string, opts: FetchOptions = {}): Promise<string> {
  const allowPrivate = !!opts.allowPrivate
  const deadline = Date.now() + (opts.timeoutMs || TIMEOUT_MS)
  checkUrl(url, allowPrivate)
  const own = opts.origin ? await ownAddresses(opts.origin) : undefined
  const page = await get(url, {
    accept: 'text/html,application/xhtml+xml',
    maxBytes: MAX_HTML,
    userAgent: opts.userAgent || 'Mozilla/5.0 (compatible; Propario; product image preview)',
    allowPrivate,
    own,
    deadline,
  })
  if (page.status >= 400) throw statusError(page.status)
  if (!page.type.includes('html')) throw new ImageFetchError('no-image', 422)
  const html = decodeHtml(page.body, page.type)
  if (isChallengePage(html) && !extractImageCandidates(html, page.url).length && !Object.keys(extractProductFacts(html, { url: page.url })).length)
    throw new ImageFetchError('blocked', 422)
  return html
}

/** The main image of a product page (or a direct image URL). */
export async function fetchProductImage(
  url: string,
  opts: FetchOptions = {},
): Promise<{ body: Buffer; contentType: string; source: string; page: string; facts: ProductFacts }> {
  const userAgent = opts.userAgent || 'Mozilla/5.0 (compatible; Propario; product image preview)'
  const allowPrivate = !!opts.allowPrivate
  const deadline = Date.now() + (opts.timeoutMs || TIMEOUT_MS)
  checkUrl(url, allowPrivate)
  const own = opts.origin ? await ownAddresses(opts.origin) : undefined
  const page = await get(url, {
    accept: 'text/html,application/xhtml+xml,image/avif,image/webp,image/*;q=0.9,*/*;q=0.5',
    maxBytes: MAX_HTML,
    userAgent,
    allowPrivate,
    own,
    deadline,
  }).catch((e) => {
    // A direct image larger than the HTML limit: retry with the image limit.
    if (e instanceof ImageFetchError && e.code === 'too-large') {
      return get(url, { accept: 'image/*', maxBytes: MAX_IMAGE, userAgent, allowPrivate, own, deadline })
    }
    throw e
  })
  const refused = (e: ImageFetchError) => Object.assign(e, { page: page.url })
  if (page.status >= 400) throw refused(statusError(page.status))
  const pageType = pictureType(page.type)
  if (pageType) return { body: page.body, contentType: pageType, source: page.url, page: page.url, facts: {} }
  if (!page.type.includes('html')) throw new ImageFetchError('no-image', 422)

  const html = decodeHtml(page.body, page.type)
  // A LEGO set's parts list is read for its figures only; it has no picture of the set.
  if (isPartsList(page.url)) throw Object.assign(refused(new ImageFetchError('no-image', 422)), { facts: { specs: figuresIn(html) } })
  const gallery = extractImageCandidates(html, page.url)
  const facts = { ...extractProductFacts(html, { url: page.url }), ...(gallery.length > 1 ? { images: gallery.slice(0, 10) } : {}) }
  const candidates = gallery.slice(0, 3)
  // Nothing of a product, and a bot check: the shop refuses us, it is not a page without a picture.
  if (!candidates.length && !Object.keys(facts).length && isChallengePage(html)) throw refused(new ImageFetchError('blocked', 422))
  const noImage = () => Object.assign(refused(new ImageFetchError('no-image', 422)), { facts })
  if (!candidates.length) throw noImage()
  let lastError: ImageFetchError = noImage()
  for (const c of candidates) {
    try {
      const img = await get(c, {
        accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
        maxBytes: MAX_IMAGE,
        userAgent,
        allowPrivate,
        own,
        deadline,
      })
      if (img.status >= 400) {
        lastError = statusError(img.status)
        continue
      }
      const imgType = pictureType(img.type)
      if (imgType) return { body: img.body, contentType: imgType, source: img.url, page: page.url, facts }
    } catch (e) {
      lastError = e instanceof ImageFetchError ? e : new ImageFetchError('failed', 502)
      if (lastError.code === 'timeout') break
    }
  }
  lastError.facts = facts
  throw refused(lastError)
}
