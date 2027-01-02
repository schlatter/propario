/** Which comparisons of a backup come back: one deleted by mistake, without a copy of the others. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { db } from '../src/db/db'
import { makeProduct, makeProject } from '../src/db/factories'
import type { BackupFile, Project } from '../src/db/types'
import { I18nProvider } from '../src/i18n'
import { RestoreChoice } from '../src/ui/RestoreChoice'

const add = vi.fn()
let root: Root
let host: HTMLElement
const [sofa, desk, lamp] = ['Sofa', 'Desk', 'Lamp'].map((name) => makeProject({ name }))
const file = (...projects: Project[]): BackupFile => ({
  app: 'propario',
  kind: 'full',
  schemaVersion: 1,
  exportedAt: '',
  projects,
  products: projects.map((p) => makeProduct(p.id)),
  properties: [],
  requirements: [],
})
const show = async (f: BackupFile, busy = false) => {
  await act(() => root.render(createElement(I18nProvider, null, createElement(RestoreChoice, { file: f, busy, onAdd: add }))))
  // What is there comes from the database.
  while (!host.querySelector('button')) await act(() => new Promise((done) => setTimeout(done, 5)))
}
const boxes = () => [...host.querySelectorAll('label')].map((l) => [l.querySelector('b')!.textContent, l.querySelector('input')!.checked])
const button = () => host.querySelector('button')!

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  add.mockReset()
  await db.projects.clear()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('ticks only what is no longer there, and folds the rest', async () => {
  await db.projects.bulkAdd([sofa, lamp])
  await show(file(sofa, desk, lamp))
  expect(boxes()).toEqual([
    ['Desk', true],
    ['Sofa', false],
    ['Lamp', false],
  ])
  await act(() => button().click())
  expect(add).toHaveBeenCalledExactlyOnceWith(new Set([desk.id]))
  expect(host.querySelector('details')!.open).toBe(false)
})

it('does not tick one again that was brought back earlier, under a new id', async () => {
  await db.projects.add(makeProject({ name: 'Desk' }))
  await show(file(sofa, desk))
  expect(boxes()).toEqual([
    ['Sofa', true],
    ['Desk', false],
  ])
})

it('keeps the choice while it is being added', async () => {
  await show(file(sofa, desk), true)
  expect([...host.querySelectorAll('input')].every((i) => i.matches(':disabled'))).toBe(true)
  expect(button().disabled).toBe(true)
})

it('adds nothing while nothing is ticked, and what the person ticks', async () => {
  await db.projects.bulkAdd([sofa, desk])
  await show(file(sofa, desk))
  expect(button().disabled).toBe(true)
  expect(host.querySelector('details')!.open).toBe(true)
  await act(() => host.querySelectorAll('input')[1].click())
  await act(() => button().click())
  expect(add).toHaveBeenCalledExactlyOnceWith(new Set([desk.id]))
})

it('asks nothing for a file with one comparison, also when it is still there', async () => {
  await db.projects.add(sofa)
  await show(file(sofa))
  expect(boxes()).toEqual([])
  await act(() => button().click())
  expect(add).toHaveBeenCalledExactlyOnceWith(new Set([sofa.id]))
})
