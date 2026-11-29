/**
 * Checks the export for Homebox against a real Homebox: imports test-results/homebox.csv (what
 * src/export/homebox.ts writes for invented products; `npx vitest run tests/homebox-export.test.ts`
 * writes it) twice
 * and reads the items back – fields, archived, custom fields, and no duplicates on the second
 * import (`HB.import_ref` updates).
 *
 *   HOMEBOX_EMAIL=… HOMEBOX_PASSWORD=… node --disable-warning=ExperimentalWarning scripts/check-homebox.ts http://localhost:7745
 *
 * Use a throwaway Homebox or account: the invented items stay there. With HOMEBOX_REGISTER=1 the
 * account is created first (Homebox allows registration by default).
 */
import fs from 'node:fs'

const base = (process.argv[2] ?? '').replace(/\/$/, '')
const email = process.env.HOMEBOX_EMAIL ?? ''
const password = process.env.HOMEBOX_PASSWORD ?? ''
if (!base || !email || !password) {
  console.error('Usage: HOMEBOX_EMAIL=… HOMEBOX_PASSWORD=… node scripts/check-homebox.ts <homebox url>')
  process.exit(2)
}
const api = `${base}/api/v1`
const csv = fs.readFileSync(new URL('../test-results/homebox.csv', import.meta.url))

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(`${api}${path}`, init)
  if (!res.ok) throw new Error(`${init.method ?? 'GET'} ${path}: ${res.status} ${await res.text()}`)
  return res
}
const json = { 'content-type': 'application/json' }

if (process.env.HOMEBOX_REGISTER === '1')
  await call('/users/register', { method: 'POST', headers: json, body: JSON.stringify({ name: 'Propario check', email, password }) })
const { token } = (await (await call('/users/login', { method: 'POST', headers: json, body: JSON.stringify({ username: email, password }) })).json()) as {
  token: string
}
const auth = { authorization: token }
const status = (await (await call('/status')).json()) as { build: { version: string; commit: string } }
console.log(`Homebox ${status.build.version} (${status.build.commit})`)

const importCsv = async () => {
  const form = new FormData()
  form.append('csv', new Blob([csv], { type: 'text/csv' }), 'homebox.csv')
  await call('/entities/import', { method: 'POST', headers: auth, body: form })
}

interface Item {
  id: string
  name: string
  manufacturer: string
  modelNumber: string
  purchaseFrom: string
  purchaseDate: string
  purchasePrice: number
  warrantyExpires: string
  archived: boolean
  notes: string
  tags?: { name: string }[]
  fields?: { name: string; textValue: string }[]
}
const ours = async () => {
  const list = (await (await call('/entities?pageSize=500&includeArchived=true', { headers: auth })).json()) as { items: { id: string }[] }
  const items = await Promise.all(list.items.map(async (i) => (await (await call(`/entities/${i.id}`, { headers: auth })).json()) as Item))
  return items.filter((i) => i.fields?.some((f) => f.name === 'Propario' && f.textValue.startsWith('https://propario.example/')))
}

const failures: string[] = []
const expect = (what: string, ok: boolean) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

await importCsv()
await importCsv()
const items = await ours()
const flex = items.find((i) => i.name === 'Gripa Flex 3')
const octo = items.find((i) => i.name === 'Octo Two')
const field = (i: Item | undefined, name: string) => i?.fields?.find((f) => f.name === name)?.textValue
expect('two items, also after importing again', items.length === 2)
expect('name, maker and model number', flex?.manufacturer === 'Gripa' && flex.modelNumber === 'GF3-BK')
expect(
  'purchase date, price and shop with comma and umlaut',
  flex?.purchaseDate === '2026-11-20' && flex.purchasePrice === 63.5 && flex.purchaseFrom === 'Fotoladen Müller, Köln',
)
expect('warranty', flex?.warrantyExpires === '2028-11-24')
expect('notes with quotes, line breaks and the day it arrived', flex?.notes === 'Bestellnr. "A-17"\nmit Tasche\nErhalten am: 2026-11-24')
expect('label from the category', flex?.tags?.map((t) => t.name).join() === 'Foto Video')
expect('shop link and EAN as fields', field(flex, 'Link') === 'https://shop.example/gripa-flex-3' && field(flex, 'GTIN') === '4006381333931')
expect('in use is not archived, retired is', flex?.archived === false && octo?.archived === true)
expect('a formula stays text, without the protecting quote', octo?.purchaseFrom === '=HYPERLINK("x")')
expect('a link too long for Homebox is left out', field(octo, 'Link') === undefined)
if (failures.length) {
  console.error(`\n${failures.length} check(s) failed.`)
  process.exit(1)
}
console.log('\nThe export imports into this Homebox as intended.')
