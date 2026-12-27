import { expect, test, type Page } from '@playwright/test'

/**
 * Looks, compared with pictures kept in e2e/visual.spec.ts-snapshots/: catches what no other test
 * sees – something on top of something else, a panel too big for a phone, a colour gone wrong in
 * the dark. The built-in demo (invented products only) on a fixed date, so the pictures stay the
 * same from day to day.
 *
 * After a change people are meant to see, look at the new pictures and keep them:
 * `npm run test:visual:update` (needs `npm run build` first), then commit them.
 */
test.describe.configure({ mode: 'serial' })

const desktop = { width: 1280, height: 800 }
const phone = { width: 390, height: 844 }
const FIXED_DAY = new Date('2026-11-20T10:00:00Z')

async function demo(page: Page) {
  await page.clock.setFixedTime(FIXED_DAY)
  await page.goto('/')
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await page.getByRole('link', { name: /Living-room sideboard/ }).click()
  await page.getByRole('tab', { name: /^Products/ }).waitFor()
  await page.emulateMedia({ reducedMotion: 'reduce' })
}

/** The kept pictures are made on Linux; fonts look different elsewhere, so only Linux compares them. */
const needsLinux = () => test.skip(process.platform !== 'linux', 'the kept pictures are made on Linux')

/** Light and dark, compared with the kept pictures (small anti-aliasing differences allowed). */
async function looks(page: Page, name: string) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expect(page).toHaveScreenshot(`${name}-${scheme}.png`, { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.01 })
  }
}

test('comparison and "Find and ask" on a desktop', async ({ browser }) => {
  needsLinux()
  const page = await browser.newPage({ viewport: desktop, locale: 'en-GB' })
  await demo(page)
  await looks(page, 'desktop-table')
  await page.getByRole('button', { name: 'Find and ask' }).click()
  await looks(page, 'desktop-find')
  await page.close()
})

test('"Find and ask" on a phone', async ({ browser }) => {
  needsLinux()
  const page = await browser.newPage({ viewport: phone, locale: 'en-GB', hasTouch: true, isMobile: true })
  await demo(page)
  await page.getByRole('button', { name: 'Find and ask' }).click()
  const panel = page.getByRole('dialog', { name: 'Find and ask' })
  await looks(page, 'phone-find-search')
  await panel.getByRole('tab', { name: 'Ask AI' }).click()
  await looks(page, 'phone-find-ai')
  await page.close()
})

/** No tab of a comparison is wider than a phone: a table scrolls inside its box, the page never sideways. */
test('no tab of a comparison makes the page wider than a phone', async ({ browser }) => {
  const page = await browser.newPage({ viewport: phone, locale: 'en-GB', hasTouch: true, isMobile: true })
  await demo(page)
  for (const tab of [/^Products/, /^Requirements/, /^Fields/, /^Notes/]) {
    await page.getByRole('tab', { name: tab }).click()
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), String(tab)).toBeLessThanOrEqual(phone.width)
  }
  await page.close()
})

/** An iPhone zooms into a field with text below 16 px and stays zoomed in. Chromium does not, so measure. */
test('no field on a phone has text small enough for an iPhone to zoom in', async ({ browser }) => {
  const page = await browser.newPage({ viewport: phone, locale: 'en-GB', hasTouch: true, isMobile: true })
  await demo(page)
  const small = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('input:not([type=checkbox], [type=radio], [type=file], [type=range]), select, textarea')]
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => el.outerHTML.slice(0, 120)),
    )
  for (const tab of [/^Products/, /^Requirements/, /^Fields/, /^Notes/]) {
    await page.getByRole('tab', { name: tab }).click()
    await page.waitForTimeout(300)
    expect(await small(), String(tab)).toEqual([])
  }
  await page.getByRole('tab', { name: /^Products/ }).click()
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await page.getByRole('textbox', { name: 'Price', exact: true }).waitFor()
  expect(await small(), 'product details').toEqual([])
  await page.close()
})

/** The system can take a drag away (a gesture, a call): the column must not follow the pointer afterwards. */
test('an interrupted drag stops resizing the column', async ({ browser }) => {
  const page = await browser.newPage({ viewport: desktop, locale: 'en-GB' })
  await demo(page)
  const widths = await page.evaluate(async () => {
    const grip = document.querySelector<HTMLElement>('th[data-fit="retailer"] .resizer')!
    const x = grip.getBoundingClientRect().x
    const send = async (target: EventTarget, type: string, clientX: number) => {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX }))
      await new Promise((done) => setTimeout(done, 100))
      return grip.closest('th')!.getBoundingClientRect().width
    }
    const before = await send(grip, 'pointerdown', x)
    const dragged = await send(window, 'pointermove', x + 60)
    await send(window, 'pointercancel', x + 60)
    return { before, dragged, after: await send(window, 'pointermove', x + 160) }
  })
  expect(widths.dragged).toBeGreaterThan(widths.before)
  expect(widths.after).toBe(widths.dragged)
  await page.close()
})

/** Neither is the start page, in either language. */
test('the start page is no wider than a phone', async ({ browser }) => {
  for (const locale of ['en-GB', 'de-DE']) {
    const page = await browser.newPage({ viewport: phone, locale, hasTouch: true, isMobile: true })
    await page.goto('/')
    await page.locator('.landing-hero').waitFor()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), locale).toBeLessThanOrEqual(phone.width)
    await page.close()
  }
})
