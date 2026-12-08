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
    if (size + s.length > MAX) return
    parts.push(s)
    size += s.length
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
  // Not the product: the site's own frame, side bars and pop-ups.
  const outside = (el) => el.closest('header, nav, footer, aside, dialog, [role="dialog"]')

  const wanted = /^(og:|product:|twitter:image|description$|brand$|category$|color$|mpn$|name$|image$|price|gtin)/i
  for (const m of all('meta[content]')) {
    const named = ['itemprop', 'property', 'name'].filter((a) => m.getAttribute(a))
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
  const fields = 'input, textarea, select, [contenteditable]'
  const filled = (el) => el.closest(fields) || el.querySelector(fields)
  let rows = 0
  for (const tr of all('tr')) {
    if (tr.cells.length !== 2 || outside(tr) || filled(tr) || rows++ >= 150) continue
    add(`<tr><td>${bare(tr.cells[0]).slice(0, 500)}</td><td>${bare(tr.cells[1]).slice(0, 2000)}</td></tr>`)
  }
  for (const dt of all('dt')) {
    const dd = dt.nextElementSibling
    if (!dd || dd.tagName !== 'DD' || outside(dt) || filled(dt) || filled(dd) || rows++ >= 300) continue
    add(`<dt>${bare(dt).slice(0, 500)}</dt><dd>${bare(dd).slice(0, 2000)}</dd>`)
  }

  // Microdata on visible elements, and dimensions named in the product's running text.
  const scope = d.querySelector('[itemtype$="schema.org/Product"]')
  if (scope) {
    add('<div itemtype="https://schema.org/Product">')
    const read = /^(gtin\d*|mpn|price|pricecurrency|brand|color|category|name|description)$/i
    const items = Array.from(scope.querySelectorAll('[itemprop]:not(meta)')).filter(
      (el) =>
        read.test(el.getAttribute('itemprop')) &&
        !el.closest('[itemprop="review"], [itemprop="reviews"], [itemprop="author"]') &&
        // The name of the brand, the shop or an accessory inside the product is not the product's.
        !(el.getAttribute('itemprop') === 'name' && el.parentElement.closest('[itemscope], [itemtype]') !== scope),
    )
    for (const el of items.slice(0, 100)) {
      const content = el.getAttribute('content')
      add(
        `<span itemprop="${esc(el.getAttribute('itemprop'))}"${content === null ? '' : ` content="${esc(content)}"`}>${esc(el.textContent.slice(0, 500))}</span>`,
      )
    }
    // Whole words in the text as shown: "Sitzhöhe" is not the height, and scripts do not count.
    const text = bare(scope)
      .replace(/<[^>]*>|&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
    const dimensions = /\b(gesamt)?(breite|höhe|hoehe|tiefe|gewicht)\s*(von|:|beträgt|betraegt)?\s*(ca\.?\s*)?\d+([.,]\d+)?\s*(mm|cm|m|kg|g)\b(\s*[-–])?/gi
    for (const found of (text.match(dimensions) || []).slice(0, 20)) add(`<p>${found}</p>`)
    add('</div>')
  }

  // Size, weight, material and colour written as lines of text (labelledSpecs in page-facts.ts):
  // only a label followed by a colon or a number, so that "Breite Straße" stays where it is.
  const body = inert.importNode(d.body, true)
  const skip = 'header, nav, footer, aside, dialog, [role="dialog"], input, textarea, select, [contenteditable]'
  for (const n of Array.from(body.querySelectorAll(skip))) n.remove()
  // Nor what others wrote and what else is for sale (ELSEWHERE_NAME in page-facts.ts).
  const elsewhere = /(^|\s)(woocommerce-|product-)?(reviews?|author|related|recommend|upsell|cross-?sell|bewertung)/i
  for (const n of Array.from(body.querySelectorAll('[class], [id], [itemprop]')))
    if (['class', 'id', 'itemprop'].some((a) => elsewhere.test(n.getAttribute(a) || ''))) n.remove()
  const label =
    /^[\s•·*✔✓–-]{0,5}((gesamt|außen|aussen|artikel|produkt|netto|product|overall|net)[- ]?)?(breite|höhe|hoehe|tiefe|gewicht|width|height|depth|weight|maße|masse|abmessung(en)?|größe|groesse|size|dimensions|format|material|farbe|colou?r)( ?\([^()]{0,30}\))?\s{0,3}(:|(ca\.? ?)?([bhtwdl] ?:? ?)?\d)/i
  const found = []
  const seen = new Set()
  let foreign = false
  for (const raw of bare(body)
    .replace(/\s+/g, ' ')
    .replace(/<\/?(br|p|li|ul|ol|div|tr|table|dt|dd|dl|h[1-6]|section|article)(?![a-z0-9])[^<>]*>/gi, '\n')
    .replace(/<[^<>]*>|&nbsp;/g, ' ')
    .split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line || found.length >= 40) continue
    if (line.length <= 200 && label.test(line)) {
      const key = `${foreign} ${line}`
      if (!seen.has(key)) found.push(line)
      seen.add(key)
      continue
    }
    // What follows a heading such as "Verpackung" is not the product's. Only that it does is
    // said, in our words: the page's own line stays here.
    const heading = line.length <= 60 && !/\d/.test(line) && /verpackung|packag|paket|karton|display|bildschirm|screen|sitz/i.test(line)
    if (heading || foreign) found.push(heading ? 'Verpackung' : '–')
    foreign = heading
  }
  // Already escaped: this is the text as innerHTML wrote it.
  for (const line of found) add(`<p>${line}</p>`)

  const url = `${target}#page=${encodeURIComponent(JSON.stringify({ url: location.href, title: d.title.slice(0, 300), html: parts.join('\n') }))}`
  if (!window.open(url, '_blank')) location.href = url
})()
