// @vitest-environment node
import dns from 'node:dns'
import http from 'node:http'
import zlib from 'node:zlib'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  checkUrl,
  encodeFacts,
  extractImageCandidates,
  extractProductFacts,
  fetchProductImage,
  fetchProductPage,
  isForbiddenAddress,
  stripSiteName,
} from '../server/product-image.ts'

// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

/**
 * A page built like Amazon's (invented product): no Open Graph, no JSON-LD. Title, buy-box price,
 * the main picture's full size and the gallery sit in Amazon's own markup and script; brand and
 * GTIN in the data sheet. A cheaper offer of another product must not become the price.
 */
const amazonLike = (img: string) => `<html><head><title>Gripa Flex 3 : Amazon.de: Elektronik &amp; Foto</title></head><body>
  <span id="productTitle" class="a-size-large product-title-word-break">   Gripa Flex 3 Stativ, 30 cm, Schwarz   </span>
  <a id="bylineInfo" href="/stores/Gripa">Besuche den Gripa-Store</a>
  <div class="a-section aok-hidden twister-plus-buying-options-price-data">{"desktop_buybox_group_1":[{"displayPrice":"63,00 €","priceAmount":63.00,"currencySymbol":"€","integerValue":"63"}]}</div>
  <div id="similar">{"priceAmount":9.99,"currencySymbol":"€"}</div>
  <img alt="Gripa Flex 3" src="${img}-small.jpg" data-old-hires="${img}" id="landingImage">
  <script>P.when('A').register("ImageBlockATF", function(A){ var data = {'colorImages': { 'initial': [{"hiRes":"${img.replace(/[\\/]/g, '\\$&')}"},{"hiRes":"https:\\/\\/images.shop.example\\/I\\/side._AC_SL1500_.jpg"}]}}; });</script>
  <table id="productDetails"><tr><th>Marke</th><td>Gripa</td></tr><tr><th>Maximale Höhe</th><td>30 Zentimeter</td></tr>
  <tr><th>Global Trade Identification Number</th><td>04006381333931</td></tr></table>
</body></html>`

/**
 * A page built like MediaMarkt's and Saturn's (invented product): JSON-LD as a BuyAction whose
 * object is a ProductGroup standing for the linked colour, with the other colours as variants
 * and add-on services at their own prices; the data sheet in the preloaded state, next to an
 * accessory's features. Only the linked product's values may arrive.
 */
const mediaMarktLike = (img: string) => {
  const ld = {
    '@context': 'https://schema.org/',
    '@type': 'BuyAction',
    object: {
      '@type': 'ProductGroup',
      brand: { '@type': 'Brand', name: 'NORDFON' },
      sku: '1000002',
      gtin13: '4006381333931',
      image: [img],
      name: 'NORDFON Ten 128 GB Graphit',
      offers: { '@type': 'Offer', priceCurrency: 'EUR', price: 299, addOn: [{ '@type': 'Offer', name: 'Displayschutz', priceCurrency: 'EUR', price: 19.99 }] },
      hasVariant: [
        {
          '@type': 'Product',
          sku: '1000001',
          gtin13: '4012345678901',
          name: 'NORDFON Ten 128 GB Sand',
          color: 'Sand',
          offers: { '@type': 'Offer', priceCurrency: 'EUR', price: 279 },
        },
        {
          '@type': 'Product',
          sku: '1000002',
          gtin13: '4006381333931',
          name: 'NORDFON Ten 128 GB Graphit',
          color: 'Graphit',
          offers: { '@type': 'Offer', priceCurrency: 'EUR', price: 299 },
        },
      ],
    },
  }
  const state = `{"apolloState":{"GraphqlProductFeatureGroups:1000002":{"featureGroups":[{"featureGroupName":"Abmessungen","features":[{"__ref":"F:h"},{"__ref":"F:w"}]}]},"GraphqlProductFeatureGroups:2000009":{"featureGroups":[{"features":[{"__ref":"F:case"}]}]},"F:h":{"__typename":"GraphqlProductFeature","name":"Höhe","unit":"mm","value":"161.2"},"F:w":{"__typename":"GraphqlProductFeature","name":"Gewicht (laut Hersteller)","unit":null,"value":"182 g"},"F:case":{"__typename":"GraphqlProductFeature","name":"Höhe","unit":"mm","value":"170"}},"other":undefined}`
  return `<html><head>
  <meta property="og:title" content="Nordfon Ten bei MediaMarkt kaufen"><meta property="og:site_name" content="MediaMarkt">
  <script type="application/ld+json">${JSON.stringify(ld)}</script>
  </head><body><script>window.__PRELOADED_STATE__ = ${state}</script></body></html>`
}

/** A page built like Höffner's (invented product): the data sheet in the router's state, the parcels as text. */
const hoeffnerLike = (articleNo = '30000001') => {
  const ld = {
    '@type': 'Product',
    sku: '30000001',
    name: 'Nordhaus Vitrine Cleo',
    brand: { '@type': 'Brand', name: 'Nordhaus' },
    width: { '@type': 'QuantitativeValue', value: 81, unitCode: 'CMT' },
    height: { '@type': 'QuantitativeValue', value: 177, unitCode: 'CMT' },
  }
  const productSpecifications = [
    { name: 'highlights', values: ['Mit "Soft Close"'] },
    {
      name: 'Merkmale',
      values: [
        { label: 'Gesamtbreite', values: ['81 cm'] },
        { label: 'Anzahl Türen', values: ['4 Stück'] },
        { label: 'Türanschlag', values: ['links', 'rechts'] },
        { label: 'Leer', values: [] },
      ],
    },
    { name: { toString: null }, values: [] },
    { name: 'Verpackung', values: [{ label: 'Breite', values: ['53 cm'] }] },
  ]
  const state = { loaderData: { root: null, '0-2': { articleInfo: { article: { articleNo, productSpecifications } } } } }
  const written = JSON.stringify(JSON.stringify(state)).replace(/</g, '\\u003c')
  return `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>
  <ul><li><div>Packstück 1</div><ul><li>Länge: 166 cm</li><li>Höhe: 10 cm</li><li>Breite: 53 cm</li><li>Gewicht: 29,8 kg</li></ul></li></ul>
  <script>window.__staticRouterHydrationData = JSON.parse(${written});</script></body></html>`
}

describe('a page like Höffner’s', () => {
  const size = [
    { name: 'Width', value: '81', unit: 'cm', exact: true },
    { name: 'Height', value: '177', unit: 'cm', exact: true },
  ]

  it('gives the article’s size and data sheet, and nothing of its parcels', () => {
    const facts = extractProductFacts(hoeffnerLike())
    expect(facts.specs).toEqual([
      ...size,
      { name: 'Gesamtbreite', value: '81 cm', table: true },
      { name: 'Anzahl Türen', value: '4', table: true },
      { name: 'Türanschlag', value: 'links, rechts', table: true },
    ])
    expect(facts.lines).toBeUndefined()
  })

  it('takes no data sheet of another article, nor a broken one', () => {
    expect(extractProductFacts(hoeffnerLike('30000002')).specs).toEqual(size)
    expect(extractProductFacts(hoeffnerLike().replace('JSON.parse("', 'JSON.parse("x')).specs).toEqual(size)
  })
})

describe('extractImageCandidates', () => {
  it('prefers og:image, resolves relative URLs and decodes entities', () => {
    const html = `<head>
      <meta name="twitter:image" content="https://cdn.example/tw.jpg">
      <meta content="/img/main.jpg?w=800&amp;h=600" property="og:image" />
      <link rel="image_src" href="//cdn.example/src.png">
    </head>`
    expect(extractImageCandidates(html, 'https://shop.example/p/1')).toEqual([
      'https://shop.example/img/main.jpg?w=800&h=600',
      'https://cdn.example/tw.jpg',
      'https://cdn.example/src.png',
    ])
  })

  it('reads JSON-LD Product images (also inside @graph) and skips SVG and broken JSON', () => {
    const html = `
      <script type="application/ld+json">{ broken </script>
      <script type="application/ld+json">{"@context":"https://schema.org","@graph":[
        {"@type":"BreadcrumbList"},
        {"@type":["Product"],"name":"Schrank","image":[{"@type":"ImageObject","url":"https://img.example/a.webp"},"https://img.example/b.jpg","https://img.example/logo.svg"]}
      ]}</script>`
    expect(extractImageCandidates(html, 'https://shop.example/')).toEqual(['https://img.example/a.webp', 'https://img.example/b.jpg'])
  })

  it('reads the full-size picture and the gallery of a page built like Amazon’s', () => {
    expect(extractImageCandidates(amazonLike('https://images.shop.example/I/main._AC_SL1500_.jpg'), 'https://www.amazon.de/dp/X1')).toEqual([
      'https://images.shop.example/I/main._AC_SL1500_.jpg',
      'https://images.shop.example/I/side._AC_SL1500_.jpg',
    ])
  })

  it('returns nothing for pages without image hints', () => {
    expect(extractImageCandidates('<html><body><img src="x.jpg"></body></html>', 'https://a.example/')).toEqual([])
  })
})

describe('extractProductFacts', () => {
  it('reads GTIN, MPN and a euro price from JSON-LD, also inside @graph and offers', () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},
      {"@type":"Product","name":"Waschmaschine","gtin13":"4006381333931","mpn":"WAX32M40",
       "offers":{"@type":"Offer","price":"849.00","priceCurrency":"EUR"}}]}</script>`
    expect(extractProductFacts(html)).toEqual({ gtin: '4006381333931', mpn: 'WAX32M40', price: 849, name: 'Waschmaschine' })
  })

  it('falls back to microdata and drops prices in other currencies and malformed values', () => {
    const html = `<meta itemprop="gtin13" content="4006381333931"><meta itemprop="sku" content="ignored">
      <script type="application/ld+json">{"@type":"Product","mpn":"<b>x</b>","offers":[{"price":99,"priceCurrency":"USD"}]}</script>`
    expect(extractProductFacts(html)).toEqual({ gtin: '4006381333931' })
  })

  it('reads name, brand, category, colour and the data sheet from JSON-LD', () => {
    const html = `<script type="application/ld+json">[
      {"@type":"BreadcrumbList","itemListElement":[
        {"@type":"ListItem","position":2,"name":"Kleiderschränke"},{"@type":"ListItem","position":1,"name":"Möbel"},
        {"@type":"ListItem","position":3,"item":{"name":"Arvika 2-türig"}}]},
      {"@type":"Product","name":"Arvika 2-türig","brand":{"@type":"Brand","name":"Nordhaus"},"color":"Eiche",
       "description":"<p>Ein <b>schöner</b> Schrank.</p>",
       "width":{"@type":"QuantitativeValue","value":600,"unitCode":"MMT"},
       "additionalProperty":[{"@type":"PropertyValue","name":"Höhe","value":"180","unitText":"cm"},{"name":"Türen","value":2}]}
    ]</script>`
    expect(extractProductFacts(html)).toEqual({
      name: 'Arvika 2-türig',
      brand: 'Nordhaus',
      category: 'Kleiderschränke',
      color: 'Eiche',
      description: 'Ein schöner Schrank.',
      specs: [
        { name: 'Width', value: '600', unit: 'mm', exact: true },
        { name: 'Höhe', value: '180', unit: 'cm' },
        { name: 'Türen', value: '2', exact: true },
      ],
    })
  })

  it('falls back to Open Graph and reads data-sheet tables as less certain lines', () => {
    const html = `<meta property="og:title" content="Arvika &amp; Co"><meta property="product:brand" content="Nordhaus">
      <table><tr><th>Breite:</th><td>60&nbsp;cm</td></tr><tr><td>Tiefe</td><td><span>55</span> cm</td></tr>
      <tr><td>a</td><td>b</td><td>c</td></tr></table><dl><dt>Farbe</dt><dd>Weiß</dd></dl>`
    expect(extractProductFacts(html)).toEqual({
      name: 'Arvika & Co',
      brand: 'Nordhaus',
      specs: [
        { name: 'Breite', value: '60 cm', table: true },
        { name: 'Tiefe', value: '55 cm', table: true },
        { name: 'Farbe', value: 'Weiß', table: true },
      ],
    })
  })

  it('reads data-sheet cells holding lists: the first item, then "Label: value" items as lines of their own', () => {
    // Structure as seen on a furniture shop (2026-11), values invented.
    const li = (s: string) => `<li class="properties-list-value"><span><span class="properties-interpolate-value">${s}</span></span></li>`
    const html = `<table><tr class="properties-row"><th class="properties-label" scope="row"> Abmessungen </th>
      <td class="properties-value"><ul>${li('H/B/T ca. 190/60/40 cm')}${li('Fach links: H/B/T ca. 40/20/30 cm')}${li('ohne Doppelpunkt')}</ul></td></tr>
      <tr><th>Gewicht</th><td>Gesamtgewicht ca. 50 kg</td></tr>
      <tr><th>Lang</th><td>${'Wort '.repeat(60)}</td></tr></table>`
    const specs = extractProductFacts(html).specs!
    expect(specs.slice(0, 3)).toEqual([
      { name: 'Abmessungen', value: 'H/B/T ca. 190/60/40 cm', table: true },
      { name: 'Fach links', value: 'H/B/T ca. 40/20/30 cm', table: true },
      { name: 'Gewicht', value: 'Gesamtgewicht ca. 50 kg', table: true },
    ])
    // A long value is cut at a word, not dropped.
    expect(specs[3].value.length).toBeLessThanOrEqual(200)
    expect(specs[3].value.endsWith(' …')).toBe(true)
  })

  it('copes with real-world page quirks: encoding, shop name in the title, templates, dimensions as colour', async () => {
    const { decodeHtml, stripSiteName } = await import('../server/product-image.ts')
    expect(decodeHtml(Buffer.from('<p>Für Küche</p>', 'latin1'), 'text/html; charset=ISO-8859-1')).toBe('<p>Für Küche</p>')
    expect(decodeHtml(Buffer.from('<meta charset="iso-8859-1"><p>Größe</p>', 'latin1'), 'text/html')).toContain('Größe')
    expect(decodeHtml(Buffer.from('<p>Größe</p>'), 'text/html')).toBe('<p>Größe</p>')
    expect(stripSiteName('Buffet Arvika – Beispielshop', 'Beispielshop')).toBe('Buffet Arvika')
    expect(stripSiteName('Buffetschrank Arvika | Beispiel GmbH & Co. KG')).toBe('Buffetschrank Arvika')

    const html = `<meta itemprop="name" content="Startseite"><meta property="og:title" content="Regal Arvika | Shop">
      <meta itemprop="color" content="B 131 cm/ H 190 cm/ T 45 cm">
      <table><tr><th>Eigenschaft</th><td>Wert</td></tr><tr><th>\${ item.id }</th><td>\${ item.value }</td></tr>
      <tr><th>Material</th><td>Kiefer</td></tr></table>`
    expect(extractProductFacts(html)).toEqual({ name: 'Regal Arvika', specs: [{ name: 'Material', value: 'Kiefer', table: true }] })
  })

  it('reads microdata on visible elements inside the product only, and dimensions named in the text', () => {
    // Structure as seen on a furniture shop (2026-11), values invented.
    const html = `<ol itemscope itemtype="https://schema.org/BreadcrumbList"><li itemprop="itemListElement"><span itemprop="name">Startseite</span></li></ol>
      <div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Buffet Arvika weiß</h1>
      <div itemprop="brand"><span>Hersteller: Nordhaus</span></div><meta name="description" content="Kurz und ohne Maße"><span itemprop="price" content="499.00">499,00 €</span><meta itemprop="priceCurrency" content="EUR">
      <div itemprop="description"><div class="box"><h3>Details</h3></div><p>Es hat eine Gesamtbreite von 130 cm, eine Höhe von 196 cm und eine Tiefe von 39-43 cm.</p></div></div>`
    const f = extractProductFacts(html)
    expect(f).toMatchObject({ name: 'Buffet Arvika weiß', brand: 'Nordhaus', price: 499 })
    expect(f.specs).toEqual([
      { name: 'Breite', value: '130', unit: 'cm', table: true, text: true },
      { name: 'Höhe', value: '196', unit: 'cm', table: true, text: true },
    ])
  })

  it('cuts search-engine tails off titles', async () => {
    const { stripSiteName } = await import('../server/product-image.ts')
    expect(stripSiteName('Vitrine Arvika in Grau günstig online kaufen')).toBe('Vitrine Arvika in Grau')
    expect(stripSiteName('Sofa Bo jetzt online bestellen bei Beispiel')).toBe('Sofa Bo')
  })

  it('keeps the facts header small, dropping table lines first', () => {
    const specs = Array.from({ length: 60 }, (_, i) => ({ name: `Zeile ${i}`, value: 'ä'.repeat(150), table: true }))
    const encoded = encodeFacts({ name: 'Arvika', specs: [{ name: 'Breite', value: '60' }, ...specs] })
    expect(encoded.length).toBeLessThanOrEqual(6000)
    expect(JSON.parse(Buffer.from(encoded, 'base64url').toString())).toEqual({ name: 'Arvika', specs: [{ name: 'Breite', value: '60' }] })
  })

  it('reads title, buy-box price, brand and GTIN of a page built like Amazon’s', () => {
    const f = extractProductFacts(amazonLike('https://images.shop.example/I/main.jpg'))
    expect(f).toMatchObject({ name: 'Gripa Flex 3 Stativ, 30 cm, Schwarz', price: 63, brand: 'Gripa', gtin: '04006381333931' })
    expect(f.specs).toContainEqual({ name: 'Maximale Höhe', value: '30 Zentimeter', table: true })
  })

  it('reads the linked colour of a page built like MediaMarkt’s, with its own data sheet only', () => {
    const f = extractProductFacts(mediaMarktLike('https://images.shop.example/ten.png'))
    expect(f).toMatchObject({ name: 'NORDFON Ten 128 GB Graphit', brand: 'NORDFON', price: 299, gtin: '4006381333931', color: 'Graphit' })
    expect(f.specs).toEqual([
      { name: 'Höhe', value: '161.2', unit: 'mm' },
      { name: 'Gewicht (laut Hersteller)', value: '182 g' },
    ])
    expect(extractImageCandidates(mediaMarktLike('https://images.shop.example/ten.png'), 'https://www.mediamarkt.de/')).toEqual([
      'https://images.shop.example/ten.png',
    ])
  })

  it('takes the shop out of a title such as “… bei MediaMarkt kaufen”', () => {
    expect(stripSiteName('Nordfon Ten bei MediaMarkt kaufen', 'MediaMarkt')).toBe('Nordfon Ten')
    expect(stripSiteName('Nordfon Ten at Shop.example', 'Shop.example')).toBe('Nordfon Ten')
    expect(stripSiteName('Regal bei Nacht', 'MediaMarkt')).toBe('Regal bei Nacht')
  })

  it('finds nothing on pages without product data', () => {
    expect(extractProductFacts('<html><body>Hallo</body></html>')).toEqual({})
  })
})

describe('address and URL checks', () => {
  it('refuses private, loopback and link-local addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.178.1', '172.20.0.5', '169.254.169.254', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '100.64.0.1'])
      expect(isForbiddenAddress(ip), ip).toBe(true)
    for (const ip of ['93.184.216.34', '2a00:1450:4001:80b::200e', '1.1.1.1']) expect(isForbiddenAddress(ip), ip).toBe(false)
  })
  it('accepts only plain http(s) on standard ports', () => {
    expect(() => checkUrl('ftp://a.example/x')).toThrow('invalid-url')
    expect(() => checkUrl('https://user:pw@a.example/')).toThrow('invalid-url')
    expect(() => checkUrl('http://a.example:22/')).toThrow('invalid-url')
    expect(checkUrl('https://a.example/p?x=1').hostname).toBe('a.example')
  })
})

describe('links to the server Propario runs on', () => {
  const OWN = '93.184.216.34'
  const origin = 'https://propario.example.org'
  const dnsError = (code: string) => Object.assign(new Error(code), { code })
  /** Every name resolves to `address` (none: ETEST); the lookup of ORIGIN answers `own`. */
  function resolveTo(address: string, own: unknown = [{ address: OWN, family: 4 }]) {
    const ownLookup = vi.spyOn(dns.promises, 'lookup')
    if (own instanceof Error) ownLookup.mockRejectedValue(own)
    else ownLookup.mockResolvedValue(own as never)
    return vi
      .spyOn(dns, 'lookup')
      .mockImplementation(((_name: string, _options: object, done: (...args: unknown[]) => void) =>
        address ? done(null, [{ address, family: 4 }]) : done(dnsError('ETEST'))) as never)
  }
  afterEach(() => vi.restoreAllMocks())

  it('are refused under any name', async () => {
    resolveTo(OWN)
    await expect(fetchProductImage('https://git.example.org/', { origin })).rejects.toMatchObject({ code: 'forbidden-address' })
    await expect(fetchProductPage('https://git.example.org/', { origin })).rejects.toMatchObject({ code: 'forbidden-address' })
  })
  it('are refused by address, IPv4, IPv6 and IPv4-mapped', async () => {
    const v6 = '2606:4700:4700::1111'
    resolveTo('', [
      { address: OWN, family: 4 },
      { address: v6, family: 6 },
    ])
    for (const host of [OWN, `[${v6}]`, `[::ffff:${OWN}]`])
      await expect(fetchProductImage(`https://${host}/`, { origin }), host).rejects.toMatchObject({ code: 'forbidden-address' })
  })
  it('stay unread when the own address cannot be looked up', async () => {
    const target = resolveTo('', dnsError('EAI_AGAIN'))
    await expect(fetchProductImage('https://shop.example/', { origin })).rejects.toMatchObject({ code: 'failed' })
    expect(target).not.toHaveBeenCalled()
  })
  it('do not stop other links, also when ORIGIN is no public name', async () => {
    // The lookup of the shop is reached: the guard let the link through.
    let target = resolveTo('')
    await expect(fetchProductImage('https://shop.example/', { origin })).rejects.toMatchObject({ code: 'failed' })
    expect(target).toHaveBeenCalledOnce()
    vi.restoreAllMocks()
    target = resolveTo('', dnsError('ENOTFOUND'))
    await expect(fetchProductImage('https://shop.example/', { origin })).rejects.toMatchObject({ code: 'failed' })
    expect(target).toHaveBeenCalledOnce()
  })
})

describe('fetchProductImage against a local test shop', () => {
  let server: http.Server
  let base = ''
  let endless = 0
  let dripping = 0
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/product') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(
          '<html><head><meta property="og:image" content="/missing.jpg"><meta property="og:image" content="/img.png"><meta itemprop="gtin13" content="4006381333931"></head></html>',
        )
      } else if (req.url === '/amazon-like') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(amazonLike(`${base}/img.png`))
      } else if (req.url === '/captcha') {
        // Built like Amazon's answer to a data centre: status 200, a small page, a captcha form.
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end(
          '<html><head><title>Amazon.de</title></head><body><h4>Geben Sie die unten angezeigten Zeichen ein</h4><form method="get" action="/errors/validateCaptcha"><input id="captchacharacters" name="field-keywords"></form></body></html>',
        )
      } else if (req.url === '/newsletter') {
        // A real product page that happens to use a captcha for its newsletter form.
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<html><head><meta property="og:image" content="/img.png"></head><body><div class="g-recaptcha"></div></body></html>')
      } else if (req.url === '/endless') {
        // Never finished: a little now and then keeps the connection busy. Every second time compressed.
        const zip = ++endless % 2 ? null : zlib.createGzip()
        res.writeHead(200, { 'content-type': 'text/html', ...(zip ? { 'content-encoding': 'gzip' } : {}) })
        zip?.pipe(res)
        const drip = setInterval(() => (zip ? (zip.write('<p>'), zip.flush()) : res.write('<p>')), 20)
        dripping++
        res.on('close', () => {
          dripping--
          clearInterval(drip)
        })
      } else if (req.url === '/moved-endless' || req.url === '/no-gzip') {
        // A redirect, or a page wrongly called compressed, whose body never ends.
        if (req.url === '/no-gzip') res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' })
        else res.writeHead(302, { location: '/product' })
        dripping++
        const drip = setInterval(() => res.write('<p>'.repeat(20_000)), 20)
        res.on('close', () => {
          dripping--
          clearInterval(drip)
        })
      } else if (req.url === '/cut') {
        // Breaks off in the middle of a compressed page.
        res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' })
        res.write(zlib.gzipSync('<p>'.repeat(5000)).subarray(0, 40), () => res.socket?.end())
      } else if (req.url === '/moved') {
        res.writeHead(301, { location: '/product' })
        res.end()
      } else if (req.url === '/img.png') {
        res.writeHead(200, { 'content-type': 'image/png' })
        res.end(PNG)
      } else if (req.url === '/two-types') {
        // Browsers take the last of several types: this would be HTML on Propario's origin.
        res.writeHead(200, { 'content-type': 'image/png, text/html' })
        res.end('<script>alert(1)</script>')
      } else if (req.url === '/odd-case.jpg') {
        res.writeHead(200, { 'content-type': 'IMAGE/JPG; charset=binary' })
        res.end(PNG)
      } else if (req.url === '/short') {
        res.writeHead(302, { location: '/forbidden' })
        res.end()
      } else if (req.url === '/forbidden') {
        res.writeHead(403)
        res.end()
      } else if (req.url === '/facts-only') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<html><head><meta property="og:title" content="Arvika"></head></html>')
      } else if (req.url === '/plain') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<html></html>')
      } else {
        res.writeHead(404)
        res.end()
      }
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  it('passes on only a known picture type, written by itself, never the shop’s header', async () => {
    await expect(fetchProductImage(`${base}/two-types`, { allowPrivate: true })).rejects.toMatchObject({ code: 'no-image' })
    expect((await fetchProductImage(`${base}/odd-case.jpg`, { allowPrivate: true })).contentType).toBe('image/jpeg')
  })
  it('ends at once when a compressed page breaks off', async () => {
    const started = Date.now()
    await expect(fetchProductPage(`${base}/cut`, { allowPrivate: true, timeoutMs: 3000 })).rejects.toMatchObject({ code: 'failed' })
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('leaves no connection open after a redirect or a broken page', async () => {
    expect(await fetchProductPage(`${base}/moved-endless`, { allowPrivate: true })).toContain('og:image')
    await expect.poll(() => dripping).toBe(0)
    await expect(fetchProductPage(`${base}/no-gzip`, { allowPrivate: true })).rejects.toMatchObject({ code: 'failed' })
    await expect.poll(() => dripping).toBe(0)
  })

  it('stops at its time limit although the shop keeps dripping, plain or compressed', async () => {
    for (let i = 0; i < 2; i++) {
      const started = Date.now()
      await expect(fetchProductPage(`${base}/endless`, { allowPrivate: true, timeoutMs: 200 })).rejects.toMatchObject({ code: 'timeout' })
      expect(Date.now() - started).toBeLessThan(1500)
      // The connection to the shop is closed as well.
      await expect.poll(() => dripping).toBe(0)
    }
  })

  it('follows redirects, skips broken candidates and returns the image', async () => {
    const img = await fetchProductImage(`${base}/moved`, { allowPrivate: true })
    expect(img.contentType).toBe('image/png')
    expect(img.body.equals(PNG)).toBe(true)
    expect(img.source).toBe(`${base}/img.png`)
  })
  it('returns the facts of the page it read for the picture', async () => {
    // With its gallery, for a second picture.
    expect((await fetchProductImage(`${base}/moved`, { allowPrivate: true })).facts).toEqual({
      gtin: '4006381333931',
      images: [`${base}/missing.jpg`, `${base}/img.png`],
    })
  })
  it('keeps the facts of a page that has no picture', async () => {
    await expect(fetchProductImage(`${base}/facts-only`, { allowPrivate: true })).rejects.toMatchObject({ code: 'no-image', facts: { name: 'Arvika' } })
  })
  it('fetches the picture of a page built like Amazon’s, with its price', async () => {
    const got = await fetchProductImage(`${base}/amazon-like`, { allowPrivate: true })
    expect(got.source).toBe(`${base}/img.png`)
    expect(got.facts).toMatchObject({ name: 'Gripa Flex 3 Stativ, 30 cm, Schwarz', price: 63, brand: 'Gripa' })
  })
  it('passes direct image URLs through', async () => {
    expect((await fetchProductImage(`${base}/img.png`, { allowPrivate: true })).source).toBe(`${base}/img.png`)
  })
  it('reports blocked, missing and image-less pages', async () => {
    await expect(fetchProductImage(`${base}/forbidden`, { allowPrivate: true })).rejects.toMatchObject({ code: 'blocked' })
    await expect(fetchProductImage(`${base}/nope`, { allowPrivate: true })).rejects.toMatchObject({ code: 'not-found' })
    await expect(fetchProductImage(`${base}/plain`, { allowPrivate: true })).rejects.toMatchObject({ code: 'no-image' })
  })
  it('says which address refused, after a redirect', async () => {
    await expect(fetchProductImage(`${base}/short`, { allowPrivate: true })).rejects.toMatchObject({ code: 'blocked', page: `${base}/forbidden` })
  })
  it('reports a captcha page served with status 200 as blocked, not as a page without a picture', async () => {
    await expect(fetchProductImage(`${base}/captcha`, { allowPrivate: true })).rejects.toMatchObject({ code: 'blocked' })
    await expect(fetchProductPage(`${base}/captcha`, { allowPrivate: true })).rejects.toMatchObject({ code: 'blocked' })
    // A product page with a captcha somewhere is still read.
    expect((await fetchProductImage(`${base}/newsletter`, { allowPrivate: true })).source).toBe(`${base}/img.png`)
  })
  it('refuses local addresses by default', async () => {
    await expect(fetchProductImage(`http://127.0.0.1/product`)).rejects.toMatchObject({ code: 'forbidden-address' })
    await expect(fetchProductImage(`http://[::1]/product`)).rejects.toMatchObject({ code: 'forbidden-address' })
    await expect(fetchProductImage(`http://localhost/product`)).rejects.toMatchObject({ code: 'forbidden-address' })
  })
})
