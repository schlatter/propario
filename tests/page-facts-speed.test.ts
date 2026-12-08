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
      extractProductFacts(html)
      // Well under a second here; generous for a loaded CI machine.
      expect(performance.now() - start).toBeLessThan(5000)
    },
    120_000,
  )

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
