/** The "Add to Propario" bookmark: what it takes from an open page, and what Propario reads of it. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bookmarklet, readSharedPage, sharedName, sharedNames } from '../src/domain/shared-page'
import { extractImageCandidates, extractProductFacts } from '../src/shared/page-facts'
import reader from '../src/page-reader.js?raw'

/** Runs the bookmark on a page and returns the address it opens. */
function run(html: string): string {
  document.documentElement.innerHTML = html
  const open = vi.spyOn(window, 'open').mockReturnValue(window)
  const code = bookmarklet(reader, 'https://propario.example/share')
  new Function(decodeURIComponent(code.slice('javascript:'.length)))()
  return open.mock.calls.at(-1)![0] as string
}

const hashOf = (address: string) => address.slice(address.indexOf('#'))
const sent = (page: object) => `#page=${encodeURIComponent(JSON.stringify(page))}`

afterEach(() => vi.restoreAllMocks())

describe('the bookmark on a shop page', () => {
  const page = `<head>
    <title>Regal Cleo | Nordhaus Shop</title>
    <meta name="csrf-token" content="secret-token">
    <meta property="og:image" content="/img/cleo.jpg">
    <script type="application/ld+json">{"@type":"Product","name":"Regal Cleo","brand":"Nordhaus",
      "offers":{"price":"129.90","priceCurrency":"EUR"}}</script>
  </head><body>
    <header><table><tr><td>Konto</td><td>Ada</td></tr></table></header>
    <p>Hallo Ada</p>
    <table><tr><th class="x" data-id="7">Breite</th><td><span title="t">60 cm</span></td></tr></table>
    <dl><dt>Material</dt><dd>Eiche</dd></dl>
  </body>`

  it('gives price, name, brand, picture and data sheet', () => {
    const address = run(page)
    expect(address.startsWith('https://propario.example/share#page=')).toBe(true)
    const got = readSharedPage(hashOf(address))!
    expect(got.url).toBe(location.href)
    expect(got.facts).toMatchObject({ name: 'Regal Cleo', brand: 'Nordhaus', price: 129.9 })
    expect(got.facts.images).toEqual([new URL('/img/cleo.jpg', location.href).href])
    expect(got.facts.specs).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Breite', value: '60 cm' }), expect.objectContaining({ name: 'Material', value: 'Eiche' })]),
    )
  })

  it('leaves the rest of the page behind', () => {
    const all = decodeURIComponent(run(page))
    for (const private_ of ['secret-token', 'Ada', 'data-id', 'title=']) expect(all).not.toContain(private_)
  })

  it('leaves behind what others wrote and what someone fills in', () => {
    const all = decodeURIComponent(
      run(`<head>
        <script type="application/ld+json">{"@type":"Person","name":"Ada"}</script>
        <script type="application/ld+json">{"@type":"Product","name":"Cleo","review":[{"author":{"@type":"Person","name":"Grace"},"reviewBody":"Mine wobbles"}]}</script>
      </head><body>
        <table><tr><td>Lieferadresse</td><td><textarea>Ada, Lange Str. 1</textarea></td></tr></table>
        <dl><dt>E-Mail</dt><dd><input value="x"> ada@example.org</dd></dl>
        <div itemscope itemtype="https://schema.org/Product">
          <div itemprop="review"><span itemprop="name">Grace</span></div>
          <span itemprop="reviewBody">Mine wobbles</span>
        </div>
      </body>`),
    )
    expect(all).toContain('Cleo')
    for (const private_ of ['Ada', 'Grace', 'wobbles', 'ada@']) expect(all).not.toContain(private_)
  })

  it('keeps nothing hidden in a data-sheet cell', () => {
    const address = run(
      `<body><table><tr><td>Breite</td><td><noscript><img src="a.png?id=12"></noscript><template><b data-token="T123">x</b><!-- note --></template>60 cm<!-- other --></td></tr></table></body>`,
    )
    for (const hidden of ['id=12', 'T123', 'note', 'other']) expect(decodeURIComponent(address)).not.toContain(hidden)
    expect(readSharedPage(hashOf(address))!.facts.specs).toContainEqual(expect.objectContaining({ name: 'Breite', value: '60 cm' }))
  })

  it('reads Amazon’s own markup, microdata and named dimensions', () => {
    const got = readSharedPage(
      hashOf(
        run(`<body>
          <span id="productTitle"> Lampe Nova </span>
          <div class="twister-plus-buying-options-price-data">{"desktop_buybox_group_1":[{"displayPrice":"39,99 €","priceAmount":39.99,"currencySymbol":"€"}]}</div>
          <img data-old-hires="https://img.shop.example/nova.jpg">
          <div itemscope itemtype="https://schema.org/Product">
            <span itemprop="brand">Nordhaus</span>
            <p>Mit einer Höhe von 45 cm.</p>
          </div>
        </body>`),
      ),
    )!
    expect(got.facts).toMatchObject({ name: 'Lampe Nova', price: 39.99, brand: 'Nordhaus', images: ['https://img.shop.example/nova.jpg'] })
    expect(got.facts.specs).toContainEqual(expect.objectContaining({ name: 'Höhe', value: '45', unit: 'cm' }))
  })

  const inProduct = (inner: string) => `<body><div itemscope itemtype="https://schema.org/Product">${inner}</div></body>`
  it.each([
    inProduct('<p>Sitzhöhe: 45 cm, Maximalgewicht: 120 kg</p>'),
    inProduct('<p>Höhe: 45 cm</p><script>var v = "Höhe: 90 cm"</script>'),
    inProduct('<ul><li>Höhe: 45 cm</li><li>Farbe rot</li></ul>'),
    inProduct('<h1>Regal Cleo</h1><div itemprop="brand" itemscope><span itemprop="name">Nordhaus</span></div>'),
    inProduct('<div itemprop="offers" itemscope><div>ab</div><span itemprop="seller" itemscope><span itemprop="name">Shop GmbH</span></span></div>'),
    '<head><meta property="og:image" itemprop="image" content="https://s.example/main.jpg"><meta name="twitter:image" content="https://s.example/logo.jpg"></head>',
  ])('reads what the server reads from %s', (html) => {
    const got = readSharedPage(hashOf(run(html)))!.facts
    const server = extractProductFacts(document.documentElement.innerHTML)
    // `lines` – any other "Label: value" text – is deliberately the server's alone: the bookmark
    // sends nothing from the open page that does not name a size, weight, material or colour.
    expect({ ...got, images: undefined, lines: undefined }).toEqual({ ...server, images: undefined, lines: undefined })
    expect(got.images ?? []).toEqual(extractImageCandidates(html, location.href))
  })

  const offer = (price: string) =>
    `<div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="${price}"><meta itemprop="priceCurrency" content="EUR"></div>`
  const marked = (name: string, inner = '') => `<div itemscope itemtype="https://schema.org/Product"><h2 itemprop="name">${name}</h2>${inner}</div>`
  const read = (html: string) => {
    const got = readSharedPage(hashOf(run(html)))!
    expect(got.outdated).toBe(false)
    return got.facts
  }

  it('keeps the products of a page apart, from the bookmark to what is shown', () => {
    const ld = (x: object) => `<script type="application/ld+json">${JSON.stringify(x)}</script>`
    const a = { '@type': 'Product', name: 'A', gtin13: '4006381333931' }
    const b = { '@type': 'Product', name: 'B', offers: { '@type': 'Offer', price: '79.99', priceCurrency: 'EUR' } }
    for (const html of [
      `<head>${ld([a, b])}</head>`,
      `<head>${ld(a)}${ld(b)}</head>`,
      `<body>${marked('A', '<meta itemprop="gtin13" content="4006381333931">')}${marked('B', offer('79.99'))}</body>`,
    ]) {
      const facts = read(html)
      expect(facts).toMatchObject({ name: 'A', gtin: '4006381333931' })
      expect(facts.price).toBeUndefined()
    }
  })

  it('takes price and sizes from the product with the page’s heading, not from the accessory before it', () => {
    const facts = read(`<body>
      ${marked('Regalboden', `${offer('19.00')}<table><tr><td>Breite</td><td>58 cm</td></tr></table><p>Tiefe: 20 cm</p>`)}
      <main itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Regal Cleo</h1>${offer('129.90')}
        <table><tr><td>Breite</td><td>60 cm</td></tr></table>
        <div itemprop="isRelatedTo" itemscope itemtype="https://schema.org/Product"><b itemprop="name">Haken</b>${offer('4.00')}<p>Höhe: 3 cm</p></div>
      </main></body>`)
    expect(facts).toMatchObject({ name: 'Regal Cleo', price: 129.9 })
    // Once from the table, once from the text; nothing of the shelf board or the hook.
    expect(facts.specs?.map((s) => `${s.name}=${s.value}`)).toEqual(['Breite=60 cm', 'Breite=60'])
  })

  it('leaves a product inside a review behind, and the text around a value for machines', () => {
    const address = run(`<body>
      <section itemprop="review"><div itemscope itemtype="https://schema.org/Product"><p>Material: Grace writes</p></div></section>
      ${marked('Regal Cleo', '<p itemprop="color" content="weiß">Ada mag Weiß</p><div class="reviews"><p>Eine Höhe von 45 cm, sagt Grace</p></div>')}</body>`)
    expect(decodeURIComponent(address)).not.toMatch(/Ada|Grace|45 cm/)
    expect(readSharedPage(hashOf(address))!.facts).toEqual({ name: 'Regal Cleo', color: 'weiß' })
    // Nor one that stands inside a value.
    const within = run(`<body>${marked('Regal Cleo', '<p itemprop="material">Eiche <i itemprop="review">Grace writes</i></p>')}</body>`)
    expect(decodeURIComponent(within)).not.toContain('Grace')
    expect(readSharedPage(hashOf(within))!.facts.specs).toEqual([{ name: 'Material', value: 'Eiche' }])
  })

  it('leaves behind products of the site’s frame, form fields, hidden text and other addresses', () => {
    const item = (tag: string) =>
      `<${tag}><div itemscope itemtype="https://schema.org/Product"><b itemprop="name">Korb ${tag}</b><meta itemprop="url" content="/cart?session=SECRET"></div></${tag}>`
    const address = run(`<body>${['header', 'nav', 'aside', 'dialog', 'footer'].map(item).join('')}
      ${marked(
        'Regal Cleo',
        `<div itemprop="description">Aus Eiche.<textarea>Ada A</textarea><span hidden>Ada B</span><script>Ada C</script><div class="reviews">Ada D</div></div>
        <div itemprop="color" contenteditable>Ada E</div><div itemprop="brand" itemscope><b itemprop="name" contenteditable>Ada G</b></div><link itemprop="url" href="/p?customer=SECRET">`,
      )}</body>`)
    const placed = ['<div class="reviews">', '<div hidden>', '<aside>', '<dialog>'].map(
      (t) => `${t}<p itemprop="description">Ada F</p></${t.slice(1).match(/\w+/)![0]}>`,
    )
    expect(decodeURIComponent(run(`<body>${marked('Regal Cleo', placed.join(''))}</body>`))).not.toContain('Ada')
    expect(decodeURIComponent(address)).not.toMatch(/Korb|SECRET|Ada/)
    expect(readSharedPage(hashOf(address))!.facts).toEqual({ name: 'Regal Cleo', description: 'Aus Eiche.' })
  })

  it('says of another product’s address only that it is another', () => {
    const card = (href: string, more = '') => marked('Nord Chair', `<link itemprop="url" href="${href}">${more}`)
    const address =
      run(`<body>${card(`${location.pathname}#customer=Ada`)}${card('/b?customer=Ada', `${offer('79')}<meta itemprop="gtin13" content="4006381333931">`)}
      ${marked('Haken', '<span itemprop="url">/orders?customer=Ada</span>')}</body>`)
    expect(decodeURIComponent(address)).not.toMatch(/Ada|orders/)
    expect(readSharedPage(hashOf(address))!.facts).toEqual({ name: 'Nord Chair' })
  })

  it('reads a name inside a link, an unnamed offer and a sale price as the server does', () => {
    const sale = '<del itemprop="price">99 €</del><ins itemprop="price">79 €</ins>'
    const html = `<body><div itemscope itemtype="https://schema.org/Product"><h1><a itemprop="url" href="/a"><span itemprop="name">Nord Chair</span></a></h1>
      <div itemscope itemtype="https://schema.org/Offer">${sale}</div></div></body>`
    expect(read(html)).toEqual({ name: 'Nord Chair', price: 79 })
    expect(extractProductFacts(html)).toEqual({ name: 'Nord Chair', price: 79 })
  })

  it('reads no price from two that stand side by side, and none that is struck through', () => {
    const priced = (price: string) => read(`<body>${marked('A', `<meta itemprop="priceCurrency" content="EUR"><p itemprop="price">${price}</p>`)}</body>`).price
    expect(priced('<del>29</del>19 €')).toBe(19)
    expect(priced('<span>29</span><span>19 €</span>')).toBeUndefined()
  })

  it('does not name the product after another one in the title', () => {
    const html = `<script type="application/ld+json">[{"@type":"Product","url":"/a","offers":{"price":42,"priceCurrency":"EUR"}},{"@type":"Product","name":"Chair Blue","url":"/b"}]</script>`
    expect(readSharedPage(sent({ v: 2, url: 'https://shop.example/a', title: 'Chair Blue', html }))!.facts).toEqual({ price: 42 })
  })

  it('takes the product’s own picture and its regular price', () => {
    const facts = read(`<body>${marked('Haken', '<meta itemprop="image" content="/haken.jpg">')}
      <main itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Regal Cleo</h1><meta itemprop="image" content="/cleo.jpg">
        <div itemprop="offers" itemscope><meta itemprop="priceCurrency" content="EUR">
          <p itemprop="priceSpecification" itemscope itemtype="https://schema.org/DeliveryChargeSpecification"><meta itemprop="price" content="5"></p>
          <p itemprop="priceSpecification" itemscope itemtype="https://schema.org/PriceSpecification"><meta itemprop="price" content="129"></p>
        </div></main></body>`)
    expect(facts).toMatchObject({ name: 'Regal Cleo', price: 129, images: [new URL('/cleo.jpg', location.href).href] })
  })

  it('reads a page with one product as before, its price in tags or in the text shown', () => {
    expect(read(`<body>${marked('Regal Cleo', offer('129.90'))}</body>`)).toMatchObject({ name: 'Regal Cleo', price: 129.9 })
    expect(read(`<body>${marked('Regal Cleo', '<div itemprop="offers"><span itemprop="price">1.129,90 €</span></div>')}</body>`)).toMatchObject({
      price: 1129.9,
    })
  })

  it('takes no price from the loose tags an older bookmark sends, and says that it is out of date', () => {
    // As the bookmark up to 0.40.2 sent a page with A (no price) and B (79.99): nothing tells whose price it is.
    const html =
      '<meta itemprop="price" content="79.99">\n<meta itemprop="priceCurrency" content="EUR">\n' +
      '<div itemtype="https://schema.org/Product">\n<span itemprop="name">A</span>\n</div>'
    const old = readSharedPage(sent({ url: 'https://shop.example/a', title: 'A | Shop', html }))!
    expect(old).toEqual({ url: 'https://shop.example/a', facts: { name: 'A' }, outdated: true })
    // What names its product stays as good as it was.
    const data = '<script type="application/ld+json">{"@type":"Product","name":"A","offers":{"price":"5","priceCurrency":"EUR"}}</script>'
    expect(readSharedPage(sent({ url: 'https://shop.example/a', html: data }))!.facts).toEqual({ name: 'A', price: 5 })
  })

  it('sends of the page’s text only labelled lines about the product', () => {
    const address = run(`<body>
      <div>Lieferung an Ada</div><div>Breite Straße 12</div>
      <!-- <div>Size: customer Grace</div> -->
      <div class="product-reviews"><p>Size: M, sagt Grace</p></div>
      <ul><li>Breite 60 cm</li><li>Material: Eiche</li></ul>
      <h3>Verpackung für Ada</h3><p>Höhe: 90 cm</p>
    </body>`)
    const sent = decodeURIComponent(address.split('#page=')[1])
    expect(sent).not.toMatch(/Ada|Grace|Straße/)
    expect(readSharedPage(hashOf(address))!.facts.specs?.map((s) => `${s.name}=${s.value}`)).toEqual(['Breite=60 cm', 'Material=Eiche'])
  })

  it('takes no parcel for the product', () => {
    const address = run(`<body><p>Breite: 81 cm</p>
      <div>Packstück 1</div><ul><li>Länge: 166 cm</li><li>Höhe: 10 cm</li><li>Breite: 53 cm</li></ul>
      <div>Packstück 2</div><ul><li>Länge: 100 cm</li><li>Gewicht: 22 kg</li></ul></body>`)
    const specs = (a: string) => readSharedPage(hashOf(a))!.facts.specs?.map((s) => `${s.name}=${s.value}`)
    expect(specs(address)).toEqual(['Breite=81 cm'])
    const parcels = Array.from({ length: 50 }, (_, i) => `<p>Packstück ${i + 1}</p><p>Länge: 90 cm</p><p>Breite: 53 cm</p>`).join('')
    expect(specs(run(`<body>${parcels}<h3>Merkmale</h3><p>Breite: 81 cm</p></body>`))).toEqual(['Breite=81 cm'])
    const product = run(`<body><div itemscope itemtype="https://schema.org/Product"><h1 itemprop="name">Cleo</h1>${parcels}</div></body>`)
    expect(specs(product)).toBeUndefined()
    expect(specs(run('<body><p>Pack&shy;stück 1</p><p>Höhe:</p><p>10 cm</p><p>Breite: 53 cm</p></body>'))).toBeUndefined()
    expect(specs(run('<body><h1>Box 4</h1><p>Breite: 30 cm</p></body>'))).toEqual(['Breite=30 cm'])
    expect(specs(run('<body><p>Display: OLED</p><p>Diagonale: 17 cm</p><p>Breite: 7 cm</p></body>'))).toEqual(['Breite=7 cm'])
  })

  it('reads a data sheet of spans side by side as the server does, without its parcels', () => {
    const address =
      run(`<body><p>Stellmaße: BxHxT ca. 170 x 94 x 42 cm</p><div><span>Breite: 170 cm</span><span>Höhe: 94 cm</span><span>Tiefe/Ausladung: 42 cm</span>
      <span><b>Paketmaße</b><p>Paket 1: Breite 57 cm</p></span></div>
      <div><span>Farbe: </span><span><b>Eiche</b></span></div></body>`)
    expect(decodeURIComponent(address)).not.toMatch(/57 cm/)
    expect(readSharedPage(hashOf(address))!.facts.specs?.map((s) => `${s.name}=${s.value}`)).toEqual([
      'Stellmaße=BxHxT ca. 170 x 94 x 42 cm',
      'Breite=170 cm',
      'Höhe=94 cm',
      'Tiefe/Ausladung=42 cm',
      'Farbe=Eiche',
    ])
  })

  it('sends no name or address that stands in spans behind a size', () => {
    const blocks = [
      ['Kunde: Ada', 'Größe: 43', 'Ada Lovelace', 'Musterweg 3', '12345 Berlin'],
      ['Bestellung: 4711', 'Größe: M', 'Ada Lovelace, Musterweg 3'],
      ['Artikel: Cleo', 'Farbe: Weiß', 'Lieferung an Ada Lovelace, Musterweg 3'],
      ['Name: Ada', 'Größe: 170 cm', 'Gewicht: 62 kg'],
    ]
    const html = blocks.map((block) => `<div>${block.map((s) => `<span>${s}</span>`).join('')}</div>`).join('')
    expect(decodeURIComponent(run(`<body>${html}</body>`))).not.toMatch(/Ada|Lovelace|Musterweg|Berlin|170|62/)
  })

  it('takes no parcel and no other product from spans, and an order without a colon', () => {
    const spans = (...rows: string[]) => rows.map((row) => `<span>${row}</span>`).join('')
    const address = run(`<body><p>Maße BxHxT 60 x 72 x 35 cm</p><div>${spans('<b>Paketmaße</b>', 'Breite: 70 cm', 'Gewicht: 30 kg')}</div>
      <div>${spans('Kommode Ada', 'Breite: 80 cm', 'Höhe: 90 cm')}</div></body>`)
    expect(readSharedPage(hashOf(address))!.facts.specs?.map((s) => `${s.name}=${s.value}`)).toEqual(['Maße=BxHxT 60 x 72 x 35 cm'])
  })

  it('reads on after the height of the seat', () => {
    const rows = ['Breite: 60 cm', 'Sitzhöhe: 45 cm', 'Gewicht: 20 kg'].map((row) => `<span>${row}</span>`).join('')
    expect(readSharedPage(hashOf(run(`<body><div>${rows}</div></body>`)))!.facts.specs?.map((s) => `${s.name}=${s.value}`)).toEqual([
      'Breite=60 cm',
      'Gewicht=20 kg',
    ])
  })

  it('takes no carton and no review, and sends no list rows, which may be somebody’s account', () => {
    const address = run(`<body><p>Breite: 81 cm</p><ul><li><span class="x-label">Name</span><span class="x-value">Ada</span></li></ul>
      <div id="measurements-packaging"><h4>1 × CLEO</h4><ul><li>Breite: 39 cm</li></ul></div>
      <p>Höhe: 8 cm</p><div class="pipf-seo-reviews"><p>Farbe: schön, sagt Grace</p></div></body>`)
    expect(decodeURIComponent(address)).not.toMatch(/Ada|Grace|39 cm/)
    expect(readSharedPage(hashOf(address))!.facts.specs).toEqual([{ name: 'Breite', value: '81 cm', table: true, text: true }])
  })

  it('takes only the data sheet from a page’s preloaded state', () => {
    const state = {
      user: { name: 'Ada' },
      apolloState: {
        'GraphqlProductFeatureGroups:42': { featureGroups: [{ features: [{ __ref: 'Feature:1' }] }] },
        'Feature:1': { name: 'Display', value: '6,5', unit: 'Zoll' },
        Basket: { owner: 'Ada' },
      },
    }
    const address = run(`<head><script type="application/ld+json">{"@type":"Product","sku":"42","name":"Galaxy"}</script></head>
      <body><script>window.__PRELOADED_STATE__ = ${JSON.stringify(state)};</script></body>`)
    expect(decodeURIComponent(address)).not.toContain('Ada')
    expect(readSharedPage(hashOf(address))!.facts.specs).toContainEqual({ name: 'Display', value: '6,5', unit: 'Zoll' })
  })
})

describe('what arrives at the share address', () => {
  it('is refused when it is no page of the web', () => {
    for (const hash of [
      '',
      '#page=%',
      '#page=null',
      sent({ url: 'javascript:alert(1)', html: '' }),
      sent({ url: 'data:text/html,x', html: '' }),
      sent({ url: 'https://shop.example/x' }),
      `#page=${'x'.repeat(2_000_001)}`,
      sent({ url: `https://shop.example/${'x'.repeat(4000)}`, html: '' }),
    ])
      expect(readSharedPage(hash)).toBeNull()
  })

  it('keeps no password from the address and no picture that is no web address', () => {
    const got = readSharedPage(
      sent({ url: 'https://ada:pw@shop.example/x', title: 'Cleo | Shop', html: '<meta property="og:image" content="javascript:alert(1)">' }),
    )!
    expect(got.url).toBe('https://shop.example/x')
    expect(got.facts).toEqual({})
  })

  it('is read quickly however it is crafted', () => {
    const nasty = [
      '<meta '.repeat(50_000),
      `<meta ${'a'.repeat(300_000)}>`,
      `<script ${'type=application/ld+json '.repeat(12_000)}`,
      '<script type=application/ld+json>'.repeat(9_000),
      '<tr>'.repeat(75_000),
      '<dt>'.repeat(75_000),
      '<tr><td><li></td><td><li></td></tr>'.repeat(8_000),
      '<'.repeat(300_000),
      `<meta property="og:title" content="a${' '.repeat(300_000)}b">`,
      `<meta name="description" content="Breite${' '.repeat(300_000)}">`,
      '<div itemtype="https://schema.org/Product">' + '<b itemprop="x">'.repeat(18_000),
      '<span id="productTitle">'.repeat(12_000),
    ]
    for (const [i, html] of nasty.entries()) {
      const start = performance.now()
      readSharedPage(sent({ url: 'https://shop.example/x', title: ' '.repeat(100_000), html }))
      expect(performance.now() - start, `case ${i}`).toBeLessThan(6000)
    }
    // Generous for a loaded CI machine; without bounded patterns these take many times as long.
  }, 60_000)

  it('survives a character that does not exist', () => {
    expect(() => sharedName('Cleo &#x110000;')).not.toThrow()
  })

  it('names a product by its shared title, but not by a link', () => {
    expect(sharedName('Regal Cleo | Shop GmbH')).toBe('Regal Cleo')
    expect(sharedName('Schau: https://shop.example/x')).toBeUndefined()
    expect(sharedName('www.shop.example/p/1')).toBeUndefined()
    expect(sharedName(null)).toBeUndefined()
  })

  it('answers at once, whatever a site puts into the shared text', () => {
    const start = performance.now()
    for (const text of [' '.repeat(2000), `a${' '.repeat(1998)}b`, 'http://'.repeat(285)]) expect(sharedNames(null, text)).toEqual({})
    expect(performance.now() - start).toBeLessThan(200)
  })

  it('takes a name from the text before the link, but never a message', () => {
    expect(sharedNames(null, 'Nordhaus Regal Cleo https://amzn.eu/d/abc')).toEqual({ text: 'Nordhaus Regal Cleo' })
    expect(sharedNames('', '„Regal Cleo“\nhttps://shop.example/x').text).toBe('Regal Cleo')
    expect(sharedNames('Amazon.de', 'Regal Cleo https://shop.example/x')).toEqual({ text: 'Regal Cleo' })
    expect(sharedNames('Schau mal:', 'Hi-Fi Rack Cleo https://shop.example/x')).toEqual({ text: 'Hi-Fi Rack Cleo' })
    expect(sharedNames(null, 'Nordhaus Regal auf Rollen https://shop.example/x').text).toBe('Nordhaus Regal auf Rollen')
    expect(sharedNames('Das Keyboard 4 Professional', null)).toEqual({ title: 'Das Keyboard 4 Professional' })
    expect(sharedNames('Regal Linea', null)).toEqual({ title: 'Regal Linea' })
    for (const chat of [
      'Schau mal: https://a.example/x',
      'Schau mal: https://a.example/x Passt gut ins Bad',
      'Hallo Ada,\nwas meinst du dazu\nhttps://a.example/x',
      'https://a.example/x\nGesendet von meinem iPhone',
      'Gefällt mir https://a.example/x',
      'Wäre das was für uns https://a.example/x',
      'What do you think of this https://a.example/x',
      'Gefällt dir das Regal https://a.example/x',
      'Können wir das Regal kaufen https://a.example/x',
      'Für Ada zum Geburtstag https://a.example/x',
      'Do you like this Nordhaus Shelf https://a.example/x',
      null,
    ])
      expect(sharedNames(null, chat).text).toBeUndefined()
  })
})
