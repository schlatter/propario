import { expect, test } from '@playwright/test'

/** Every page names its tab, and moving to a page puts the focus on its heading (src/ui/PageHeading.tsx). */
test('moving through the app names each page and focuses its heading', async ({ page }) => {
  const heading = (name: string | RegExp) => page.getByRole('heading', { level: 1, name })
  const menu = async (name: string) => {
    await page.getByRole('button', { name: 'Menu', exact: true }).click()
    await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name, exact: true }).click()
  }

  await page.goto('/')
  await expect(page).toHaveTitle('Propario')
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await expect(page).toHaveTitle('Comparisons – Propario')
  await expect(heading('Comparisons')).not.toBeFocused()

  await page.getByRole('link', { name: /Living-room sideboard/ }).click()
  await expect(page).toHaveTitle(/sideboard.* – Propario$/i)
  await expect(heading(/sideboard/i)).toBeFocused()

  // Another tab of the same page is no other page: the focus stays where the person is.
  const notes = page.getByRole('tab', { name: /^Notes/ })
  await notes.click()
  await expect(notes).toBeFocused()

  await menu('Settings')
  await expect(page).toHaveTitle('Settings – Propario')
  await expect(heading('Settings')).toBeFocused()

  // Loaded only when needed, so its heading comes later than the address.
  await menu('Import')
  await expect(page).toHaveTitle(/ – Propario$/)
  await expect(page).not.toHaveTitle(/Settings/)
  await expect(page.locator('h1')).toBeFocused()

  await page.goBack()
  await expect(page).toHaveTitle('Settings – Propario')
  await expect(heading('Settings')).toBeFocused()
})
