import { describe, expect, it } from 'vitest'
import { makeProduct } from '../src/db/factories'
import { behindShortLink, sameLink, withoutTracking } from '../src/domain/links'
import { planFacts } from '../src/domain/page-import'

describe('the same product link', () => {
  it('ignores www, trailing slashes, fragments, tracking and parameter order', () => {
    const base = 'https://www.shop.example/moebel/regal-arvika-123.html'
    expect(sameLink(base, 'https://shop.example/moebel/regal-arvika-123.html/')).toBe(true)
    expect(sameLink(base, `${base}?utm_source=x&utm_medium=y#details`)).toBe(true)
    expect(sameLink('https://a.example/p?id=1&color=2', 'https://a.example/p?color=2&id=1&gclid=abc')).toBe(true)
  })

  it('keeps apart what can be a different product', () => {
    expect(sameLink('https://a.example/p?id=1', 'https://a.example/p?id=2')).toBe(false)
    expect(sameLink('https://a.example/p/1', 'https://b.example/p/1')).toBe(false)
    expect(sameLink('', '')).toBe(false)
  })
})

describe('an Amazon address', () => {
  const ad = 'https://www.amazon.de/Nordhaus-Regal-Cleo/dp/B0ABCDEF12/ref=asc_df_B0ABCDEF12?mcid=64fb&th=1&psc=1&hvadid=69&tag=someshop-21&linkCode=df0'

  it('is the same product with or without title and ad parameters, but not another one or another country', () => {
    for (const same of ['https://amazon.de/dp/B0ABCDEF12', 'https://www.amazon.de/gp/product/B0ABCDEF12?smid=A1', 'https://m.amazon.de/gp/aw/d/B0ABCDEF12/'])
      expect(sameLink(ad, same)).toBe(true)
    expect(sameLink(ad, 'https://www.amazon.de/dp/B0ABCDEF13')).toBe(false)
    expect(sameLink(ad, 'https://www.amazon.fr/dp/B0ABCDEF12')).toBe(false)
    expect(sameLink('https://amazon.evil.example/dp/B0ABCDEF12?a=1', 'https://amazon.evil.example/dp/B0ABCDEF12?a=2')).toBe(false)
  })

  it('is kept with its title and variant, without what belongs to the click', () => {
    expect(withoutTracking(`${ad}#customerReviews`)).toBe(withoutTracking(ad))
    expect(withoutTracking(ad)).toBe('https://www.amazon.de/Nordhaus-Regal-Cleo/dp/B0ABCDEF12?th=1&psc=1')
    expect(withoutTracking('https://www.amazon.de/s?k=regal&page=2')).toBe('https://www.amazon.de/s?k=regal&page=2')
  })

  it('replaces a short link only by the product it led to', () => {
    expect(behindShortLink('https://amzn.eu/d/abc', ad)).toBe(withoutTracking(ad))
    expect(behindShortLink('https://amzn.eu/d/abc', 'https://www.amazon.de/errors/validateCaptcha?x=1')).toBeNull()
    expect(behindShortLink('https://amzn.eu/d/abc', 'https://shop.example/dp/B0ABCDEF12')).toBeNull()
    for (const lookalike of ['https://www.amazon.xyz/dp/B0ABCDEF12', 'https://www.amazon.com.de/dp/B0ABCDEF12'])
      expect(behindShortLink('https://amzn.eu/d/abc', lookalike)).toBeNull()
    expect(behindShortLink('https://shop.example/x', ad)).toBeNull()
  })
})

describe('updating from the shop page', () => {
  it('refreshes a changed price, but nothing else someone entered', () => {
    const p = makeProduct('p', { model: 'Mein Name', price: 989 })
    const plan = planFacts(p, { name: 'Shop Name', price: 949 }, [], { refreshPrice: true })
    expect(plan.patch).toEqual({ price: 949 })
    expect(planFacts(p, { price: 949 }, []).patch).toEqual({})
    expect(planFacts(p, { price: 989 }, [], { refreshPrice: true }).patch).toEqual({})
  })

  it('leaves the price of the cheapest offer alone, and still fills the rest', () => {
    const offers = [
      { id: 'a', shop: 'Shop A', price: 80, shipping: 5, date: '2026-12-20', url: '' },
      { id: 'b', shop: 'Shop B', price: 100, shipping: 0, date: '2026-12-20', url: '' },
    ]
    const p = makeProduct('p', { price: 85, priceDate: '2026-12-20', retailer: 'Shop A', offers })
    const plan = planFacts(p, { brand: 'Nordhaus', price: 100 }, [], { refreshPrice: true })
    expect(plan.patch).toEqual({ brand: 'Nordhaus' })
    expect(plan.filled).not.toContain('price')
    // An empty price stays empty too: the offers own it, not the linked shop page.
    expect(planFacts(makeProduct('p', { price: null, offers }), { price: 100 }, [], { refreshPrice: true }).patch).toEqual({})
  })

  it('takes the shop price as before when no offer has a price', () => {
    const offers = [{ id: 'a', shop: 'Shop A', price: null, shipping: null, date: '2026-12-20', url: '' }]
    const p = makeProduct('p', { price: 989, offers })
    expect(planFacts(p, { price: 949 }, [], { refreshPrice: true }).patch).toEqual({ price: 949 })
    expect(planFacts(makeProduct('p', { price: null, offers }), { price: 949 }, []).patch).toEqual({ price: 949 })
  })
})

describe('a link shared from another app', () => {
  it('is found in url, else in the text or title, without trailing punctuation', async () => {
    const { sharedLink } = await import('../src/domain/links')
    expect(sharedLink({ url: 'https://shop.example/p/1' })).toBe('https://shop.example/p/1')
    expect(sharedLink({ text: 'Schau mal: https://shop.example/p/1?x=2.', title: 'Regal' })).toBe('https://shop.example/p/1?x=2')
    expect(sharedLink({ title: 'Regal (https://shop.example/p/1)' })).toBe('https://shop.example/p/1')
    expect(sharedLink({ text: 'javascript:alert(1) und nichts sonst' })).toBeNull()
  })
})

describe('a field asked for by a requirement', () => {
  it('takes name, unit, direction and limit from its words', async () => {
    const { fieldFromRequirement } = await import('../src/import/normalize')
    expect(fieldFromRequirement('Maximale Tiefe 40 cm')).toEqual({ name: 'Tiefe', unit: 'cm', op: 'lte', value: 40 })
    expect(fieldFromRequirement('Mindestens 4 Einlegeböden')).toEqual({ name: 'Einlegeböden', unit: '', op: 'gte', value: 4 })
    expect(fieldFromRequirement('Gewicht', 'höchstens 30,5 kg')).toEqual({ name: 'Gewicht', unit: 'kg', op: 'lte', value: 30.5 })
    expect(fieldFromRequirement('Offene Mitte')).toEqual({ name: 'Offene Mitte', unit: '' })
  })
})
