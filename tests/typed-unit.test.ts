/** What is saved when somebody types a number with a unit into a product's field. */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { makeProduct, makeProperty } from '../src/db/factories'
import { setProductValue } from '../src/db/repo'
import { I18nProvider } from '../src/i18n'
import { PropertyCell } from '../src/pages/project/ProductTable'

vi.mock('../src/db/repo', async (original) => ({ ...(await original<object>()), setProductValue: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())

async function typed(text: string, unit: string, name = 'Height') {
  const prop = makeProperty('p', { name, type: 'number', unit })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  await act(() => root.render(createElement(I18nProvider, null, createElement(PropertyCell, { prop, product: makeProduct('p') }))))
  await act(() => host.querySelector('button')!.click())
  const input = host.querySelector('input')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(() => input.blur())
  await act(() => root.unmount())
  host.remove()
  return vi.mocked(setProductValue).mock.lastCall![2]
}

it.each(['en-GB', 'de-DE'])('takes it in the unit of the field (%s)', async (language) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(language)
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language])
  expect(await typed('1,95 m', 'cm')).toBe(195)
  expect(await typed('1950 mm', 'cm')).toBe(195)
  expect(await typed('195', 'cm')).toBe(195)
  expect(await typed('1,95 m', '', 'Height (cm)')).toBe(195)
  // Kilograms are no height, but nothing typed is lost.
  expect(await typed('3 kg', 'cm')).toBe('3 kg')
  expect(await typed('24 in', 'cm')).toBe('24 in')
  expect(await typed('12 kg', '')).toBe(12)
})
