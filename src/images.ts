/**
 * Product images: fetched once from the shop page (through /api/product-image), shrunk in the
 * browser (which also drops any metadata) and stored on this server in the comparison
 * (/api/images). Pages only ever show images from this server, so no shop learns who looks.
 */
import { factsFromUrl } from './domain/url-facts'
import { DEMO_PICTURE, isDemo } from './demo'
import { DEMO_ONLY } from './site'
import { accountHeader, api, ApiError } from './api'
import { takeFacts, updateProduct } from './db/repo'
import type { Corner, Crop, Drawing, PictureView, Product, ShapePart } from './db/types'
import { bricksetPartsUrl, readableFacts } from './domain/lego'
import { behindShortLink, hasLink } from './domain/links'
import { hostOf, safeHref } from './domain/values'
import type { SharedNames } from './domain/shared-page'
import { cleanFacts, type ProductFacts, type Spec } from './shared/product-facts.ts'
import {
  furtherCandidates,
  looksLikeDrawing,
  markView,
  pixelStats,
  remapViews,
  type Pictures,
  viewsWithout,
  withAdded,
  withMain,
  without,
} from './domain/pictures'
import { db } from './db/db'
import { IMAGE_PATH, MAX_PICTURES } from './shared/records.ts'

/** Longest side of a stored image. Big enough for the hover preview, small enough for backups (~20–60 KB). */
export const IMAGE_MAX_SIDE = 640
/** Further pictures are often dimension drawings: a little larger, so the figures stay legible. */
export const FURTHER_MAX_SIDE = 960

export type ImageErrorCode =
  | 'unavailable'
  | 'blocked'
  | 'not-found'
  | 'no-image'
  | 'too-large'
  | 'timeout'
  | 'invalid-url'
  | 'forbidden-address'
  | 'unreadable'
  | 'failed'
  | 'demo'
  | 'full'

export class ImageError extends Error {
  code: ImageErrorCode
  /** Facts of a page that was read although no picture came of it. */
  facts?: ProductFacts
  /** The address that answered, after redirects. */
  page?: string
  /** What was taken from those facts (set by loadProductImage). */
  filled?: string[]
  constructor(code: ImageErrorCode, facts?: ProductFacts) {
    super(code)
    this.code = code
    this.facts = facts
  }
}

const KNOWN: ImageErrorCode[] = ['blocked', 'not-found', 'no-image', 'too-large', 'timeout', 'invalid-url', 'forbidden-address']

/** The image to show for a product: only copies stored on this server. */
/** A stored picture: one of this server's, or one of the drawings that come with the demo. */
export const isPicture = (src: string | undefined): src is string => !!src && (IMAGE_PATH.test(src) || (isDemo() && DEMO_PICTURE.test(src)))

export function productImage(p: Pick<Product, 'image'> | null | undefined): string | null {
  return isPicture(p?.image) ? p.image : null
}

/** Ask the server for the main image of a product page (or an image URL). */
export async function fetchRemoteImage(url: string, signal?: AbortSignal): Promise<{ blob: Blob; source: string; page?: string; facts: ProductFacts }> {
  // The demo and the website read no shop pages: they talk to no server (src/demo.ts).
  if (DEMO_ONLY || isDemo()) throw new ImageError('demo')
  let res: Response
  try {
    res = await fetch(`/api/product-image?url=${encodeURIComponent(url)}`, { signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ImageError('unavailable')
  }
  const type = res.headers.get('content-type') ?? ''
  if (res.ok && type.startsWith('image/')) {
    const page = res.headers.get('x-page-address')
    const source = res.headers.get('x-image-source')
    const facts = readableFacts(url, readFacts(res.headers.get('x-product-facts')))
    // A Brickset address that led to another page: neither its facts nor its picture are the set's.
    if (!facts) throw new ImageError('not-found')
    return {
      blob: await res.blob(),
      source: source ? decodeURI(source) : url,
      page: page ? decodeURI(page) : undefined,
      facts,
    }
  }
  if (type.includes('json')) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; facts?: unknown; page?: unknown }
    const code = KNOWN.find((c) => c === body.error)
    if (code)
      throw Object.assign(new ImageError(code, (body.facts && readableFacts(url, cleanFacts(body.facts))) || undefined), {
        page: typeof body.page === 'string' ? body.page : undefined,
      })
    if (body.error === 'disabled') throw new ImageError('unavailable')
    throw new ImageError('failed')
  }
  // No API behind this address (static hosting, `vite preview` without the plugin …).
  throw new ImageError('unavailable')
}

/** The product facts the server found on the page (base64url JSON); checked again here, dropped when unreadable. */
function readFacts(header: string | null): ProductFacts {
  try {
    if (!header) return {}
    const bin = atob(header.replace(/-/g, '+').replace(/_/g, '/'))
    return cleanFacts(JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))))
  } catch {
    return {}
  }
}

let webpOk: boolean | null = null
function canEncodeWebp(): boolean {
  if (webpOk === null) {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    webpOk = c.toDataURL('image/webp').startsWith('data:image/webp')
  }
  return webpOk
}

async function decode(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if ('createImageBitmap' in window) {
    try {
      const bmp = await createImageBitmap(blob)
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
    } catch {
      /* fall back to <img> (e.g. formats createImageBitmap does not handle) */
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} }
  } catch {
    throw new ImageError('unreadable')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Shrink any decodable image to IMAGE_MAX_SIDE and return it as compact WebP (or JPEG). */
export async function shrinkImage(blob: Blob, maxSide = IMAGE_MAX_SIDE): Promise<Blob> {
  if (!blob.type.startsWith('image/') || blob.type.includes('svg')) throw new ImageError('unreadable')
  const img = await decode(blob)
  try {
    if (!img.width || !img.height) throw new ImageError('unreadable')
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
    const w = Math.max(1, Math.round(img.width * scale))
    const h = Math.max(1, Math.round(img.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new ImageError('unreadable')
    const webp = canEncodeWebp()
    if (!webp) {
      // JPEG has no transparency; product shots expect white.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img.source, 0, 0, w, h)
    const type = webp ? 'image/webp' : 'image/jpeg'
    const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.84))
    if (!out) throw new ImageError('unreadable')
    return out
  } finally {
    img.close()
  }
}

/** Stores an image in a comparison on the server; returns its path. */
export async function uploadImage(projectId: string, blob: Blob): Promise<string> {
  const { path } = await api<{ path?: unknown }>(`/api/images?project=${encodeURIComponent(projectId)}`, { raw: blob })
  if (typeof path !== 'string' || !IMAGE_PATH.test(path)) throw new ImageError('failed') // an answer cut short: not stored
  return path
}

/**
 * Keeps the product's own address instead of the short link its app shared, so the same product is
 * recognised when it comes again; the short one stays among its further links. Only while the link is still the one that was read.
 */
async function followShortLink(p: Product, read: string, page: string | undefined): Promise<string | null> {
  const url = page && read === safeHref(p.url) ? behindShortLink(read, page) : null
  if (!url) return null
  const now = await db.products.get(p.id)
  if (now?.url === p.url)
    await updateProduct(now, {
      url,
      ...(hasLink({ url, links: now.links }, read) ? {} : { links: [...(now.links ?? []), read] }),
      ...(now.retailer === hostOf(p.url) ? { retailer: hostOf(url) } : {}),
    })
  return url
}

/** How many reads run per product, and which address of it refused since the app was opened. */
const reads = new Map<string, number>()
const refusals = new Map<string, string>()
const watchers = new Set<() => void>()
const changed = () => watchers.forEach((tell) => tell())
export function watchPages(tell: () => void): () => void {
  watchers.add(tell)
  return () => void watchers.delete(tell)
}
/** What is known of a product's shop page: being read, refused at its present address, or nothing. */
export const pageState = (p: Pick<Product, 'id' | 'url'>): 'reading' | 'refused' | null =>
  reads.has(p.id) ? 'reading' : p.url && refusals.get(p.id) === p.url ? 'refused' : null

/** Runs a job that reads for a product; several may run at once. */
export async function whileReading<T>(id: string, job: () => Promise<T>): Promise<T> {
  reads.set(id, (reads.get(id) ?? 0) + 1)
  changed()
  try {
    return await job()
  } finally {
    const left = reads.get(id)! - 1
    if (left) reads.set(id, left)
    else reads.delete(id)
    changed()
  }
}

/**
 * Download, shrink and store the image for one product. `from` defaults to the image URL, then
 * the product link. What the page says about the product fills its empty fields (see
 * src/domain/page-import.ts) – also when the page has no usable picture. Returns the facts and
 * what was taken from them; on failure the ImageError carries the same. `shared` is what the product
 * was shared as: used when the page names none.
 */
export async function loadProductImage(
  p: Product,
  from?: string,
  signal?: AbortSignal,
  shared: SharedNames = {},
): Promise<{ facts: ProductFacts; filled: string[] }> {
  return whileReading(p.id, async () => {
    try {
      const got = await readForProduct(p, from, signal, shared)
      refusals.delete(p.id)
      return got
    } catch (e) {
      // Only the product's own page; a picture's address may refuse for itself.
      if (e instanceof ImageError && e.code === 'blocked' && (from ?? (safeHref(p.imageUrl) || safeHref(p.url))) === safeHref(p.url))
        refusals.set(p.id, (await db.products.get(p.id))?.url ?? p.url)
      throw e
    }
  })
}

async function readForProduct(
  p: Product,
  from: string | undefined,
  signal: AbortSignal | undefined,
  shared: SharedNames,
): Promise<{ facts: ProductFacts; filled: string[] }> {
  const target = from ?? (safeHref(p.imageUrl) || safeHref(p.url))
  if (!target) throw new ImageError('invalid-url')
  let got: Awaited<ReturnType<typeof fetchRemoteImage>>
  try {
    got = await fetchRemoteImage(target, signal)
  } catch (e) {
    if (e instanceof ImageError) {
      const address = (await followShortLink(p, target, e.page)) ?? target
      // A page that refuses to be read still has an address that names the product.
      const read = (Object.keys(e.facts ?? {}).length ? e.facts : undefined) ?? (target === safeHref(p.url) ? factsFromUrl(address) : undefined)
      // The shared title names the product better than its address does.
      const name = e.facts?.name ?? shared.title ?? read?.name ?? shared.text
      const facts = name ? { ...read, name } : read
      if (facts && (facts.name || facts.specs?.length)) e.filled = await takeFacts(p, facts)
    }
    throw e
  }
  await followShortLink(p, target, got.page)
  await roomFor(p, 'main')
  const image = await uploadImage(p.projectId, await shrinkImage(got.blob))
  await changePictures(p, (c) => {
    const next = withMain(c, image, MAX_PICTURES)
    if (!next) throw new ImageError('full')
    return { ...next, imageUrl: c.imageUrl || got.source }
  })
  const name = got.facts.name ?? shared.title ?? shared.text
  const filled = await takeFacts(p, name ? { ...got.facts, name } : got.facts)
  void addFurtherFromPage(p, got.facts.images ?? [], got.source)
  return { facts: got.facts, filled }
}

/**
 * Takes what the person's browser read from a shop page (src/domain/shared-page.ts): empty fields
 * filled, and – for a product without a picture – the server copies it from its address, so a
 * shop that refuses its pages to the server still gives product and picture. Returns what was taken.
 */
export const takeSharedPage = (p: Product, facts: ProductFacts): Promise<string[]> => whileReading(p.id, () => takePage(p, facts))

async function takePage(p: Product, facts: ProductFacts): Promise<string[]> {
  const filled = await takeFacts(p, facts)
  if (picturesOf(p).image) return filled
  for (const url of (facts.images ?? []).slice(0, 3)) {
    try {
      const got = await fetchRemoteImage(url)
      const image = await uploadImage(p.projectId, await shrinkImage(got.blob))
      await changePictures(p, (c) => (picturesOf(c).image ? null : { image, imageUrl: c.imageUrl || got.source }))
      void addFurtherFromPage(p, facts.images ?? [], url)
      return [...filled, 'image']
    } catch {
      /* try the next one; without any, a picture can still be pasted */
    }
  }
  return filled
}

/**
 * Keeps a second picture from the page's gallery – a dimension drawing when there is one – for a
 * product that has none yet. Best effort: a refused or broken picture is simply left out.
 */
async function addFurtherFromPage(p: Product, gallery: string[], mainSource: string): Promise<void> {
  if (p.images?.length) return
  const { named, others } = furtherCandidates(gallery, mainSource)
  const fetched = new Map<string, Blob | null>()
  const get = async (url: string) => {
    if (!fetched.has(url))
      fetched.set(
        url,
        await fetchRemoteImage(url).then(
          (r) => r.blob,
          () => null,
        ),
      )
    return fetched.get(url) ?? null
  }
  try {
    // 1. A picture whose address names it a dimension drawing.
    const byName = named && (await get(named))
    if (byName) return await addImageFromBlob(p, byName)
    // 2. Shops tend to put the drawing last: look at up to three pictures from the end.
    for (const url of others.slice(-3).reverse()) {
      const blob = await get(url)
      if (blob && (await isDrawing(blob))) return await addImageFromBlob(p, blob)
    }
    // 3. Otherwise the next picture of the gallery.
    const next = others[0] && (await get(others[0]))
    if (next) await addImageFromBlob(p, next)
  } catch {
    /* no second picture then */
  }
}

/** Whether a picture looks like a dimension drawing (src/domain/pictures.ts), judged on a small copy. */
async function isDrawing(blob: Blob): Promise<boolean> {
  try {
    const img = await decode(blob)
    try {
      const scale = Math.min(1, 200 / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.width * scale))
      canvas.height = Math.max(1, Math.round(img.height * scale))
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return false
      ctx.drawImage(img.source, 0, 0, canvas.width, canvas.height)
      return looksLikeDrawing(pixelStats(ctx.getImageData(0, 0, canvas.width, canvas.height).data))
    } finally {
      img.close()
    }
  } catch {
    return false
  }
}

/**
 * Picture changes of all products run one after another, each from the record as it is then –
 * not from what a screen showed when it started. So a paste while the shop picture is still
 * loading, two quick pastes or a drop during an update all end up as pictures, none replaced.
 */
let pictureQueue: Promise<unknown> = Promise.resolve()
function changePictures(p: Product, change: (current: Product) => Partial<Product> | null): Promise<void> {
  const run = pictureQueue.then(async () => {
    const current = (await db.products.get(p.id)) ?? p
    const patch = change(current)
    if (patch && Object.keys(patch).length) await updateProduct(current, patch)
  })
  pictureQueue = run.catch(() => {})
  return run
}

const picturesOf = (p: Product): Pictures => ({ image: isPicture(p.image) ? p.image : '', images: (p.images ?? []).filter(isPicture) })

/** Says early – before anything is uploaded – when a product has no room for another picture. */
async function roomFor(p: Product, as: 'main' | 'further'): Promise<boolean> {
  const now = picturesOf((await db.products.get(p.id)) ?? p)
  const free = now.image ? MAX_PICTURES - (now.images?.length ?? 0) : 1
  if (free <= 0) throw new ImageError('full')
  return as === 'main' ? true : !!now.image
}

/**
 * Adds a picture someone chose, pasted or dropped. The first picture of a product becomes its
 * main one; after that every picture is added – a new picture never replaces another.
 */
export async function addPicture(p: Product, blob: Blob): Promise<void> {
  const further = await roomFor(p, 'further')
  const path = await uploadImage(p.projectId, await shrinkImage(blob, further ? FURTHER_MAX_SIDE : IMAGE_MAX_SIDE))
  await changePictures(p, (c) => {
    const next = withAdded(picturesOf(c), path, MAX_PICTURES)
    if (!next) throw new ImageError('full')
    return next
  })
}

/** Makes one of a product's pictures the main one; the former main one stays as a further picture. */
export const makeMainPicture = (p: Product, path: string) => changePictures(p, (c) => withMain(picturesOf(c), path, MAX_PICTURES))

/** Removes one picture; when it was the main one, the next takes its place. A view marked on it goes with it. */
export const removePicture = (p: Product, path: string) =>
  changePictures(p, (c) => {
    const views = viewsWithout(c.views, path)
    // null removes a mark: views are merged per side (src/shared/records.ts).
    return {
      ...without(picturesOf(c), path),
      ...(Object.keys(views).length ? ({ views } as Partial<Product>) : {}),
      ...(c.drawing?.src === path ? { drawing: null } : {}),
    }
  })

/** Whether the product still has a picture: it may have been removed while something was read from it. */
const has = (p: Product, path: string) => p.image === path || !!p.images?.includes(path)
/** A form read from a drawing is taken only while none is set. */
const newShape = (p: Product, shape?: ShapePart[]) => (shape?.length && !p.shape?.length ? { shape } : {})

/**
 * Sets one of the product's pictures as its dimension drawing (null: none), with where its front and
 * side are; a form read from it comes along. False when the product no longer has the picture.
 */
export async function setDrawing(p: Product, drawing: Drawing | null, shape?: ShapePart[]): Promise<boolean> {
  let there = true
  await changePictures(p, (c) => {
    there = !drawing || has(c, drawing.src)
    return there ? { drawing, ...newShape(c, shape) } : null
  })
  return there
}

/** Sets where the drawing `path` shows the front or the side. A photo marked for that side gives way to it. */
export const setDrawingPart = (p: Product, path: string, side: 'front' | 'side', part: Crop, shape?: ShapePart[]) =>
  changePictures(p, (c) =>
    c.drawing?.src === path
      ? {
          drawing: { ...c.drawing, [side]: part },
          ...newShape(c, shape),
          ...(c.views?.[side] ? ({ views: { [side]: null } } as unknown as Partial<Product>) : {}),
        }
      : null,
  )

/** Takes a picture out of 3D: every side it is marked for, and a drawing's views. It stays the drawing. */
export const clearFrom3D = (p: Product, path: string) =>
  changePictures(p, (c) => {
    const views = viewsWithout(c.views, path)
    return {
      ...(Object.keys(views).length ? ({ views } as unknown as Partial<Product>) : {}),
      ...(c.drawing?.src === path ? { drawing: { ...c.drawing, front: null, side: null } } : {}),
    }
  })

/** Marks a picture as the product's front, side or back, with that side's corners in it. */
export const setPictureView = (p: Product, path: string, view: PictureView, crop: Crop, quad: Corner[]) =>
  changePictures(p, (c) => (has(c, path) ? ({ views: markView(c.views, path, view, crop, quad) } as Partial<Product>) : null))

/** Adds a further picture from a shop page – best effort: without room it is left out. */
async function addImageFromBlob(p: Product, blob: Blob): Promise<void> {
  const path = await uploadImage(p.projectId, await shrinkImage(blob, FURTHER_MAX_SIDE))
  await changePictures(p, (c) => (picturesOf(c).image ? withAdded(picturesOf(c), path, MAX_PICTURES) : null))
}

/**
 * Reads a product's shop page – always the page, never just the picture file – and returns what
 * it says, with its picture when there is one. A page without a usable picture still has facts.
 */
export async function readProductPage(url: string, signal?: AbortSignal): Promise<{ facts: ProductFacts; blob?: Blob; source?: string }> {
  try {
    return await fetchRemoteImage(url, signal)
  } catch (e) {
    if (e instanceof ImageError && e.facts) return { facts: e.facts }
    throw e
  }
}

/** The figures in a LEGO set's parts list at Brickset that are no minifigures; null when it cannot be read. */
export async function readSetFigures(set: string): Promise<Spec[] | null> {
  if (DEMO_ONLY || isDemo()) return null
  try {
    const res = await fetch(`/api/product-image?url=${encodeURIComponent(bricksetPartsUrl(set))}`)
    const body = (await res.json()) as { error?: string; facts?: unknown }
    // The page was read; that it has no picture is its normal answer.
    return body.error === 'no-image' && body.facts ? (cleanFacts(body.facts).specs ?? []) : null
  } catch {
    return null
  }
}

/**
 * Takes a page read into the product: the picture only when it has none yet, empty fields
 * filled, and – as this is an update someone asked for – a changed price. Returns what was taken.
 */
export async function applyProductPage(
  p: Product,
  page: { facts: ProductFacts; blob?: Blob; source?: string },
  opts: { newOptions?: boolean } = {},
): Promise<string[]> {
  // The facts first: a picture that cannot be read or stored does not hold them up.
  const filled = await takeFacts(p, page.facts, { refreshPrice: true, ...opts })
  if (!p.image && page.blob) {
    try {
      const image = await uploadImage(p.projectId, await shrinkImage(page.blob))
      // Only while the product still has no picture: one pasted meanwhile stays the main one.
      await changePictures(p, (c) => (picturesOf(c).image ? null : { image, imageUrl: c.imageUrl || page.source || '' }))
      filled.unshift('image')
    } catch {
      /* what was taken is named; the picture is not among it */
    }
  }
  if (!p.images?.length && page.facts.images?.length) void addFurtherFromPage(p, page.facts.images, page.source ?? '')
  return filled
}

export interface BulkResult {
  loaded: number
  failed: { product: Product; code: ImageErrorCode }[]
}

/** Products that have a link but no stored image yet. */
export const missingImages = (products: Product[]) => products.filter((p) => !p.image && (safeHref(p.imageUrl) || safeHref(p.url)))

/** Load images for several products, a few at a time. Stops early when the server has no image API. */
export async function loadImages(products: Product[], onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<BulkResult> {
  const queue = [...products]
  const result: BulkResult = { loaded: 0, failed: [] }
  let done = 0
  let unavailable = false
  const worker = async () => {
    for (let p = queue.shift(); p && !unavailable && !signal?.aborted; p = queue.shift()) {
      try {
        await loadProductImage(p, undefined, signal)
        result.loaded++
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        const code = e instanceof ImageError ? e.code : 'failed'
        if (code === 'unavailable') unavailable = true
        result.failed.push({ product: p, code })
      }
      onProgress(++done, products.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, products.length) }, worker))
  if (unavailable) throw new ImageError('unavailable')
  return result
}

/** First image in a paste or drop, as a file or as a URL to fetch. */
export function imageFromTransfer(dt: DataTransfer | null): { file: File } | { url: string } | null {
  if (!dt) return null
  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile()
      if (f) return { file: f }
    }
  }
  for (const f of Array.from(dt.files ?? [])) if (f.type.startsWith('image/')) return { file: f }
  const html = dt.getData('text/html')
  const src = html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1]
  const url =
    safeHref(src?.replace(/&amp;/g, '&') ?? '') ??
    safeHref(dt.getData('text/uri-list').split('\n')[0]?.trim() ?? '') ??
    safeHref(dt.getData('text/plain').trim())
  return url ? { url } : null
}

/**
 * A picture from a backup (a data: URL) as a file. Decoded here: fetch() would be refused by
 * the app's own Content-Security-Policy (connect-src 'self'), and the pictures would be lost.
 */
export async function dataUrlToBlob(url: string): Promise<Blob> {
  const m = url.match(/^data:([^;,]*)(;base64)?,(.*)$/s)
  if (!m) throw new ImageError('unreadable')
  const body = m[2] ? Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(m[3]))
  return new Blob([body], { type: m[1] || 'application/octet-stream' })
}

/**
 * Copies products' images into a comparison: data URLs (backups, version 0.1) and images of
 * other comparisons (duplicates) are uploaded; anything unreadable is dropped, never the product,
 * and counted in `lost`.
 */
export async function rehostImages(products: Product[], projectId: string, wait = 0): Promise<{ products: Product[]; lost: number }> {
  let lost = 0
  // The server takes a number of pictures per ten minutes: a large backup waits for its turn (`wait`). A move
  // must not: what somebody changes meanwhile would be lost with the original.
  const upload = async (blob: Blob): Promise<string> => {
    for (let tries = 25; ; tries--)
      try {
        return await uploadImage(projectId, blob)
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 429) || !wait || !tries) throw e
        await new Promise((resolve) => setTimeout(resolve, wait))
      }
  }
  const rehost = async (src: string | undefined): Promise<string> => {
    try {
      if (src?.startsWith('data:image/')) return await upload(await shrinkImage(await dataUrlToBlob(src), FURTHER_MAX_SIDE))
      if (src && IMAGE_PATH.test(src)) return await upload(await pictureAt(src))
    } catch {
      /* dropped, never the product */
    }
    if (src) lost++
    return ''
  }
  const out: Product[] = []
  for (const p of products) {
    // Old place → new place, so marked views follow their pictures.
    const moved = new Map<string, string>()
    const move = async (src: string | undefined) => {
      const path = await rehost(src)
      if (src && path) moved.set(src, path)
      return path
    }
    const image = await move(p.image)
    const images: string[] = []
    for (const src of p.images ?? []) {
      if (images.length === MAX_PICTURES) {
        lost++
        continue
      }
      const path = await move(src)
      if (path) images.push(path)
    }
    const drawing = p.drawing && moved.get(p.drawing.src) ? { ...p.drawing, src: moved.get(p.drawing.src)! } : null
    out.push({ ...p, image, images, views: remapViews(p.views, (src) => moved.get(src) ?? ''), drawing })
  }
  return { products: out, lost }
}

/** A picture of this server; an error answer is never taken for one. */
async function pictureAt(path: string): Promise<Blob> {
  const res = await fetch(path, { headers: accountHeader(), signal: AbortSignal.timeout(60_000) })
  if (!res.ok) {
    // Only this server knows that it has no such picture; a proxy says 404 while the server restarts, too.
    const { error } = (await res.json().catch(() => ({}))) as { error?: string }
    throw new ImageError(res.status === 404 && error === 'not-found' ? 'not-found' : 'failed')
  }
  const blob = await res.blob()
  if (!blob.size || !/^image\/(webp|jpeg|png)$/.test(blob.type)) throw new ImageError('failed') // such as a proxy's sign-in page
  return blob
}

/** Pictures that `inlineImages` could not read: they still point to this server. */
export function unreadPictures(products: Pick<Product, 'image' | 'images'>[]): number {
  return products.flatMap((p) => [p.image, ...(p.images ?? [])]).filter((src) => IMAGE_PATH.test(src)).length
}

/**
 * For backups: replaces image paths (main and further pictures) with data URLs so the file is
 * complete on its own. One the server no longer has is left out; one that could not be read keeps
 * its path (`unreadPictures` counts these).
 */
export async function inlineImages(products: Product[]): Promise<Product[]> {
  // The server no longer answers: asking for each of the others would only wait again.
  let silent = false
  const inline = async (src: string): Promise<string> => {
    if (silent || !IMAGE_PATH.test(src)) return src
    try {
      const blob = await pictureAt(src)
      return await new Promise<string>((resolve, reject) => {
        const r = new FileReader()
        r.onload = () => resolve(String(r.result))
        r.onerror = () => reject(r.error)
        r.readAsDataURL(blob)
      })
    } catch (e) {
      if ((e as Error).name === 'TimeoutError') silent = true
      return e instanceof ImageError && e.code === 'not-found' ? '' : src
    }
  }
  // One product after the other, so a slow line has the time limit for a few pictures, not for all of them.
  const out: Product[] = []
  for (const p of products) {
    // Each picture once; a marked view carries the same data URL as its picture.
    const done = new Map<string, string>()
    const once = async (src: string) => done.get(src) ?? done.set(src, await inline(src)).get(src)!
    const image = p.image ? await once(p.image) : p.image
    const images = p.images?.length ? (await Promise.all(p.images.map(once))).filter(Boolean) : undefined
    out.push({
      ...p,
      image,
      ...(images ? { images } : {}),
      ...(p.views && Object.keys(p.views).length ? { views: remapViews(p.views, (src) => done.get(src) ?? '') } : {}),
      ...(p.drawing && done.get(p.drawing.src) ? { drawing: { ...p.drawing, src: done.get(p.drawing.src)! } } : {}),
    })
  }
  return out
}
