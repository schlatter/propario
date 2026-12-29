/** Which product a page is about, and that nothing of another one is added to it. */
import { describe, expect, it } from 'vitest'
import { extractImageCandidates, extractProductFacts } from '../src/shared/page-facts'
import { amount } from '../src/shared/page-products'

const ld = (x: unknown) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`
const euro = (price: unknown, more = {}) => ({ '@type': 'Offer', price, priceCurrency: 'EUR', ...more })
const product = (name: string, price?: unknown, more = {}) => ({ '@type': 'Product', name, ...(price === undefined ? {} : { offers: euro(price) }), ...more })
const micro = (name: string, price = '', inner = '') =>
  `<div itemscope itemtype="https://schema.org/Product"><h2 itemprop="name">${name}</h2>${
    price && `<p itemprop="offers" itemscope><span itemprop="price" content="${price}">x</span><meta itemprop="priceCurrency" content="EUR"></p>`
  }${inner}</div>`
/** Name and price, as "Regal Cleo 129.9". */
const read = (html: string, url?: string) => {
  const { name, price } = extractProductFacts(html, { url })
  return `${name} ${price ?? '–'}`
}

describe('a page with several products', () => {
  it.each([
    ['in one block', ld([product('A'), product('B', '79.99')])],
    ['in blocks of their own', ld(product('A')) + ld(product('B', '79.99'))],
    ['in microdata', micro('A') + micro('B', '79.99')],
    ['in both', ld(product('A')) + micro('B', '79.99')],
    ['with a price that is not in question, but whose product is', ld([product('A', '10'), product('B', '79.99')])],
    [
      'with a price somewhere on the page',
      `${ld([product('A'), product('B')])}<meta itemprop="price" content="5"><meta itemprop="priceCurrency" content="EUR">`,
    ],
  ])('never gives A the price of B: %s', (_, html) => expect(read(html)).toBe('A –'))

  it('takes everything from the one its address names', () => {
    const html = ld([
      product('Regalboden', '19', { brand: 'Fremd', gtin13: '4006381333931', url: '/boden', width: '58 cm', image: '/boden.jpg' }),
      product('Regal Cleo', '129.90', { mpn: 'C-1', url: 'https://www.shop.example/cleo/', image: '/cleo.jpg' }),
    ])
    const url = 'https://shop.example/cleo?utm_source=x'
    expect(extractProductFacts(html, { url })).toEqual({ name: 'Regal Cleo', price: 129.9, mpn: 'C-1' })
    expect(extractImageCandidates(html, url)).toEqual(['https://shop.example/cleo.jpg'])
  })

  it('takes the one its title names, the longer name first', () => {
    const both = ld([product('Regal Cleo', '10'), product('Regal Cleo Aufsatz', '20')])
    expect(read(`<title>Regal Cleo | Shop</title>${both}`)).toBe('Regal Cleo 10')
    expect(read(`<meta property="og:title" content="Regal Cleo Aufsatz kaufen">${both}`)).toBe('Regal Cleo Aufsatz 20')
    expect(read(`<title>Regale</title>${both}`)).toBe('Regal Cleo –')
    // One word is no name unless the title is that name.
    const words = ld([product('Haken', '1'), product('Cleo', '2')])
    expect(read(`<title>Cleo – Shop</title>${words}`)).toBe('Cleo 2')
    expect(read(`<title>Regal mit Haken in Eiche</title>${words}`)).toBe('Haken –')
  })

  it('joins what two places say about the same product', () => {
    expect(extractProductFacts(ld(product('Cleo', undefined, { brand: 'Nordhaus' })) + ld(product('Cleo', '10')))).toEqual({
      name: 'Cleo',
      brand: 'Nordhaus',
      price: 10,
    })
    expect(read(ld(product('Regal Cleo weiß', undefined, { sku: '7' })) + ld(product('Cleo', '10', { sku: 7 })))).toBe('Regal Cleo weiß 10')
    // The part with the page's heading is the product, under a slightly different name.
    const main = `<main itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Regal Cleo, weiß</h1>
      <p itemprop="offers" itemscope><meta itemprop="price" content="10"><meta itemprop="priceCurrency" content="EUR"></p>
      <table><tr><th>Breite</th><td>60 cm</td></tr></table></main>`
    const facts = extractProductFacts(ld(product('Regal Cleo – weiß 60 cm')) + micro('Haken', '4') + main)
    expect(facts).toMatchObject({ name: 'Regal Cleo – weiß 60 cm', price: 10 })
    expect(facts.specs).toContainEqual({ name: 'Breite', value: '60 cm', table: true })
  })

  it('does not join the same name with another number, price or address', () => {
    expect(read(ld([product('Cleo', undefined, { sku: '1' }), product('Cleo', '10', { sku: '2' })]))).toBe('Cleo –')
    expect(read(ld([product('Cleo', '10'), product('Cleo', '20')]))).toBe('Cleo –')
    expect(read(ld([product('Cleo', undefined, { url: '/rot' }), product('Cleo', '20', { url: '/blau' })]), 'https://shop.example/x')).toBe('Cleo –')
  })

  it('takes the product before the list of similar ones', () => {
    const similar = {
      '@type': 'ItemList',
      itemListElement: [
        { '@type': 'ListItem', item: product('B', '5') },
        { '@type': 'ListItem', item: product('C', '6') },
      ],
    }
    expect(read(ld(similar) + ld(product('A', '10')))).toBe('A 10')
    expect(read(ld(similar) + ld(product('A')))).toBe('A –')
    expect(read(ld(similar))).toBe('B –')
  })

  it('reads sizes only where they are not another product’s', () => {
    const html =
      micro('Regal Cleo', '10', '<h1></h1><p>Breite: 60 cm</p>') + micro('Haken', '4', '<p>Höhe: 3 cm</p><table><tr><th>Tiefe</th><td>2 cm</td></tr></table>')
    expect(extractProductFacts(html).specs?.every((s) => s.name === 'Breite')).toBe(true)
  })

  it('does not mix products that name different addresses, colours or brands, however alike their names', () => {
    const blue = product('Chair Blue', '79', { url: '/b', gtin13: '4006381333931', width: '98 cm' })
    const url = 'https://shop.example/a'
    expect(extractProductFacts(`<title>Chair Blue</title>${ld([product('Chair Red', undefined, { url: '/a' }), blue])}`, { url })).toEqual({
      name: 'Chair Red',
    })
    expect(read(ld([product('Cleo', undefined, { color: 'rot' }), product('Cleo', '20', { color: 'blau' })]))).toBe('Cleo –')
    // Open Graph names the other one: its price is not this one's.
    const og =
      '<meta property="og:title" content="Chair B"><meta property="product:price:amount" content="79"><meta property="product:price:currency" content="EUR">'
    expect(read(og + ld([product('Chair A', undefined, { url: '/a' }), product('Chair B', undefined, { url: '/b' })]), url)).toBe('Chair A –')
  })

  it('does not take majority of words for a name, nor two names of one source for one product', () => {
    const url = 'https://shop.example/a'
    const red = product('Nord Chair Red', undefined, { url: '/a' })
    const blue = product('Nord Chair Blue', '79', { gtin13: '4006381333931', width: '98 cm' })
    expect(extractProductFacts(`<title>Nord Chair Blue</title>${ld([red, blue])}`, { url })).toEqual({ name: 'Nord Chair Red' })
    expect(read(`<title>Regal Cleo Aufsatz</title>${ld([product('Regal Cleo', undefined, { url: '/a' }), product('Regal Cleo Aufsatz', '9')])}`, url)).toBe(
      'Regal Cleo –',
    )
    // Another source, the same address, a shorter name: the same product.
    const offer = '<p itemprop="offers" itemscope><meta itemprop="price" content="79"><meta itemprop="priceCurrency" content="EUR"></p>'
    const part = `<div itemscope itemtype="https://schema.org/Product"><link itemprop="url" href="/a"><b itemprop="name">Nord Chair</b>${offer}</div>`
    expect(read(ld(red) + part, url)).toBe('Nord Chair Red 79')
  })

  it('lends the product neither name nor picture of the one the page’s title names', () => {
    const page = { url: 'https://shop.example/a' }
    const html =
      '<meta property="og:title" content="Chair Blue"><meta property="og:image" content="/b.jpg">' +
      ld([{ '@type': 'Product', url: '/a', offers: euro(42) }, product('Chair Blue', undefined, { url: '/b' })])
    expect(extractProductFacts(html, page)).toEqual({ price: 42 })
    expect(extractImageCandidates(html, page.url)).toEqual([])
  })

  it('reads one product from structured data and a shorter or differently worded marked part', () => {
    const url = 'https://shop.example/a'
    const sheet = '<table><tr><th>Breite</th><td>98 cm</td></tr></table>'
    const both = (data: object, part: string) => {
      const f = extractProductFacts(ld(data) + part, { url })
      return `${f.name} ${f.price ?? '–'} ${f.specs?.[0].value ?? '–'}`
    }
    const red = product('Nord Chair Red', undefined, { url: '/a', sku: 'red' })
    expect(both(red, micro('Nord Chair', '79', sheet))).toBe('Nord Chair Red 79 98 cm')
    expect(both(red, micro('', '79', sheet).replace(/<h2.*?<\/h2>/, ''))).toBe('Nord Chair Red 79 98 cm')
    expect(both(red, micro('Nord Chair by Cleo', '79', `<link itemprop="url" href="/a">${sheet}`))).toBe('Nord Chair Red 79 98 cm')
    // Another number, or a longer name such as an accessory's, is another product, its sheet included.
    expect(both(red, micro('Nord Chair', '79', `<meta itemprop="sku" content="blue">${sheet}`))).toBe('Nord Chair Red – –')
    expect(both(red, micro('Nord Chair Red Kissen', '9', sheet))).toBe('Nord Chair Red – –')
  })

  it('finds a name inside a link, and an offer that is not said to be one', () => {
    const offer = '<div itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="79"><meta itemprop="priceCurrency" content="EUR"></div>'
    const html = `<div itemscope itemtype="https://schema.org/Product"><h1><a itemprop="url" href="/a"><span itemprop="name">Nord Chair</span></a></h1>${offer}</div>`
    expect(read(html)).toBe('Nord Chair 79')
  })

  it('keeps two products apart where an attribute holds markup', () => {
    for (const attribute of ['data-t="<b>x</b>"', `data-c='{"html":"<p>x</p>"}'`, '']) {
      const hook = `<div itemprop="isRelatedTo" itemscope itemtype="https://schema.org/Product"><div ${attribute}>x</div><b itemprop="name">Kissen</b>
        <p itemprop="offers" itemscope><meta itemprop="price" content="5"><meta itemprop="priceCurrency" content="EUR"></p></div>`
      const own = hook.replace('itemscope', `${attribute} itemscope`).replace('>x</div>', '><a title="x</div>">x</a></div>')
      expect(read(micro('Sofa Cleo', '', own))).toBe('Sofa Cleo –')
      expect(read(micro('Sofa Cleo', '', hook))).toBe('Sofa Cleo –')
      expect(read(micro('Sofa Cleo', '999', hook))).toBe('Sofa Cleo 999')
    }
  })

  it('adds no data sheet or breadcrumb of the page when it is not clear whose it is', () => {
    const sheet = '<table><tr><th>Breite</th><td>98 cm</td></tr></table>'
    const crumbs = { '@type': 'BreadcrumbList', itemListElement: [{ position: 1, name: 'Stühle' }] }
    expect(extractProductFacts(ld([product('A'), product('B'), crumbs]) + sheet)).toEqual({ name: 'A' })
  })

  it('knows a product again by its address, also where its name is not repeated', () => {
    const offer = '<p itemprop="offers" itemscope><meta itemprop="price" content="79"><meta itemprop="priceCurrency" content="EUR"></p>'
    const part = `<div itemscope itemtype="https://schema.org/Product"><link itemprop="url" href="/a">${offer}</div>`
    expect(read(ld(product('A', undefined, { url: '/a' })) + part, 'https://shop.example/a')).toBe('A 79')
  })

  it('takes the picture of the product, not of the one before it', () => {
    const part = (name: string, more = '') =>
      `<div itemscope itemtype="https://schema.org/Product">${more}<b itemprop="name">${name}</b><meta itemprop="image" content="/${name}.jpg"></div>`
    expect(extractImageCandidates(part('b') + part('a', '<h1></h1>'), 'https://shop.example/x')).toEqual(['https://shop.example/a.jpg'])
  })

  it('does not take a return policy for a product, nor what is commented out', () => {
    expect(read(ld({ '@type': 'ProductReturnPolicy', name: 'Rückgabe' }) + ld(product('A', '10')))).toBe('A 10')
    expect(read(`<!-- ${ld(product('Alt', '1'))} -->${ld(product('A', '10'))}`)).toBe('A 10')
  })
})

describe('the variants of a product', () => {
  const group = (more = {}, blue = '20') => ({
    '@type': 'ProductGroup',
    name: 'Cleo',
    hasVariant: [
      product('Cleo rot', '10', { sku: '1', color: 'rot', offers: euro('10', { url: '/cleo?v=1' }) }),
      product('Cleo blau', blue, { sku: '2', color: 'blau', gtin13: '4006381333931', offers: euro(blue, { url: '/cleo?v=2' }) }),
    ],
    ...more,
  })

  it('counts the one with the group’s number, or the one the address names', () => {
    const blue = { name: 'Cleo blau', price: 20, color: 'blau', gtin: '4006381333931' }
    expect(extractProductFacts(ld(group({ sku: '2' })))).toEqual(blue)
    expect(extractProductFacts(ld(group()), { url: 'https://shop.example/cleo?v=2&utm_source=x' })).toEqual(blue)
  })

  it('combines none when it is not clear which is meant', () => {
    expect(extractProductFacts(ld(group()), { url: 'https://shop.example/cleo' })).toEqual({ name: 'Cleo' })
    expect(extractProductFacts(ld(group({ sku: '9' })))).toEqual({ name: 'Cleo' })
  })

  it('does not take the only variant when it is another one', () => {
    const red = { '@type': 'ProductGroup', name: 'Chair Red', sku: 'red', mpn: 'RED', url: '/a', offers: euro(30) }
    const html = ld({ ...red, hasVariant: [product('Chair Blue', '79', { sku: 'blue', url: '/b' })] })
    const url = 'https://shop.example/a'
    expect(extractProductFacts(html, { url })).toEqual({ name: 'Chair Red', mpn: 'RED', price: 30 })
    expect(read(ld({ ...red, offers: undefined, hasVariant: [product('Chair Blue', '79', { sku: 'blue', url: '/a' })] }), url)).toBe('Chair Red –')
    // Without a price of the group's own there is none; with the same address the group stands for itself.
    expect(read(ld({ ...red, offers: undefined, hasVariant: [product('Chair Blue', '79', { sku: 'blue', url: '/b' })] }), url)).toBe('Chair Red –')
    expect(extractProductFacts(ld({ ...red, hasVariant: [product('Chair Blue', '79', { sku: 'blue', url: '/a' })] }), { url })).toEqual({
      name: 'Chair Red',
      mpn: 'RED',
      price: 30,
    })
  })

  it('lends no variant of another colour the group’s part number', () => {
    const red = {
      '@type': 'ProductGroup',
      name: 'Chair Red',
      mpn: 'RED',
      color: 'red',
      offers: euro(30),
      hasVariant: [product('Chair Blue', '79', { color: 'blue', url: '/a' })],
    }
    expect(extractProductFacts(ld(red), { url: 'https://shop.example/a' })).toEqual({ name: 'Chair Red', mpn: 'RED', color: 'red', price: 30 })
  })

  it('finds the variant the address names also behind another product', () => {
    const chairs = {
      '@type': 'ProductGroup',
      name: 'Chair',
      hasVariant: [product('Chair Red', '30', { url: '/a' }), product('Chair Blue', '79', { url: '/b' })],
    }
    expect(read(ld([product('Hooks'), chairs]), 'https://shop.example/a')).toBe('Chair Red 30')
  })

  it('takes a price that all of them share, and nothing else', () => {
    expect(extractProductFacts(ld(group({}, '10')))).toEqual({ name: 'Cleo', price: 10 })
  })

  it('takes the offer the address names from several, otherwise the first in euros', () => {
    const html = ld({ '@type': 'Product', name: 'A', offers: [{ price: 9, priceCurrency: 'USD' }, euro(10, { url: '/a?v=1' }), euro(20, { url: '/a?v=2' })] })
    expect(read(html, 'https://shop.example/a?v=2')).toBe('A 20')
    expect(read(html, 'https://shop.example/a')).toBe('A 10')
  })
})

describe('how shops write a price', () => {
  it.each([
    [849, 849],
    [117.9885, 117.99],
    ['849.00', 849],
    ['999.000000', 999],
    ['129,90', 129.9],
    ['1.299,00 €', 1299],
    ['1,299.00', 1299],
    ['EUR 1.234.567,89', 1234567.89],
    // Thousands or decimals: nobody can tell.
    ['1.299', undefined],
    [1.299, undefined],
    ['1,299', undefined],
    ['0', undefined],
    [-5, undefined],
    ['ab 99 €', undefined],
    ['29 € 19 €', undefined],
    ['29 19', undefined],
    ['19,00 € *', 19],
    ['99 $', undefined],
    ['10 – 20', undefined],
    [null, undefined],
  ])('%j is %j', (written, price) => expect(amount(written)).toBe(price))

  it('leaves out a price struck through, and takes none from two side by side', () => {
    const shown = (price: string) =>
      read(
        `<div itemscope itemtype="https://schema.org/Product"><b itemprop="name">A</b><meta itemprop="priceCurrency" content="EUR"><p itemprop="price">${price}</p></div>`,
      )
    expect(shown('<del>29</del>19 €')).toBe('A 19')
    expect(shown('<span>29</span><span>19 €</span>')).toBe('A –')
    const two = (html: string) =>
      read(`<div itemscope itemtype="https://schema.org/Product"><b itemprop="name">A</b><p itemprop="offers" itemscope>${html}</p></div>`)
    expect(two('<del itemprop="price">99 €</del><ins itemprop="price">79 €</ins>')).toBe('A 79')
    expect(two('<s><b itemprop="price">99 €</b></s><b itemprop="price">79 €</b>')).toBe('A 79')
    expect(two('<b itemprop="price">99 €</b><b itemprop="price">79 €</b>')).toBe('A –')
  })

  const offers = (x: unknown) => read(ld({ '@type': 'Product', name: 'A', offers: x }))
  it('reads the lowest price of a range and an offer’s price specification', () => {
    expect(offers({ '@type': 'AggregateOffer', lowPrice: '10', highPrice: '20', priceCurrency: 'EUR' })).toBe('A 10')
    expect(offers({ '@type': 'AggregateOffer', priceCurrency: 'EUR', offers: [{ price: 12 }] })).toBe('A 12')
    expect(offers([{ priceSpecification: [{ price: '129.00', priceCurrency: 'EUR' }] }])).toBe('A 129')
    expect(offers([euro(''), euro(0), euro(100)])).toBe('A 100')
  })

  it('never takes a list price, a price per litre, one for members or a delivery charge', () => {
    const others = [
      { price: 199, priceCurrency: 'EUR', priceType: 'https://schema.org/StrikethroughPrice' },
      { price: 2, priceCurrency: 'EUR', referenceQuantity: { value: 100, unitCode: 'MLT' } },
      { price: 399, priceCurrency: 'EUR', name: 'UVP' },
      { price: 99, priceCurrency: 'EUR', validForMemberTier: { name: 'Club' } },
      { '@type': 'UnitPriceSpecification', price: 3, priceCurrency: 'EUR', unitCode: 'LTR' },
      { price: 4, priceCurrency: 'EUR', priceType: 'https://schema.org/WholesalePrice' },
      { '@type': 'DeliveryChargeSpecification', price: 5, priceCurrency: 'EUR' },
    ]
    expect(offers({ priceSpecification: others })).toBe('A –')
    expect(offers({ priceSpecification: [...others, { price: 129, priceCurrency: 'EUR' }] })).toBe('A 129')
  })

  it('reads a price for one piece out of one, but not that of a piece in a pack', () => {
    const one = { value: '1', unitCode: 'C62' }
    const per = (referenceQuantity: object) => offers({ priceSpecification: { price: 325, priceCurrency: 'EUR', referenceQuantity } })
    expect(per({ ...one, valueReference: one })).toBe('A 325')
    expect(per(one)).toBe('A –')
    expect(per({ ...one, valueReference: { value: 10, unitCode: 'C62' } })).toBe('A –')
    expect(per({ value: 1, unitCode: 'LTR', valueReference: { value: 1, unitCode: 'LTR' } })).toBe('A –')
    expect(per({ value: 1, valueReference: { value: 1 } })).toBe('A –')
  })

  it('keeps an amount with its own currency', () => {
    const meta = (key: string, value: string) => `<meta ${key.includes(':') ? 'property' : 'itemprop'}="${key}" content="${value}">`
    const shop = meta('product:price:amount', '90') + meta('product:price:currency', 'EUR')
    expect(extractProductFacts(meta('price', '99') + shop).price).toBe(90)
    expect(extractProductFacts(meta('price', '99') + meta('priceCurrency', 'USD') + shop).price).toBe(90)
    expect(extractProductFacts(meta('price', '99') + meta('price', '5') + meta('priceCurrency', 'EUR')).price).toBeUndefined()
  })
})

it('reads a size whose letter is repeated in its value, and only its own letter', () => {
  const size = (more: object) => extractProductFacts(ld(product('Cleo', 1, more))).specs?.map((s) => `${s.name}=${s.value}${s.unit}`)
  const cm = (value: string) => ({ value, unitText: 'cm' })
  expect(size({ width: cm('B153'), height: cm('H72'), depth: cm('T 40') })).toEqual(['Width=153cm', 'Height=72cm', 'Depth=40cm'])
  expect(size({ width: cm('H72') })).toEqual(['Width=H72cm'])
})

it.each([{ '@type': { toString: 1, valueOf: 1 } }, { '@graph': [{ '@type': { toString: 1, valueOf: 1 } }] }])(
  'reads on after a block it cannot read: %j',
  (broken) => {
    const html = ld(product('Cleo', 129, { image: 'https://shop.example/a.jpg' }))
    for (const page of [ld(broken) + html, html + ld(broken)]) {
      expect(read(page)).toBe('Cleo 129')
      expect(extractImageCandidates(page, 'https://shop.example/cleo')).toEqual(['https://shop.example/a.jpg'])
    }
  },
)

it('takes "null" for no brand', () => {
  expect(extractProductFacts(ld(product('Cleo', 1, { brand: { name: 'null' } }))).brand).toBeUndefined()
  expect(extractProductFacts(ld(product('Cleo', 1, { brand: 'Nullnord' }))).brand).toBe('Nullnord')
})

it('finds a picture the product names by its @id, and no other', () => {
  const picture = (id?: string) => ({ '@type': 'ImageObject', ...(id && { '@id': id }), contentUrl: `https://shop.example/${id ?? 'other'}.jpg` })
  const found = (image: object, ...nodes: object[]) =>
    extractImageCandidates(ld({ '@graph': [product('Cleo', 1, { image }), ...nodes] }), 'https://shop.example/cleo')
  expect(found({ '@id': 'a' }, picture('b'), picture('a'))).toEqual(['https://shop.example/a.jpg'])
  expect(found({ '@id': 'c' }, picture('b'))).toEqual([])
  expect(found({ '@id': 'a' }, picture('a'), { ...picture('a'), contentUrl: 'https://shop.example/grace.jpg' })).toEqual([])
  expect(found({ '@type': 'ImageObject' }, picture())).toEqual([])
})

it('reads the named characters of a page', () => {
  const html = '<table><tr><th>Fassungsverm&ouml;gen</th><td>&Uuml;ber 2&nbsp;l &unknown;</td></tr></table>'
  expect(extractProductFacts(html).specs).toEqual([{ name: 'Fassungsvermögen', value: 'Über 2 l &unknown;', table: true }])
})
