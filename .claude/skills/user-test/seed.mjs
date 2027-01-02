// What somebody has after a year with Propario, all invented: a sofa with 42 candidates, shared
// with Grace and half decided, a few smaller comparisons, and what was bought. Dates count back
// from today, so deadlines are open or over as named here.
import { makeProduct, makeProject, makeProperty, makeRequirement } from '../../../src/db/factories.ts'
import { shiftDate, todayIso } from '../../../src/domain/values.ts'

const day = (n) => shiftDate(todayIso(), { days: -n })
const at = (n) => `${day(n)}T18:00:00.000Z`

/** A comparison; `fields` and `reqs` by a short name, so values and checks can name them. */
function comparison({ fields = {}, reqs = [], products = [], started, changed, ...p }) {
  const project = makeProject({ createdAt: at(started), updatedAt: at(changed), ...p })
  const defs = Object.fromEntries(Object.entries(fields).map(([key, f], order) => [key, makeProperty(project.id, { order, ...f })]))
  const requirements = reqs.map(({ field, op, value, ...r }, order) =>
    makeRequirement(project.id, { order, ...r, condition: field ? { target: { kind: 'property', propertyId: defs[field].id }, op, value } : null }),
  )
  const records = products.map(({ values = {}, purchase, ...x }, order) => {
    const r = makeProduct(project.id, {
      order,
      createdAt: at(started),
      updatedAt: at(changed),
      foundBy: order % 3 ? 'Ada' : 'Grace',
      ...x,
      values: Object.fromEntries(Object.entries(values).map(([key, v]) => [defs[key].id, v])),
    })
    if (purchase) r.purchase = { ...r.purchase, ...purchase }
    return r
  })
  const bought = records.find((r) => r.purchase.status !== 'none')
  if (bought && ['decided', 'purchased'].includes(project.status)) project.decisionProductId = bought.id
  return { project, properties: Object.values(defs), requirements, products: records }
}

const creates = (c) => [
  { op: 'create', kind: 'projects', record: c.project },
  ...c.properties.map((record) => ({ op: 'create', kind: 'properties', record })),
  ...c.requirements.map((record) => ({ op: 'create', kind: 'requirements', record })),
  ...c.products.map((record) => ({ op: 'create', kind: 'products', record })),
]

const BRANDS = ['Nordhaus', 'Lund & Co', 'Fjell', 'Haller', 'Studio Verde', 'Polstermanufaktur Ahrens']
// Every model once: two of the same name would only test the seed. One has a title as shops write them.
const MODELS = [
  ...[
    'Arvika',
    'Bo',
    'Kanto',
    'Mira',
    'Linea',
    'Tove',
    'Sund',
    'Alva',
    'Birk',
    'Corso',
    'Dal',
    'Elin',
    'Fara',
    'Gro',
    'Hedda',
    'Ivo',
    'Jasper',
    'Kaja',
    'Lysa',
    'Milo',
    'Komfort 3-Sitzer Sofa mit Schlaffunktion und Bettkasten, abnehmbarer Bezug, Cord, 224 cm breit, für Wohnzimmer und Gästezimmer, inklusive zwei Kissen, Dunkelgrün',
  ],
  ...[
    'Odin',
    'Pelle',
    'Runa',
    'Siri',
    'Tjark',
    'Ulva',
    'Vega',
    'Wanja',
    'Yrsa',
    'Zita',
    'Ask',
    'Brage',
    'Cilla',
    'Dina',
    'Espen',
    'Freja',
    'Gustav',
    'Hanko',
    'Inga',
    'Jonte',
  ],
  'Solvik',
]
const SHOPS = ['Wohnwerk', 'Holzladen', 'Möbelhaus Brandt', 'Sofa & Söhne']
const COLOURS = ['Grau', 'Petrol', 'Beige', 'Senfgelb', 'Dunkelgrün', 'Anthrazit']

/** 42 sofas: about half ruled out by Ada, some values unknown, prices between a few days and three months old. */
function sofas(ada) {
  const products = Array.from({ length: 42 }, (_, i) => {
    const brand = BRANDS[i % BRANDS.length]
    const width = 188 + ((i * 17) % 75)
    const excluded = i % 5 === 1 || i % 7 === 3
    const price = 690 + ((i * 137) % 1300)
    return {
      brand,
      model: MODELS[i],
      productType: i % 4 ? '3-Sitzer' : 'Ecksofa',
      price,
      priceDate: day(3 + ((i * 11) % 90)),
      retailer: SHOPS[i % SHOPS.length],
      url: `https://shop.example/sofa-${i + 1}`,
      variant: COLOURS[i % COLOURS.length],
      candidate: excluded ? 'excluded' : i % 3 ? 'checked' : 'open',
      exclusionCategory: excluded ? (i % 2 ? 'looks' : 'size') : '',
      exclusionReason: excluded && i % 2 === 0 ? 'Passt nicht an die Wand' : '',
      votes: i % 6 === 5 ? {} : { [ada]: excluded ? 'dislike' : ['like', 'like', 'neutral', 'like'][i % 4] },
      favorites: i === 12 ? { [ada]: true } : {},
      pros: i % 8 === 0 ? 'Sitzt sich gut, im Laden probiert' : '',
      cons: i % 9 === 4 ? 'Lange Lieferzeit' : '',
      values: {
        width,
        depth: 84 + ((i * 7) % 26),
        height: 72 + ((i * 5) % 20),
        seat: 42 + (i % 6),
        ...(i % 6 === 4 ? {} : { washable: i % 3 !== 1 }),
        cover: ['Cord', 'Webstoff', 'Leder', 'Bouclé'][i % 4],
        weeks: 2 + ((i * 3) % 14),
      },
    }
  })
  return comparison({
    name: 'Sofa fürs Wohnzimmer',
    category: 'Möbel',
    status: 'comparing',
    description: 'Das alte Sofa ist durchgesessen. Platz für drei, der Bezug muss in die Wäsche können (Kater!). Die Wand ist 245 cm breit.',
    notes: 'Altes Sofa: 210 × 90 cm.\nGrace mag kein Leder.\nProbesitzen: Möbelhaus Brandt, samstags bis 18 Uhr.',
    budget: 1500,
    started: 110,
    changed: 9,
    fields: {
      width: { name: 'Breite', type: 'number', unit: 'cm' },
      depth: { name: 'Tiefe', type: 'number', unit: 'cm', better: 'lower' },
      height: { name: 'Höhe', type: 'number', unit: 'cm' },
      seat: { name: 'Sitzhöhe', type: 'number', unit: 'cm' },
      washable: { name: 'Bezug abnehmbar', type: 'boolean' },
      cover: { name: 'Bezug', type: 'select', options: ['Cord', 'Webstoff', 'Leder', 'Bouclé'] },
      weeks: { name: 'Lieferzeit', type: 'number', unit: 'Wochen', better: 'lower' },
    },
    // The priorities of earlier versions are still in comparisons this old.
    reqs: [
      { label: 'Passt an die Wand', category: 'Maße', priority: 'must', field: 'width', op: 'lte', value: 245 },
      { label: 'Bezug waschbar', category: 'Alltag', priority: 'must', field: 'washable', op: 'isTrue' },
      { label: 'Bequeme Sitzhöhe', category: 'Komfort', priority: 'important', field: 'seat', op: 'gte', value: 44 },
      { label: 'Schnell da', category: 'Kauf', priority: 'wish', field: 'weeks', op: 'lte', value: 8 },
      { label: 'Leder', category: 'Alltag', priority: 'avoid', field: 'cover', op: 'eq', value: 'Leder' },
      { label: 'Gute Beratung', category: 'Kauf', priority: 'info' },
    ],
    products,
  })
}

const lamps = () =>
  comparison({
    name: 'Stehlampe Leseecke',
    category: 'Möbel',
    status: 'comparing',
    description: 'Helles Licht zum Lesen, dimmbar, soll neben den Sessel passen.',
    budget: 180,
    started: 40,
    changed: 21,
    fields: {
      height: { name: 'Höhe', type: 'number', unit: 'cm' },
      dim: { name: 'Dimmbar', type: 'boolean' },
      lumen: { name: 'Helligkeit', type: 'number', unit: 'lm', better: 'higher' },
    },
    reqs: [{ label: 'Dimmbar', priority: 'must', field: 'dim', op: 'isTrue' }],
    products: ['Lumo', 'Halo', 'Stork', 'Pila', 'Nox', 'Brise'].map((model, i) => ({
      brand: i % 2 ? 'Lichtwerk' : 'Glim',
      model,
      productType: 'Stehlampe',
      price: 79 + i * 24,
      priceDate: day(21 + i),
      retailer: 'Lichthaus',
      values: { height: 140 + i * 6, dim: i !== 2, lumen: 600 + i * 150 },
    })),
  })

/** Something bought, with the runner-up it was compared with. */
const bought = (name, category, [brand, model, price, retailer], [brand2, model2, price2], ago, purchase = {}, status = 'purchased') =>
  comparison({
    name,
    category,
    status,
    budget: Math.ceil((price * 1.1) / 50) * 50,
    started: ago + 25,
    changed: ago,
    products: [
      {
        brand,
        model,
        price,
        retailer,
        priceDate: day(ago),
        candidate: 'checked',
        favorite: true,
        purchase: {
          status: 'purchased',
          date: day(ago),
          price,
          retailer,
          warrantyUntil: shiftDate(day(ago), { years: 2 }),
          returnUntil: day(ago - 14),
          ...purchase,
        },
      },
      { brand: brand2, model: model2, price: price2, retailer, priceDate: day(ago + 5), candidate: 'checked' },
    ],
  })

const smaller = () => [
  bought('Waschmaschine', 'Haushalt', ['Brandstedt', 'WM 814', 649, 'Elektro Kranz'], ['Ostra', 'Pure 8', 579], 340, { note: 'Rechnung im Ordner „Haus“.' }),
  bought('Staubsauger', 'Haushalt', ['Tornado', 'S 300', 189, 'Elektro Kranz'], ['Wirbel', 'Eco', 149], 290),
  bought('Esstisch', 'Möbel', ['Holzfreund', 'Alma 180', 890, 'Holzladen'], ['Nordhaus', 'Birk', 740], 205),
  bought('Kaffeemaschine', 'Küche', ['Crema', 'Uno', 429, 'Kaffeekontor'], ['Barista', 'One', 515], 130),
  bought('Kopfhörer', 'Technik', ['Sonora', 'Aura 4', 189, 'Klangraum'], ['Kestrel', 'Q35', 149], 12, { receivedOn: day(9), returnUntil: day(-5) }),
  bought(
    'Neuer Laptop',
    'Technik',
    ['Kilo', 'Book 14', 1190, 'Technikhaus'],
    ['Argon', 'Air 13', 1090],
    6,
    { status: 'ordered', returnUntil: '', warrantyUntil: '' },
    'decided',
  ),
  comparison({ name: 'Drucker', category: 'Technik', status: 'archived', started: 300, changed: 280, products: [{ brand: 'Papyr', model: 'L2', price: 129 }] }),
  comparison({
    name: 'Koffer für den Sommer',
    category: 'Reise',
    status: 'research',
    description: 'Für zwei Wochen, leicht, vier Rollen.',
    started: 30,
    changed: 30,
    products: [{ brand: 'Globus', model: 'Light 75', price: 159, url: 'https://shop.example/koffer-1' }, { url: 'https://shop.example/koffer-2' }],
  }),
]

/** Grace's own comparison, which Ada may only look at. */
const mattress = () =>
  comparison({
    name: 'Matratze Gästezimmer',
    category: 'Möbel',
    status: 'comparing',
    budget: 400,
    started: 20,
    changed: 15,
    products: ['Ruhe 1', 'Ruhe 2', 'Wolke'].map((model, i) => ({ brand: 'Schlafgut', model, price: 249 + i * 80, priceDate: day(15), retailer: 'Bettenhaus' })),
  })

/** A simple drawing per product, uploaded like a pasted picture. */
async function pictures(person, c, every) {
  for (const [i, p] of c.products.entries()) {
    if (i % every === every - 1) continue
    p.image = await person.page.evaluate(
      async ([project, i]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 600 })
        const g = canvas.getContext('2d')
        g.fillStyle = '#fff'
        g.fillRect(0, 0, 800, 600)
        g.fillStyle = `hsl(${(i * 47) % 360} 30% ${35 + ((i * 9) % 35)}%)`
        const w = 480 + ((i * 31) % 200)
        const x = (800 - w) / 2
        for (const [dx, y, bw, bh] of [
          [0, 190, w, 190],
          [-30, 260, 60, 170],
          [w - 30, 260, 60, 170],
          [0, 340, w, 90],
        ]) {
          g.beginPath()
          g.roundRect(x + dx, y, bw, bh, 24)
          g.fill()
          g.strokeStyle = '#0003'
          g.stroke()
        }
        const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'))
        const res = await fetch(`/api/images?project=${project}`, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob })
        if (!res.ok) throw new Error(`picture: ${res.status} ${await res.text()}`)
        return (await res.json()).path
      },
      [c.project.id, i],
    )
  }
}

/** Fills the instance: `ada` and `grace` as made in serve.mjs (page, call, id). */
export async function longTime(ada, grace) {
  const sofa = sofas(ada.id)
  const all = [sofa, lamps(), ...smaller()]
  for (const c of all) {
    await ada.call('/api/changes', { changes: creates({ ...c, properties: [], requirements: [], products: [] }) })
    if (c === sofa) await pictures(ada, c, 6)
    const rest = creates(c).slice(1)
    if (rest.length) await ada.call('/api/changes', { changes: rest })
  }
  await ada.call(`/api/projects/${sofa.project.id}/members`, { userId: grace.id, role: 'editor' }, 'PUT')
  // Grace's verdicts come from her: nobody can judge for somebody else.
  const votes = sofa.products.flatMap((p, i) =>
    i % 4 === 3
      ? []
      : [
          {
            op: 'patch',
            kind: 'products',
            id: p.id,
            projectId: sofa.project.id,
            patch: { votes: { [grace.id]: i % 4 === 2 || i % 7 === 0 ? 'dislike' : 'like' } },
          },
        ],
  )
  await grace.call('/api/changes', { changes: votes })
  const hers = mattress()
  await grace.call('/api/changes', { changes: creates(hers) })
  await grace.call(`/api/projects/${hers.project.id}/members`, { userId: ada.id, role: 'viewer' }, 'PUT')
}
