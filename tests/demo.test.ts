import { existsSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { DEMO_PICTURE, demoChanges } from '../src/demo'
import { startOrder } from '../src/domain/duel'
import { taste } from '../src/domain/taste'
import type { Product, PropertyDef, Requirement } from '../src/db/types'

afterEach(() => localStorage.clear())

describe('the demo comparison', () => {
  it('holds together in both languages: three comparisons whose values, conditions and pictures point at what exists', () => {
    for (const locale of ['de', 'en']) {
      localStorage.setItem('pv.locale', locale)
      const changes = demoChanges()
      const records = (kind: string) => changes.flatMap((c) => (c.op === 'create' && c.kind === kind ? [c.record] : []))
      const props = new Set((records('properties') as PropertyDef[]).map((p) => p.id))
      const products = records('products') as Product[]
      const projects = records('projects')
      expect(projects).toHaveLength(3)
      expect(products).toHaveLength(16)
      // Each product, field and requirement belongs to one of the three.
      const ids = new Set(projects.map((p) => p.id))
      for (const r of [...products, ...records('properties'), ...records('requirements')] as { projectId: string }[]) expect(ids.has(r.projectId)).toBe(true)
      // Each comparison has something to duel: at least two starred or liked by everyone.
      for (const project of projects) {
        const own = products.filter((p) => p.projectId === project.id)
        expect(startOrder(own, 'demo').length, (project as { name: string }).name).toBeGreaterThanOrEqual(2)
      }
      for (const p of products) {
        for (const key of Object.keys(p.values)) expect(props.has(key)).toBe(true)
        for (const pic of [p.image, ...(p.images ?? [])]) {
          expect(pic).toMatch(DEMO_PICTURE)
          expect(existsSync(`public${pic}`), pic).toBe(true)
        }
      }
      for (const r of records('requirements') as Requirement[]) {
        const target = r.condition?.target
        expect(target?.kind === 'property' && props.has(target.propertyId)).toBe(true)
      }
    }
  })

  it('lets the taste show what it can: Ada and Grace lean apart on the price, and one product is left for Ada to swipe', () => {
    localStorage.setItem('pv.locale', 'en')
    const changes = demoChanges()
    const records = (kind: string) => changes.flatMap((c) => (c.op === 'create' && c.kind === kind ? [c.record] : []))
    const projects = records('projects') as { id: string; name: string }[]
    const sideboards = projects.find((p) => /sideboard/i.test(p.name))!
    const products = (records('products') as Product[]).filter((p) => p.projectId === sideboards.id)
    const properties = (records('properties') as PropertyDef[]).filter((p) => p.projectId === sideboards.id)
    const t = taste(products, properties, 'demo')
    const differing = t.rows.filter((r) => r.differs).map((r) => r.prop?.name ?? 'price')
    expect(differing).toEqual(expect.arrayContaining(['price']))
    // The tour of the demo swipes: a product that is not excluded and has no verdict from Ada.
    expect(products.some((p) => p.candidate !== 'excluded' && !p.votes?.demo)).toBe(true)
    expect(t.people).toEqual(['demo', 'grace'])
  })
})
