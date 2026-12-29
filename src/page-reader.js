/**
 * The "Add to Propario" bookmark (src/domain/shared-page.ts). Runs on the shop page a person has
 * open, in their own browser, and hands Propario only the parts of it that describe the product,
 * in the form src/shared/page-facts.ts reads. They travel after the "#" of Propario's address,
 * which browsers never send to a server. Nothing is requested from the shop, nothing on the page
 * is changed. Self-contained on purpose: this file is the bookmark.
 */
;(() => {
  const target = '__SHARE__'
  const MAX = 300000
  const d = document
  const all = (selector) => Array.from(d.querySelectorAll(selector))
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const parts = []
  let size = 0
  const add = (s) => {
    if (size + s.length > MAX) return false
    parts.push(s)
    size += s.length
    return true
  }
  // Text and structure only: no attributes, comments or scripts. Taken from a copy in a document
  // of its own, so the page stays as it is and nothing in the copy loads.
  const inert = d.implementation.createHTMLDocument('')
  const bare = (el) => {
    const copy = inert.importNode(el, true)
    for (const n of Array.from(copy.querySelectorAll('script, style, svg, noscript, template'))) n.remove()
    const comments = inert.createTreeWalker(copy, 128)
    const found = []
    while (comments.nextNode()) found.push(comments.currentNode)
    for (const n of found) n.remove()
    for (const n of Array.from(copy.querySelectorAll('*'))) for (const a of Array.from(n.attributes)) n.removeAttribute(a.name)
    return copy.innerHTML
  }
  // Not the product: the site's own frame, side bars and pop-ups, and what others wrote.
  const REVIEW = '[itemprop="review"], [itemprop="reviews"], [itemprop="author"]'
  const outside = (el) => el.closest(`header, nav, footer, aside, dialog, [role="dialog"], ${REVIEW}`)

  // The parts of the page that declare themselves a product. Which one the page is about is decided
  // where it is read (src/shared/page-products.ts); here each only keeps what is its own.
  // Never what someone fills in.
  const fields = 'input, textarea, select, [contenteditable]'
  const PRODUCT = '[itemtype*="schema.org/Product"]'
  const products = all(PRODUCT)
    .filter((el) => !outside(el))
    .slice(0, 20)
  const ownerOf = (el) => el && el.closest(PRODUCT)

  const wanted = /^(og:|product:|twitter:image|description$|brand$|category$|color$|mpn$|name$|image$|price|gtin)/i
  for (const m of all('meta[content]')) {
    const named = ['itemprop', 'property', 'name'].filter((a) => m.getAttribute(a) && !(a === 'itemprop' && ownerOf(m)))
    // All its names go along: which one counts is decided where it is read.
    if (named.some((a) => wanted.test(m.getAttribute(a))))
      add(`<meta ${named.map((a) => `${a}="${esc(m.getAttribute(a))}"`).join(' ')} content="${esc(m.getAttribute('content'))}">`)
  }
  for (const l of all('link[rel="image_src"]')) add(`<link rel="image_src" href="${esc(l.getAttribute('href'))}">`)
  // Structured data about the product, without what other people wrote about it.
  const personal = (key, value) =>
    /^(reviews?|author|creator|comment|customer)$/.test(key) || (value && (value['@type'] === 'Person' || value['@type'] === 'Order')) ? undefined : value
  for (const s of all('script[type="application/ld+json"]')) {
    if (!/Product|BreadcrumbList|BuyAction/.test(s.textContent)) continue
    try {
      const data = JSON.stringify(JSON.parse(s.textContent.trim(), personal)) || ''
      add(`<script type="application/ld+json">${data.replace(/</g, '\\u003c')}</script>`)
    } catch {
      /* broken structured data is common and says nothing */
    }
  }

  // Amazon keeps title, price and pictures in markup of its own.
  for (const t of all('#productTitle')) add(`<span id="productTitle">${esc(t.textContent)}</span>`)
  for (const p of all('.twister-plus-buying-options-price-data')) add(`<div>${p.textContent.replace(/</g, '')}</div>`)
  for (const i of all('img[data-old-hires]')) add(`<img data-old-hires="${esc(i.getAttribute('data-old-hires'))}">`)
  for (const s of all('script:not([src])')) {
    for (const hires of (s.textContent.match(/"hiRes"\s*:\s*"https?:[^"<]+"/g) || []).slice(0, 10)) add(`<i>${hires}</i>`)
    // MediaMarkt and Saturn: of the page's state only the product's data sheet.
    const state = s.textContent.match(/^\s*window\.__PRELOADED_STATE__\s*=\s*([\s\S]*?);?\s*$/)
    if (!state) continue
    try {
      const cache = JSON.parse(state[1].replace(/:undefined\b/g, ':null')).apolloState
      const sheet = {}
      for (const key of Object.keys(cache)) {
        if (!key.startsWith('GraphqlProductFeatureGroups:')) continue
        sheet[key] = cache[key]
        for (const group of cache[key].featureGroups || []) for (const f of group.features || []) if (f.__ref) sheet[f.__ref] = cache[f.__ref]
      }
      add(`<script>window.__PRELOADED_STATE__ = ${JSON.stringify({ apolloState: sheet }).replace(/</g, '\\u003c')}</script>`)
    } catch {
      /* a state that cannot be read adds nothing */
    }
  }

  // Data sheets: rows of two cells and definition lists – never what someone fills in.
  const filled = (el) => el.closest(fields) || el.querySelector(fields)
  let rows = 0
  const sheets = (scope) => {
    for (const tr of all('tr')) {
      if (ownerOf(tr) !== scope || tr.cells.length !== 2 || outside(tr) || filled(tr) || rows++ >= 150) continue
      add(`<tr><td>${bare(tr.cells[0]).slice(0, 500)}</td><td>${bare(tr.cells[1]).slice(0, 2000)}</td></tr>`)
    }
    for (const dt of all('dt')) {
      const dd = dt.nextElementSibling
      if (ownerOf(dt) !== scope || !dd || dd.tagName !== 'DD' || outside(dt) || filled(dt) || filled(dd) || rows++ >= 300) continue
      add(`<dt>${bare(dt).slice(0, 500)}</dt><dd>${bare(dd).slice(0, 2000)}</dd>`)
    }
  }

  // Microdata: the product's own values, and those of its offers and brand, each inside its own.
  const read =
    /^(gtin\d*|ean|sku|mpn|url|price|lowprice|pricecurrency|pricetype|unitcode|image|brand|color|category|name|description|material|width|height|depth|weight)$/i
  const scoped = (el) => el.hasAttribute('itemscope') || el.hasAttribute('itemtype')
  // What a value belongs to; nothing when it is part of another value, as a brand's name in a brand.
  const hostOf = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (scoped(p)) return p
      if (p.hasAttribute('itemprop') && !/^(offers|url)$/.test(p.getAttribute('itemprop'))) return null
    }
    return null
  }
  // The text of a value as shown, already escaped: without what others wrote or someone fills in
  // there, what is hidden, and a price struck through.
  const shownText = (el) => {
    const copy = copyOf(el)
    for (const n of Array.from(copy.querySelectorAll('del, s, strike, [hidden], [aria-hidden="true"]'))) n.remove()
    return bare(copy)
      .replace(/<[^<>]*>/g, ' ')
      .slice(0, 500)
  }
  // Nor a text that stands in such a part itself. A price or number there is still the product's.
  const unshown = (prop, el) =>
    !/^(price|lowprice|pricecurrency|gtin\d*|ean|sku|mpn)$/i.test(prop) &&
    (el.closest('[hidden], [aria-hidden="true"], nav, footer, aside, dialog, [role="dialog"]') || inForeignPart(el))
  // An address tells products apart: the page's own goes along, of any other only that it is one.
  const others = []
  const ownAddress = (address) => {
    let u
    try {
      u = new URL(address, location.href)
    } catch {
      return null
    }
    const here = new URL(location.href)
    if (u.host + u.pathname === here.host + here.pathname && Array.from(u.searchParams).every(([k, v]) => here.searchParams.get(k) === v))
      return u.origin + u.pathname + u.search
    if (!others.includes(u.href)) others.push(u.href)
    return `https://other.invalid/${others.indexOf(u.href)}`
  }
  const OFFER = '[itemtype$="schema.org/Offer"]:not([itemprop]), [itemtype$="schema.org/AggregateOffer"]:not([itemprop])'
  let values = 0
  const microdata = (scope) => {
    for (const el of scope.querySelectorAll(`[itemprop], ${OFFER}`)) {
      const prop = el.getAttribute('itemprop') || 'offers'
      if (/price$/i.test(prop) && el.closest('del, s, strike')) continue
      if (el.matches(PRODUCT) || hostOf(el) !== scope || el.closest(`${REVIEW}, ${fields}`) || values++ >= 500) continue
      // The name of the brand, the shop or an accessory inside the product is not the product's.
      if (scoped(el) && /^(offers|pricespecification)$/i.test(prop)) {
        if (!add(`<div itemprop="${esc(prop)}" itemscope itemtype="${esc((el.getAttribute('itemtype') || '').slice(0, 200))}">`)) continue
        // Prices of a kind of their own – per litre, for members – say so by these.
        for (const kind of ['referenceQuantity', 'validForMemberTier'])
          if (el.querySelector(`[itemprop="${kind}"]`)) add(`<meta itemprop="${kind}" content="1">`)
        microdata(el)
        parts.push('</div>')
        continue
      }
      if (!read.test(prop)) continue
      const picture = prop.toLowerCase() === 'image'
      const inner = scoped(el) ? Array.from(el.querySelectorAll(picture ? '[itemprop="url"], [itemprop="contentUrl"]' : '[itemprop="name"]')) : []
      const value = inner.find((p) => !p.closest(REVIEW)) || el
      if (value.closest(fields)) continue
      let content = value.getAttribute('content') ?? (/^(url|pricetype|image)$/i.test(prop) ? value.getAttribute('href') : null)
      if (/^url$/i.test(prop)) {
        content = content && ownAddress(content)
        if (!content) continue
      }
      // A value written for machines is enough; the text around it stays on the page.
      if (content !== null) add(`<meta itemprop="${esc(prop)}" content="${esc(content.slice(0, 2000))}">`)
      else if (!picture && !unshown(prop, value)) add(`<span itemprop="${esc(prop)}">${shownText(value)}</span>`)
    }
  }

  // The text as shown, a line per block, without the parcels a product comes in ("Packstück 1",
  // "Höhe: 10 cm"): withoutParcels in page-facts.ts, by the same rule.
  const parcelHeading =
    /^((packstück|paket|karton|kollo|package|parcel|box(?= ?\d{1,2} ?\(?(of|von|\/))) ?((nr|no)\.? ?|# ?)?\d{1,2}|\d{1,2}\. ?(packstück|paket|karton|kollo|package|parcel))( ?\(?(von|of|\/) ?\d{1,2}\)?)? ?(:.*)?$/i
  const measureName = /^(länge|breite|höhe|hoehe|tiefe|gewicht|volumen|length|width|height|depth|weight|volume):?$/i
  const label =
    /^[\s•·*✔✓–-]{0,5}((gesamt|außen|aussen|artikel|produkt|stell|netto|product|overall|net)[- ]?)?(breite|höhe|hoehe|tiefe(\/ausladung)?|gewicht|width|height|depth|weight|maße|masse|abmessung(en)?|größe|groesse|size|dimensions|format|material|farbe|colou?r)( ?\([^()]{0,30}\))?\s{0,3}(:|(([bhtwdl] ?[x×*/] ?){1,2}[bhtwdl] ?:? ?)?(ca\.? ?)?([bhtwdl] ?:? ?)?\d)/i
  const notTheProduct = /verpackung|packag|packst|paket|karton|display|bildschirm|screen|sitz/i
  // Where rows stand as spans side by side, the end of one before the next: NEXT_ROW in page-facts.ts.
  const nextRow =
    /<\/span>(?<=:[^<>]{0,80}[^<>;:\s] ?<\/span>) ?(?=<span\b[^<>]{0,1000}> ?(?:<(?:b|strong)> ?[^<>]{0,20}(?:pack|paket|karton)|\p{L}[^<>:\d]{2,40}:))|<\/span>(?<=[^<>;:\s] ?<\/span>) ?(?=<span\b[^<>]{0,1000}> ?<span\b[^<>]{0,1000}> ?\p{L}[^<>:\d]{2,40}:)/giu
  // Only in a block that starts with a label, and never from a parcel on: rowsOf in page-facts.ts.
  const endsOwnRows = (row) =>
    /verpackung|packag|packst|paket|karton|zubehör|accessor/i.test(row) || (notTheProduct.test(row) && !/\d/.test(row) && !/^[^:]{1,40}: ?\S/.test(row))
  const rowsOf = (block) => {
    const rows = block.split('\u0001').map((row) =>
      row
        .replace(/\u00ad/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    const parcel = rows.length > 1 && label.test(rows[0]) ? rows.findIndex(endsOwnRows) : 0
    return parcel < 0 ? rows : [...rows.slice(0, parcel), rows.slice(parcel).join(' ').trim()]
  }
  const shownLines = (copy) => {
    let parcel = false
    return bare(copy)
      .replace(/\s+/g, ' ')
      .replace(nextRow, '\u0001')
      .replace(/<\/?(br|p|li|ul|ol|div|tr|table|dt|dd|dl|h[1-6]|section|article)(?![a-z0-9])[^<>]*>/gi, '\n')
      .replace(/<[^<>]*>|&nbsp;/g, ' ')
      .split('\n')
      .flatMap(rowsOf)
      .filter((line) => {
        if (!line) return false
        const short = line.length <= 60
        if (short && parcelHeading.test(line)) parcel = true
        else if (!parcel) return true
        else if (!short || !(/\d/.test(line) || measureName.test(line))) {
          parcel = short && /^[^:]{1,40}: ?\S/.test(line)
          return true
        }
        return false
      })
  }

  // Dimensions named in the product's running text. Whole words in the text as shown: "Sitzhöhe"
  // is not the height, and scripts do not count.
  const dimensions = /\b(gesamt)?(breite|höhe|hoehe|tiefe|gewicht)\s*(von|:|beträgt|betraegt)?\s*(ca\.?\s*)?\d+([.,]\d+)?\s*(mm|cm|m|kg|g)\b(\s*[-–])?/gi
  const named = (copy) => {
    const text = shownLines(copy).join(' ')
    for (const found of (text.match(dimensions) || []).slice(0, 20)) add(`<p>${found}</p>`)
  }

  // Size, weight, material and colour written as lines of text (labelledSpecs in page-facts.ts):
  // only a label followed by a colon or a number, so that "Breite Straße" stays where it is.
  const skip = 'header, nav, footer, aside, dialog, [role="dialog"], input, textarea, select, [contenteditable]'
  // Nor what others wrote, what else is for sale and the carton (ELSEWHERE_NAME in page-facts.ts).
  const elsewhere =
    /(^|\s)(woocommerce-|product-)?(reviews?|author|related|recommend|upsell|cross-?sell|bewertung)|(^|\s)((?!(has|with|without|no|show|hide|and|und)-)[a-z]{1,20}-){1,3}reviews(?=\s|$)|(^|\s)((?!(has|with|without|no|show|hide|and|und)-)[a-z]{1,20}-){0,3}(packaging|verpackung)(?=\s|$)/i
  const foreignPart = (n) => ['class', 'id', 'itemprop'].some((a) => elsewhere.test(n.getAttribute(a) || ''))
  const inForeignPart = (el) => {
    for (let p = el; p && p !== d.body && p !== d.documentElement; p = p.parentElement) if (foreignPart(p)) return true
    return false
  }
  const lines = (copy) => {
    const found = []
    const seen = new Set()
    let foreign = false
    for (const line of shownLines(copy)) {
      if (found.length >= 40) break
      if (line.length <= 200 && label.test(line)) {
        const key = `${foreign} ${line}`
        if (!seen.has(key)) found.push(line)
        seen.add(key)
        continue
      }
      // What follows a heading such as "Verpackung" is not the product's. Only that it does is
      // said, in our words: the page's own line stays here.
      const heading = line.length <= 60 && !/\d/.test(line) && notTheProduct.test(line)
      if (heading || foreign) found.push(heading ? 'Verpackung' : '–')
      foreign = heading
    }
    // Already escaped: this is the text as innerHTML wrote it.
    for (const line of found) add(`<p>${line}</p>`)
  }

  // Each product with what stands in it, one inside another as on the page; then the rest of the page.
  const copyOf = (el) => {
    const copy = inert.importNode(el === d.documentElement ? d.body : el, true)
    for (const n of Array.from(copy.querySelectorAll(`${PRODUCT}, ${skip}`))) n.remove()
    for (const n of Array.from(copy.querySelectorAll('[class], [id], [itemprop]')))
      if (foreignPart(n)) {
        // Of the carton its heading stays, in our words, for the measures that may stand behind the part.
        const carton = ['class', 'id', 'itemprop'].some((a) => /(packaging|verpackung)(\s|$)/i.test(n.getAttribute(a) || ''))
        const heading = inert.createElement('p')
        heading.textContent = 'Verpackung'
        if (carton) n.replaceWith(heading)
        else n.remove()
      }
    return copy
  }
  const write = (scope) => {
    const prop = scope.getAttribute('itemprop')
    if (!add(`<div${prop ? ` itemprop="${esc(prop)}"` : ''} itemscope itemtype="${esc(scope.getAttribute('itemtype'))}">`)) return
    if (Array.from(scope.querySelectorAll('h1')).some((h) => ownerOf(h) === scope)) add('<h1></h1>')
    microdata(scope)
    sheets(scope)
    if (!outside(scope) && !inForeignPart(scope)) {
      const copy = copyOf(scope)
      named(copy)
      lines(copy)
    }
    for (const inner of products) if (ownerOf(inner.parentElement) === scope) write(inner)
    // Always closed, however little room is left: what follows is not this product's.
    parts.push('</div>')
  }
  for (const scope of products) if (!ownerOf(scope.parentElement)) write(scope)
  sheets(null)
  if (!ownerOf(d.body)) lines(copyOf(d.body))

  const url = `${target}#page=${encodeURIComponent(JSON.stringify({ v: 2, url: location.href, title: d.title.slice(0, 300), html: parts.join('\n') }))}`
  if (!window.open(url, '_blank')) location.href = url
})()
