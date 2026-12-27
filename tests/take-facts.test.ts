// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../src/db/db'
import { addProduct, addProperty, createProject, takeFacts, updateProduct } from '../src/db/repo'
import { activeMessages } from '../src/i18n/active'
import { applyChanges, sync } from '../server/store.ts'
import type { Change } from '../src/shared/records.ts'
import { useTransport } from '../src/sync'
import { testServer } from './helpers/server'

let server: ReturnType<typeof testServer>
let ada: ReturnType<typeof server.person>
beforeEach(async () => {
  server = testServer()
  ada = server.person('Ada', true)
  await ada.use()
})

describe('adding a product and taking its shop page', () => {
  it('names whoever added the product as its finder', async () => {
    const project = await createProject({ name: 'Schrank' })
    expect((await addProduct(project.id, { model: 'Arvika' })).foundBy).toBe('Ada')
    expect((await addProduct(project.id, { model: 'Bo', foundBy: 'Grace' })).foundBy).toBe('Grace')
  })

  it('fills empty fields through the server and creates each new field once, also for products loading together', async () => {
    const project = await createProject({ name: 'Schrank' })
    const color = await addProperty(project.id, { name: 'Farbe', type: 'text' })
    const a = await addProduct(project.id, { url: 'https://shop.example/a' })
    const b = await addProduct(project.id, { url: 'https://shop.example/b', variant: 'Eigene Farbe' })
    const page = { brand: 'Nordhaus', name: 'Nordhaus Arvika', category: 'Kleiderschränke', color: 'Eiche', specs: [{ name: 'Breite', value: '600 mm' }] }

    const [filledA] = await Promise.all([takeFacts(a, page), takeFacts(b, page)])
    // New fields are named in the interface language.
    const widthName = activeMessages().pageImport.width
    expect(filledA).toEqual(['brand', 'model', 'productType', 'variant', 'Farbe', widthName])

    const props = await db.properties.where('projectId').equals(project.id).toArray()
    const width = props.filter((p) => p.name === widthName)
    expect(width).toHaveLength(1)
    expect(width[0]).toMatchObject({ type: 'number', unit: 'cm' })

    const [pa, pb] = await Promise.all([db.products.get(a.id), db.products.get(b.id)])
    expect(pa).toMatchObject({ brand: 'Nordhaus', model: 'Arvika', productType: 'Kleiderschränke', variant: 'Eiche' })
    expect(pa!.values).toEqual({ [color.id]: 'Eiche', [width[0].id]: 60 })
    expect(pb!.variant).toBe('Eigene Farbe')
    expect(pb!.values[width[0].id]).toBe(60)
  })

  it('an update someone asks for refreshes the price through the server, and nothing else entered', async () => {
    const project = await createProject({ name: 'Schrank' })
    const p = await addProduct(project.id, { model: 'Mein Name', price: 989, url: 'https://shop.example/a' })
    const filled = await takeFacts(p, { name: 'Shop Name', price: 949 }, { refreshPrice: true })
    expect(filled).toEqual(['price'])
    expect(await db.products.get(p.id)).toMatchObject({ model: 'Mein Name', price: 949 })
  })

  it('leaves values someone entered in the meantime alone', async () => {
    const project = await createProject({ name: 'Schrank' })
    const stale = await addProduct(project.id, {})
    await updateProduct(stale, { model: 'Mein Name', price: 5 })
    await takeFacts(stale, { name: 'Shop Name', price: 99 })
    expect(await db.products.get(stale.id)).toMatchObject({ model: 'Mein Name', price: 5 })
  })

  it('adds a new choice to those another device just added, and none when the product is refused', async () => {
    const project = await createProject({ name: 'Sets' })
    const theme = await addProperty(project.id, { name: 'Theme', type: 'select', options: ['A'] })
    const set = await addProduct(project.id, { brand: 'LEGO' })
    const facts = { specs: [{ name: 'Theme', value: 'City' }] }
    const options = async () => (await db.properties.get(theme.id))!.options

    const push = (changes: Change[]) => applyChanges(server.db, ada.id, JSON.parse(JSON.stringify(changes)))
    const refusing = {
      push: async (changes: Change[]) => {
        if (changes.some((c) => c.kind === 'products')) throw new Error('refused')
        push(changes)
      },
      pull: async (since: number) => JSON.parse(JSON.stringify(sync(server.db, ada.id, since))),
    }
    useTransport(refusing)
    await expect(takeFacts(set, facts, { newOptions: true })).rejects.toThrow()
    expect(await options()).toEqual(['A'])

    await ada.use()
    push([{ op: 'patch', kind: 'properties', id: theme.id, projectId: project.id, patch: { options: ['A', 'B'] } }])
    await takeFacts(set, facts, { newOptions: true })
    expect(await options()).toEqual(['A', 'B', 'City'])
    expect((await db.products.get(set.id))!.values[theme.id]).toBe('City')
  })
})
