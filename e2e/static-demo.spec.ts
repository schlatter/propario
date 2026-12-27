import { spawn, type ChildProcess } from 'node:child_process'
import { expect, test } from '@playwright/test'

/**
 * The website (npm run build:site): plain files under /propario/ on GitHub Pages, no server behind
 * them. It opens on the start page, runs the demo from there, keeps its routes after the #, never
 * asks for anything outside its own folder, and the demo's old address still leads to the demo.
 */
const origin = 'http://localhost:4174'
const url = `${origin}/propario/`
let preview: ChildProcess

test.beforeAll(async () => {
  preview = spawn('node_modules/.bin/vite', ['preview', '--outDir', 'dist-site', '--base', '/propario/', '--port', '4174', '--strictPort'], {
    stdio: 'ignore',
  })
  await expect.poll(async () => (await fetch(url).catch(() => null))?.ok ?? false, { timeout: 30_000 }).toBe(true)
})

test.afterAll(() => {
  preview.kill()
})

test('the website runs from plain files and never asks a server', async ({ page }) => {
  if (process.env.GITHUB_ACTIONS) {
    await page.goto('/')
    await expect(page.getByText('fails on purpose')).toBeVisible({ timeout: 500 })
  }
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

  expect(outside).toEqual([])
  expect(csp).toEqual([])
})

test('the demo’s old address opens the demo', async ({ page }) => {
  await page.goto(`${url}demo/`)
  await expect(page.getByRole('status').filter({ hasText: 'Demo – invented data, nothing is saved.' })).toBeVisible()
  await expect(page).not.toHaveURL(/demo/)
})
