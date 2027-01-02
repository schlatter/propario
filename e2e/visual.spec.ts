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

/** Shops put a whole sentence into the name. The heads that stay in sight leave room for what is below them. */
test('a very long name leaves room for the values on a phone', async ({ browser }) => {
  const size = { width: 375, height: 667 }
  const page = await browser.newPage({ viewport: size, locale: 'en-GB', hasTouch: true, isMobile: true })
  await demo(page)
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  const details = page.locator('dialog.drawer')
  const model = details.getByRole('textbox', { name: 'Model', exact: true })
  const long = 'WH-1000XM5 wireless headphones with industry-leading noise cancelling, '.repeat(3).slice(0, 170)
  await model.fill(long)
  await model.press('Enter')
  await expect(page.locator('#drawer-title')).toHaveText(long)
  expect((await details.locator('.drawer-head').boundingBox())!.height).toBeLessThan(size.height / 3)
  await details.getByRole('button', { name: 'Close', exact: true }).click()
  for (const name of [/^Select for comparison: .*WH-1000XM5/, /^Select for comparison: .*Kanto$/]) await page.getByRole('checkbox', { name }).check()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  // Scrolled down inside its box, which fills the screen then.
  await page.locator('.compare-wrap').evaluate((box) => {
    box.scrollIntoView()
    box.scrollTop = 300
  })
  const readable = () =>
    page.locator('.compare-wrap').evaluate((box) => {
      const head = Math.max(...[...box.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect().bottom))
      const end = Math.min(box.getBoundingClientRect().bottom, innerHeight)
      return [...box.querySelectorAll('tbody tr:not(.group)')].filter((row) => {
        const { top, bottom } = row.getBoundingClientRect()
        return top >= head - 1 && bottom <= end + 1
      }).length
    })
  expect(await readable()).toBeGreaterThanOrEqual(3)
  await expect(page.locator('.compare .num-delta').first()).toBeVisible()
  await expect(page.locator('.compare .num-delta', { hasText: 'WH-1000XM5' })).toHaveCount(0)
  // The name is still there, the picture is not.
  await expect(page.locator('.compare .head-name').first()).toBeInViewport()
  await expect(page.locator('.compare .head-img').first()).not.toBeInViewport({ ratio: 0.1 })
  await page.close()
})

/** An open menu is fully on the screen, with 8 px to each side, and nothing lies on top of it. */
test('menus of a card and of the pictures are fully in sight on a phone', async ({ browser }) => {
  for (const locale of ['en-GB', 'de-DE']) {
    const de = locale === 'de-DE'
    const page = await browser.newPage({ viewport: phone, locale, hasTouch: true, isMobile: true })
    const inSight = async (where: string) => {
      const menu = page.locator('.menu-list')
      await expect(menu, where).toHaveCount(1)
      const seen = await menu.evaluate((el) => {
        const r = el.getBoundingClientRect()
        const entries = [...el.querySelectorAll<HTMLElement>('button')].map((b) => b.getBoundingClientRect())
        return {
          left: r.left,
          right: innerWidth - r.right,
          // Its entries, at both ends and in the middle, are what a tap there meets.
          covered: entries.some((e) =>
            [e.left + 4, (e.left + e.right) / 2, e.right - 4].some((x) => {
              const y = (e.top + e.bottom) / 2
              return y < r.bottom && y < innerHeight && !el.contains(document.elementFromPoint(x, y))
            }),
          ),
        }
      })
      expect(seen.left, where).toBeGreaterThanOrEqual(8)
      expect(seen.right, where).toBeGreaterThanOrEqual(8)
      expect(seen.covered, where).toBe(false)
      await page.keyboard.press('Escape')
    }
    await page.goto('/')
    await page
      .getByRole('button', { name: de ? 'Demo ausprobieren' : 'Try the demo' })
      .first()
      .click()
    await page.locator('.card-menu button').first().waitFor()
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: phone.height })
      await page.locator('.card-menu button').first().click()
      await inSight(`${locale} card at ${width} px`)
    }
    await page.getByRole('link', { name: de ? /Sideboard/ : /sideboard/ }).click()
    await page.locator('table.grid tbody .name-model').first().click()
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: phone.height })
      await page
        .locator('dialog.drawer')
        .getByRole('button', { name: de ? 'Bild bearbeiten' : 'Edit picture' })
        .click()
      await inSight(`${locale} pictures at ${width} px`)
    }
    await page.close()
  }
})

/** Its main button carries up to three counts; on a narrow phone it wraps inside the bar instead of sticking out. */
test('buttons in the table preview and import bar stay inside their bar on a phone', async ({ browser }) => {
  const table = [
    '| Priorität | Anforderung |',
    '|---|---|',
    ...Array.from({ length: 12 }, (_, i) => `| Muss | Testkriterium ${i + 1} |`),
    '',
    '| Link | Marke | Modell | Preis |',
    '|---|---|---|---|',
    '| | Nordhaus | Arvika | 1 |',
    ...Array.from({ length: 12 }, (_, i) => `| | Marke${i + 1} | Modell${i + 1} | ${10 + i} |`),
  ].join('\n')
  const csv = 'Brand,Model,Price\nNordhaus,Arvika,329\nFjell,Kanto,149\n'
  const expectInsideBar = async (page: Page, where: string, width: number) => {
    const inside = await page.locator('.sticky-actions').evaluate((el) => {
      const cs = getComputedStyle(el)
      const right = el.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth)
      const buttons = [...el.querySelectorAll<HTMLElement>('.btn')]
      return buttons.length > 0 && buttons.every((b) => b.getBoundingClientRect().right <= right + 0.5)
    })
    expect(inside, where).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), where).toBeLessThanOrEqual(width)
  }
  for (const locale of ['en-GB', 'de-DE']) {
    const de = locale === 'de-DE'
    const page = await browser.newPage({ viewport: phone, locale, hasTouch: true, isMobile: true })
    await page.goto('/')
    await page
      .getByRole('button', { name: de ? 'Demo ausprobieren' : 'Try the demo' })
      .first()
      .click()
    await page.getByRole('link', { name: de ? /Sideboard/ : /sideboard/ }).click()
    await page.getByRole('tab', { name: de ? /^Produkte/ : /^Products/ }).waitFor()
    await page.goto(page.url().replace(/(\/p\/[^/?#]+).*$/, '$1/merge'))
    await page.locator('textarea.merge-text').fill(table)
    await page.getByRole('button', { name: de ? 'Tabelle lesen' : 'Read table' }).click()
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: phone.height })
      await expectInsideBar(page, `${locale} table preview at ${width} px`, width)
    }
    await page.goto(new URL('/import', page.url()).href)
    await page.locator('input[type=file]').setInputFiles({ name: 'Furniture.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
    await page.locator('.sticky-actions').waitFor()
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: phone.height })
      await expectInsideBar(page, `${locale} workbook import at ${width} px`, width)
    }
    await page.close()
  }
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
