import { spawn, type ChildProcess } from 'node:child_process'
import { expect, test } from '@playwright/test'

/**
 * The website (npm run build:site): plain files under /propario/ on GitHub Pages, no server behind
 * them. It opens on the start page, runs the demo from there, keeps its routes after the #, never
 * asks for anything outside its own folder, and the demo's old address still leads to the demo.
 */
const port = process.env.E2E_SITE_PORT!
const origin = `http://localhost:${port}`
const url = `${origin}/propario/`
let preview: ChildProcess | undefined

test.beforeAll(async () => {
  expect(await fetch(url).catch(() => null), `something else answers on port ${port}`).toBeNull()
  preview = spawn('node_modules/.bin/vite', ['preview', '--outDir', 'dist-site', '--base', '/propario/', '--port', port, '--strictPort'], {
    stdio: 'ignore',
  })
  await expect.poll(async () => (await fetch(url).catch(() => null))?.ok ?? false, { timeout: 30_000 }).toBe(true)
  expect(preview?.exitCode, 'the preview of this checkout runs').toBeNull()
})

test.afterAll(() => {
  preview?.kill()
})

test('the website runs from plain files and never asks a server', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.origin !== origin || !u.pathname.startsWith('/propario/')) outside.push(r.url())
  })
  const csp: string[] = []
  page.on('console', (m) => /Content Security Policy/i.test(m.text()) && csp.push(m.text()))

  // The start page, with the demo and the way to one's own instance instead of a sign-in.
  await page.goto(url)
  await expect(page.getByRole('heading', { name: 'Compare faster, decide better.' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Host it yourself' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in with passkey' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Try the demo' }).first().click()

  await expect(page.getByRole('status').filter({ hasText: 'Demo – invented data, nothing is saved.' })).toBeVisible()
  await page.getByRole('link', { name: /Living-room sideboard/ }).click()
  await expect(page).toHaveURL(/#\/p\//)
  const picture = page.locator('table.grid tbody img').first()
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)

  // A shared link shows a title and a picture; the picture is one of the website's own files.
  const preview = await page.locator('meta[property="og:image"]').getAttribute('content')
  expect(preview).toMatch(/^https:\/\/schlatter\.github\.io\/propario\//)
  const file = await page.request.get(url + preview!.split('/propario/')[1])
  expect(file.headers()['content-type']).toBe('image/jpeg')

  // A change shows at once …
  const arvika = page.locator('table.grid tbody tr', { hasText: 'Arvika' }).first()
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await page.getByRole('textbox', { name: 'Price', exact: true }).fill('299')
  await page.getByRole('textbox', { name: 'Price', exact: true }).press('Tab')
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(arvika).toContainText('€299')
  // … a reload keeps the route, which lives after the # …
  await page.reload()
  await expect(arvika).toContainText('€299')
  // … "End demo" goes back to the start page, and the next demo starts afresh.
  await page.getByRole('button', { name: 'End demo' }).click()
  await expect(page.getByRole('heading', { name: 'Compare faster, decide better.' })).toBeVisible()
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await page.getByRole('link', { name: /Living-room sideboard/ }).click()
  await expect(arvika).toContainText('€329')

  // A table's links are kept, but no shop page is read here, and none is announced.
  await page.goto(`${page.url()}/merge`)
  await page
    .getByRole('textbox', { name: 'Table' })
    .fill('| Link | Model | Price |\n|---|---|---|\n| https://shop.example/edda-oak-b160-t40-h80-cm | Edda | 199 |')
  await page.getByRole('button', { name: 'Read table' }).click()
  await expect(page.locator('.merge-item', { hasText: 'Edda' })).toContainText('shop.example')
  await expect(page.getByText('reads from these sites')).toHaveCount(0)
  await page.getByRole('button', { name: /^Add 1 product/ }).click()
  await expect(page.getByText('1 added')).toBeVisible()
  await expect(page.getByText('come from the shop pages')).toHaveCount(0)
  // What the address itself says still comes along.
  await expect(page.locator('table.grid tbody tr', { hasText: 'Edda' })).toContainText('160')

  expect(outside).toEqual([])
  expect(csp).toEqual([])
})

test('the demo’s old address opens the demo', async ({ page }) => {
  await page.goto(`${url}demo/`)
  await expect(page.getByRole('status').filter({ hasText: 'Demo – invented data, nothing is saved.' })).toBeVisible()
  await expect(page).not.toHaveURL(/demo/)
})
