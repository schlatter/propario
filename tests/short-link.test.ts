// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../src/db/db'
import { addProduct, createProject } from '../src/db/repo'
import { answerLinks } from '../src/domain/ai-export'
import { hasLink } from '../src/domain/links'
import { loadProductImage, pageState, whileReading } from '../src/images'
import { testServer } from './helpers/server'

beforeEach(async () => {
  await testServer().person('Ada', true).use()
})
afterEach(() => vi.unstubAllGlobals())

/** The shop page's answer; everything else goes to the test server. */
function shop(body: object) {
  const server = globalThis.fetch
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    String(input).startsWith('/api/product-image') ? Promise.resolve(Response.json(body, { status: 422 })) : server(input, init),
  )
}

describe('a shop that refuses', () => {
  it('leaves the product with its own address and name, and the short link still finds it', async () => {
    const project = await createProject({ name: 'Regal' })
    const short = 'https://amzn.eu/d/abc'
    const p = await addProduct(project.id, { url: short, retailer: 'amzn.eu' })
    shop({ error: 'blocked', page: 'https://www.amazon.de/Nordhaus-Regal-Cleo/dp/B0ABCDEF12/ref=x?tag=y-21' })
    await expect(loadProductImage(p, undefined, undefined, { text: 'Gefällt Mir' })).rejects.toMatchObject({ code: 'blocked' })
    const now = (await db.products.get(p.id))!
    expect(now).toMatchObject({
      url: 'https://www.amazon.de/Nordhaus-Regal-Cleo/dp/B0ABCDEF12',
      retailer: 'amazon.de',
      model: 'Nordhaus Regal Cleo',
      links: [short],
    })
    expect(hasLink(now, short)).toBe(true)
    expect(answerLinks(`See ${short}`, [now])).toEqual([])
  })

  it('is known as refused only at that address, and as being read until the last read is done', async () => {
    const project = await createProject({ name: 'Regal' })
    const p = await addProduct(project.id, { url: 'https://shop.example/p/1' })
    shop({ error: 'blocked' })
    let done = () => {}
    const other = whileReading(p.id, () => new Promise<void>((resolve) => (done = resolve)))
    await expect(loadProductImage(p)).rejects.toMatchObject({ code: 'blocked' })
    expect(pageState(p)).toBe('reading')
    done()
    await other
    expect(pageState(p)).toBe('refused')
    expect(pageState({ ...p, url: 'https://other.example/p/1' })).toBeNull()
  })

  it('names the product by its address when the page was read but said nothing', async () => {
    const project = await createProject({ name: 'Regal' })
    const p = await addProduct(project.id, { url: 'https://shop.example/nordhaus-regal-cleo' })
    shop({ error: 'no-image', facts: {} })
    await expect(loadProductImage(p)).rejects.toMatchObject({ code: 'no-image' })
    expect((await db.products.get(p.id))!.model).toBe('Nordhaus Regal Cleo')
  })
})
