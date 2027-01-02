/** What somebody who may only view a comparison gets instead of a field (src/ui/canEdit.ts). */
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeProduct, makeProject, makeProperty } from '../src/db/factories'
import { I18nProvider, makeFormatters } from '../src/i18n'
import { en } from '../src/i18n/en'
import { ProductDrawer } from '../src/pages/project/ProductDrawer'
import { ProductTable, PropertyCell } from '../src/pages/project/ProductTable'
import { shownOf } from '../src/pages/project/useProjectData'
import { CanEdit } from '../src/ui/canEdit'
import { ConfirmProvider } from '../src/ui/Dialog'
import { CommitInput, CommitTextarea, Field } from '../src/ui/inputs'

// Table and details ask who is signed in, for one's own opinion and favourites.
vi.mock('../src/session', () => ({
  useSession: () => ({ state: { status: 'signed-out' } }),
  useMe: () => ({ id: 'grace', name: 'Grace' }),
}))

let root: Root
let host: HTMLElement
const save = vi.fn()
const show = (canEdit: boolean, child: ReactElement) =>
  act(() => root.render(createElement(I18nProvider, null, createElement(CanEdit, { value: canEdit }, child))))
const controls = () => host.querySelectorAll('input, textarea, select, button').length

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('shows the value of a field as text, a dash for none, and no hint about typing', async () => {
  const field = (value: string, type?: string) =>
    createElement(Field, {
      label: 'Shop',
      hint: 'Where to buy it',
      children: createElement(CommitInput, { saves: 'x', value, type, onCommit: save, placeholder: 'e.g. Nordhaus' }),
    })
  await show(true, field('Nordhaus'))
  expect(host.querySelector('input')!.value).toBe('Nordhaus')
  expect(host.textContent).toContain('Where to buy it')
  await show(false, field('Nordhaus'))
  expect([host.textContent, controls()]).toEqual(['ShopNordhaus', 0])
  await show(false, field(''))
  expect(host.textContent).toBe('Shop—')
  await show(false, field('2026-12-20', 'date'))
  expect(host.textContent).toMatch(/20.12.2026|12.20.2026/)
  await show(false, createElement(CommitTextarea, { saves: 'x', value: 'Two\nlines', onCommit: save }))
  expect([host.textContent, controls()]).toEqual(['Two\nlines', 0])
})

it('shows every kind of value in a cell without a way to change it', async () => {
  const project = makeProject()
  for (const [type, value] of [
    ['number', 38],
    ['number', '60 m'],
    ['text', 'Oak'],
    ['select', 'Oak'],
    ['date', '2026-12-20'],
    ['boolean', true],
    ['rating', 4],
    ['url', 'https://example.com/a'],
    ['text', ''],
  ] as const) {
    const prop = makeProperty(project.id, { name: 'Field', type, options: ['Oak'] })
    const cell = createElement(PropertyCell, { prop, product: makeProduct(project.id, { values: { [prop.id]: value } }) })
    await show(true, cell)
    expect(controls(), type).toBeGreaterThan(0)
    await show(false, cell)
    expect(controls(), type).toBe(0)
    if (value) expect(host.textContent || host.querySelector('[aria-label], title'), type).toBeTruthy()
  }
})

/** The component inside a comparison, with what the pages have around it. */
const shownIn = (canEdit: boolean, child: ReactElement) => show(canEdit, createElement(MemoryRouter, null, createElement(ConfirmProvider, null, child)))

it('invites nobody who may only view to add to an empty comparison', async () => {
  const data = shownOf({ project: makeProject(), products: [], properties: [], requirements: [] }, en, makeFormatters('en'))
  const table = (canEdit: boolean) => createElement(ProductTable, { data, selection: new Set<string>(), setSelection: save, onOpen: save, canEdit })
  await shownIn(true, table(true))
  expect(host.querySelector('input:not([type=search])')).not.toBeNull()
  await shownIn(false, table(false))
  expect(host.textContent).toContain(en.project.noProducts)
  expect(host.querySelector('input:not([type=search])')).toBeNull()
})

it('says the note for a missing price, and which dimension a number is', async () => {
  // jsdom has no dialogs.
  Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn(), close: vi.fn() })
  const project = makeProject()
  const width = makeProperty(project.id, { name: 'Width', type: 'number', unit: 'cm' })
  const product = makeProduct(project.id, { price: null, priceNote: 'on request', values: { [width.id]: 200 } })
  const data = shownOf({ project, products: [product], properties: [width], requirements: [] }, en, makeFormatters('en'))
  await shownIn(false, createElement(ProductDrawer, { data, productId: product.id, onClose: save }))
  const facts = host.querySelector('.key-facts')!
  expect(facts.textContent).toContain('on request')
  expect(facts.textContent).toContain('Width: 200')
})
