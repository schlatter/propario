/** A cell somebody has open while the stored value changes, as when another person edits the same product. */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EditableCell } from '../src/pages/project/EditableCell'

const saved = vi.fn()
let root: Root
let host: HTMLElement
const show = (value: string) => act(() => root.render(createElement(EditableCell, { saves: 'x', kind: 'text', label: 'Shop', value, onCommit: saved })))
const field = () => host.querySelector('input')!
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), text)
    field().dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  saved.mockReset()
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await show('old')
  await act(() => host.querySelector('button')!.click())
  await show('theirs')
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('leaves the other person’s value alone when nothing was typed', async () => {
  await act(() => field().blur())
  expect(saved).not.toHaveBeenCalled()
  expect(host.textContent).toBe('theirs')
})

it('saves what was typed', async () => {
  await type('mine')
  await act(() => field().blur())
  expect(saved).toHaveBeenCalledExactlyOnceWith('mine')
})

it('uses up Escape only when it takes something back', async () => {
  const escape = () => new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  const untouched = escape()
  await act(() => void field().dispatchEvent(untouched))
  expect(untouched.defaultPrevented).toBe(false)
  await act(() => host.querySelector('button')!.click())
  await type('mine')
  const changed = escape()
  await act(() => void field().dispatchEvent(changed))
  expect(changed.defaultPrevented).toBe(true)
  expect(saved).not.toHaveBeenCalled()
})
