import { describe, expect, it } from 'vitest'
import { extractImageCandidates, extractProductFacts } from '../src/shared/page-facts'

/** The server reads shop pages of up to 4 MB: a crafted one must not keep it busy. */
describe('reading a large, hostile page', () => {
  const MB4 = 4 * 1024 * 1024
  const full = (unit: string, head = '') => head + unit.repeat(Math.floor((MB4 - head.length) / unit.length))
  /** As many numbered pieces as fit into a page. */
  const numbered = (piece: (i: number) => string, head = '', tail = '') => {
    const parts: string[] = []
    for (let i = 0, size = head.length + tail.length; size < MB4; i++) size += parts[parts.push(piece(i)) - 1].length
    return head + parts.join('') + tail
  }
  const product = '<div itemtype="https://schema.org/Product">'
  const sku = '<script type="application/ld+json">{"@type":"Product","sku":"1"}</script>'

  it.each([
    ['rows never closed', full('<tr>')],
    ['cells never closed', full(`<tr>${'<td>'.repeat(4_900)}</tr>`)],
    ['list items never closed', full(`<dt></dt><dd>${'<li>'.repeat(4_900)}</dd>`)],
    ['terms never closed', full('<dt>')],
    ['scripts never closed', full('<script type=application/ld+json>')],
    ['page state never closed', full('<script>window.__PRELOADED_STATE__=', sku)],
    ['meta tags never closed', full('<meta ')],
    ['link tags never closed', full('<link ')],
    ['one long attribute name per tag', full(`<meta ${'a'.repeat(4_990)}>`)],
    ['many terms before one definition', full(`${'<dt></dt><dd>'.repeat(1_500)}</dd>`)],
    ['unclosed tags of many names with itemprop', numbered((i) => `<a${i} ${'itemprop="a" '.repeat(8)}`, product)],
    ['one title tag naming itself over and over', full(`<span ${'id="productTitle"'.repeat(290)}`)],
    [
      'thousands of dimensions in a description',
      numbered((i) => `Breite ${i} cm `, '<script type="application/ld+json">{"@type":"Product","description":"', '"}</script>'),
    ],
    [
      'thousands of features in the page state',
      numbered(
        (i) => `{"name":"n${i}","value":1},`,
        `${sku}<script>window.__PRELOADED_STATE__={"apolloState":{"GraphqlProductFeatureGroups:1":{"featureGroups":[{"features":[`,
        '{}]}]}}}</script>',
      ),
    ],
    ['router state never closed', full('<script>window.__staticRouterHydrationData=JSON.parse(', sku)],
    [
      'a data sheet with endless lines and values',
      `${sku}<script>window.__staticRouterHydrationData=JSON.parse(${JSON.stringify(
        JSON.stringify({
          loaderData: {
            a: {
              articleInfo: {
                article: { articleNo: '1', productSpecifications: [{ values: Array(40_000).fill({ label: 'a', values: Array(20).fill('b') }) }] },
              },
            },
          },
        }),
      )})</script>`,
    ],
    ['spans side by side', full('</span><span ')],
    ['spans with a long label', full(`a</span><span><span>${'a'.repeat(40)}`)],
    ['spans with long attributes', full(`: a</span><span ${'x'.repeat(990)}`)],
    ['sizes announced over and over', full('Maße: ')],
    [
      'thousands of pictures with an address of their own',
      `<script type="application/ld+json">${JSON.stringify({ '@graph': Array.from({ length: 60_000 }, (_, i) => ({ '@type': 'ImageObject', '@id': `${i}`, url: `/${i}.jpg` })) })}</script>`,
    ],
    ['parcels without end', full('<p>Packstück 1</p><p>Länge: 1 cm</p>')],
    ['list rows never closed', full(`<li><span class="${'x-name '.repeat(100)}">a</span>`)],
    ['class names of endless parts', full(`<div class="${'a-'.repeat(2_000)}x">`)],
    ['products never closed', full('<div itemscope itemtype="https://schema.org/Product"><h1>')],
    ['brands within brands', full('<b itemscope itemprop="brand">', product)],
    ['comments and scripts never closed', full('<!--<script>')],
    [
      'thousands of products',
      `<script type="application/ld+json">${JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ '@type': 'Product', name: `Regal ${i}`, url: '/p' })))}</script>`,
    ],
    ...[4_000, 30].map((n): [string, string] => [
      `products with names of ${n} words`,
      `<script type="application/ld+json">${JSON.stringify(
        Array.from({ length: 200 }, (_, i) => ({
          '@type': 'Product',
          name: 'Cleo '.repeat(n) + i,
          offers: Array.from({ length: 50 }, (_, j) => ({ url: `/${i}/${j}` })),
        })),
      )}</script>`,
    ]),
    ...['brand', 'color'].map((key): [string, string] => [
      `products with a long ${key}`,
      `<script type="application/ld+json">${JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ '@type': 'Product', name: `Chair ${i}`, [key]: 'Cleo '.repeat(4_000) + i })))}</script>`,
    ]),
    ['one endless tag name', `<${'a'.repeat(MB4 - 1)}`],
    ['closing tags never closed', full('</a')],
    ['parts closed out of order', ['<a itemscope>', '<b itemscope>', '</a>', '</b>'].map((t, i) => (i === 2 ? t : t.repeat(130_000))).join('')],
    [
      'addresses with endless slashes',
      `<script type="application/ld+json">${JSON.stringify(
        Array.from({ length: 40 }, () => ({ '@type': 'Product', offers: Array.from({ length: 50 }, (_, j) => ({ url: `/p${'/'.repeat(1_950)}x${j}` })) })),
      )}</script>`,
    ],
    [
      'groups of variants with many offers',
      `<script type="application/ld+json">${JSON.stringify(
        Array(200).fill({ '@type': 'ProductGroup', hasVariant: Array(24).fill({ '@type': 'Product', offers: Array(50).fill({ url: '?a' }) }) }),
      )}</script>`,
    ],
    ['quotes never closed', full(`<a b="${'c'.repeat(4_990)}<a b='`)],
    ['names within names', full('<b itemscope itemprop="name">', product)],
    [
      'an endless list of offers',
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', offers: Array(300_000).fill({ url: 'a' }) })}</script>`,
    ],
    [
      'one of two products with an endless list of pictures',
      `<script type="application/ld+json">${JSON.stringify([
        { '@type': 'Product', name: 'Cleo' },
        { '@type': 'Product', name: 'Cleo', image: Array(250_000).fill('/a.jpg') },
      ])}</script>`,
    ],
    [
      'thousands of variants',
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'ProductGroup', hasVariant: Array.from({ length: 100_000 }, (_, i) => ({ url: `/p?v=${i}` })) })}</script>`,
    ],
    ['thousands of pictures', numbered((i) => `"hiRes":"https:${i}" `)],
    [
      'many variants of a product with a long list as its SKU',
      `<script type="application/ld+json">${JSON.stringify({ '@type': 'ProductGroup', sku: Array(1_000_000).fill(1), hasVariant: Array(200_000).fill({ sku: 1 }) })}</script>`,
    ],
    [
      'one long feature pointed to over and over',
      `${sku}<script>window.__PRELOADED_STATE__=${JSON.stringify({
        apolloState: {
          'GraphqlProductFeatureGroups:1': { featureGroups: [{ features: Array(120_000).fill({ __ref: 'x' }) }] },
          x: { name: `${' '.repeat(2_000_000)}a`, value: 1 },
        },
      })}</script>`,
    ],
  ])(
    'takes no long time over %s',
    (_, html) => {
      const start = performance.now()
      // A redirect can leave a long address to resolve every picture against.
      extractImageCandidates(html, `https://shop.example/${'x'.repeat(15_000)}`)
      extractProductFacts(html, { url: `https://shop.example/p${'/'.repeat(1_900)}` })
      // Well under a second here; generous for a loaded CI machine.
      expect(performance.now() - start).toBeLessThan(5000)
    },
    120_000,
  )

  it('does not take a long string in the page state apart', () => {
    const state = JSON.stringify(JSON.stringify({ loaderData: 'a'.repeat(MB4) }))
    const html = `${sku}<script>window.__staticRouterHydrationData=JSON.parse(${state})</script>`
    const start = performance.now()
    extractProductFacts(html)
    // About 10 ms; more than a second and half a gigabyte when every character became a value.
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('still reads rows, terms and lists of a data sheet', () => {
    const html =
      '<table><tr><th>Breite</th><td>40 cm</td></tr>' +
      '<tr><td>Maße</td><td><ul><li>H 90 cm</li><li>Tiefe: 30 cm</li></ul></td></tr></table>' +
      '<dl><dt>Gewicht</dt> <dd>9 kg</dd></dl>' +
      '<meta <meta property="og:title" content="Regal Cleo">'
    const facts = extractProductFacts(html)
    expect(facts.name).toBe('Regal Cleo')
    expect(facts.specs?.map((s) => `${s.name}=${s.value}`)).toEqual(['Breite=40 cm', 'Maße=H 90 cm', 'Tiefe=30 cm', 'Gewicht=9 kg'])
  })

  it('reads a definition once, whatever terms stand inside it', () => {
    const specs = (html: string) => extractProductFacts(html).specs?.map((s) => `${s.name}=${s.value}`)
    expect(specs('<dl><dt>A</dt><dd>x<dt>B</dt><dd>y</dd></dl>')).toEqual(['A=x B y'])
    expect(specs('<dl><dt>A</dt><dd><dl><dt>B</dt><dd>1</dd></dl></dd></dl>')).toEqual(['A=B 1'])
  })

  it('still reads microdata and the shown title', () => {
    const facts = extractProductFacts(
      '<span id="productTitle" title="< 40 cm"> Regal Cleo </span>' +
        `${product}<div itemprop="brand"><span itemprop="name">Nordhaus</span></div><span data-itemprop="x" itemprop="color">Eiche</span></div>`,
    )
    expect(facts).toMatchObject({ name: 'Regal Cleo', brand: 'Nordhaus', color: 'Eiche' })
  })
})
