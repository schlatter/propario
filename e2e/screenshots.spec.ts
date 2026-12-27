import { mkdirSync } from 'node:fs'
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

/**
 * The pictures in README.md, docs/ and the start page: the built-in demo (invented products only),
 * light and dark. `npm run screenshots` writes them to docs/images/ and public/landing/; the normal e2e run skips
 * this file. Run it again after a visible change and commit the pictures that changed.
 */
test.skip(!process.env.SCREENSHOTS, 'only with npm run screenshots')
test.describe.configure({ mode: 'serial' })

const dir = 'docs/images'
const desktop = { width: 1440, height: 900 }
const phone = { width: 390, height: 844 }

async function shoot(page: Page, name: string, only?: Locator) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await page.waitForTimeout(300) // let pictures and transitions settle
    // One part of the page (with its own heading), or the whole window.
    await (only ?? page).screenshot({ path: `${dir}/${name}-${scheme}.png`, animations: 'disabled', caret: 'hide' })
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

async function demo(page: Page, comparison: RegExp) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await page.getByRole('link', { name: comparison }).click()
  await page.getByRole('tab', { name: /^Products/ }).waitFor()
  // The pictures show the product; the demo's banner says what the reader already knows.
  await page.addStyleTag({ content: '.demo-bar { display: none !important; }' })
}

test.beforeAll(() => mkdirSync(dir, { recursive: true }))

test('desktop', async ({ browser }) => {
  const page = await browser.newPage({ viewport: desktop, locale: 'en-GB' })
  await demo(page, /Living-room sideboard/)
  // All six products, and no empty space below them.
  await page.getByRole('button', { name: 'Only eligible' }).click()
  await page.setViewportSize({ ...desktop, height: 600 })
  await shoot(page, 'table')
  await page.setViewportSize(desktop)

  await page.getByRole('tab', { name: /^Requirements/ }).click()
  await shoot(page, 'requirements')
  // What the verdicts say, below the overview: Ada and Grace lean apart on the price.
  await shoot(page, 'taste', page.locator('section[aria-labelledby="taste-title"]'))

  await page.getByRole('tab', { name: /^Products/ }).click()
  for (const name of ['Arvika', 'Kanto', 'Linea']) {
    await page.getByRole('checkbox', { name: new RegExp(`^Select for comparison: .*${name}$`) }).check()
  }
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.locator('.size-compare').waitFor()
  await shoot(page, 'side-by-side')
  await page.close()
})

test('phone', async ({ browser }) => {
  const page = await browser.newPage({ viewport: phone, deviceScaleFactor: 2, locale: 'en-GB', hasTouch: true, isMobile: true })
  await demo(page, /Living-room sideboard/)
  // A tap, as on a phone: a mouse click would leave the pointer over the picture in the details,
  // and the hover preview would show it enlarged on top (#11).
  // The click that opened the comparison left the pointer where the details' picture appears.
  await page.mouse.move(0, 0)
  await page.getByRole('button', { name: 'Arvika', exact: true }).tap()
  await page.locator('dialog.drawer').waitFor()
  await expect(page.locator('.thumb-preview')).toHaveCount(0)
  await shoot(page, 'phone-details')
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()

  await page.close()
})

/**
 * The first picture of the README and of the start page: the table, and over it a lens like the
 * logo's, holding the same comparison on the phone as one product to swipe. The README's is in
 * English (docs/images), the start page's in both languages and smaller (public/landing, JPEG).
 */
async function hero(browser: Browser, lang: 'en' | 'de', size: { width: number; height: number }, scale: number, file: (scheme: string) => string) {
  const de = lang === 'de'
  const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale, locale: de ? 'de-DE' : 'en-GB' })
  await page.goto('/')
  await page
    .getByRole('button', { name: de ? 'Demo ausprobieren' : 'Try the demo' })
    .first()
    .click()
  await page.getByRole('link', { name: de ? /Sideboard/ : /sideboard/ }).click()
  const products = page.getByRole('tab', { name: de ? /^Produkte/ : /^Products/ })
  await products.waitFor()
  const comparison = page.url()
  const hide = (more = '') => page.addStyleTag({ content: `.demo-bar, .find-ask-toggle${more} { display: none !important; }` })

  // The lens: the swipe on a phone, picture and buttons.
  await page.setViewportSize(phone)
  await page.goto(comparison.replace(/(\/p\/[^/?#]+)/, '$1/swipe'))
  await page.locator('.swipe-actions').waitFor()
  await hide(', .swipe-media-tools, .swipe-dims, .swipe-facts, .swipe-body .row, .swipe-progress, .swipe-hint, .swipe-head, .swipe-page > .crumb')
  const lens = async () => {
    const card = (await page.locator('.swipe-card').boundingBox())!
    const actions = (await page.locator('.swipe-actions').boundingBox())!
    const pad = 12
    const clip = { x: card.x - pad, y: card.y - pad, width: card.width + 2 * pad, height: actions.y + actions.height + pad - card.y + pad }
    return (await page.screenshot({ clip, animations: 'disabled', caret: 'hide' })).toString('base64')
  }
  const swipe: Record<string, string> = {}
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await page.waitForTimeout(300)
    swipe[scheme] = await lens()
  }

  // Under it the table, all six products.
  await page.setViewportSize(size)
  await page.goto(comparison)
  await products.waitFor()
  await hide()
  await page.getByRole('button', { name: de ? 'Nur infrage kommende' : 'Only eligible' }).click()
  await page.mouse.move(0, 0)
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await page.waitForTimeout(300)
    const table = (await page.screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64')
    await page.evaluate(
      async ({ table, still, width, height }) => {
        const picture = new Image()
        picture.src = `data:image/png;base64,${still}`
        await picture.decode()
        const ring = 14
        const R = height * 0.36
        const [cx, cy] = [width * 0.66, height * 0.48]
        const w = 34
        // Card and buttons whole inside the ring.
        const tall = 2 * R * 0.84
        const wide = tall * (picture.width / picture.height)
        const d = R * Math.SQRT1_2 // the handle starts under the ring, so the two touch
        const hero = document.createElement('div')
        hero.id = 'hero'
        hero.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:hidden'
        hero.innerHTML = `
          <img src="data:image/png;base64,${table}" alt="" style="display:block;width:${width}px;height:${height}px">
          <div style="position:absolute;inset:0;background:color-mix(in srgb, var(--bg) 35%, transparent)"></div>
          <div style="position:absolute;left:${cx + d}px;top:${cy + d - w / 2}px;width:${R * 0.9}px;height:${w}px;border-radius:${w / 2}px;background:var(--accent);transform:rotate(45deg);transform-origin:0 50%;box-shadow:0 14px 26px -10px rgb(0 0 0 / .4)"></div>
          <div style="position:absolute;left:${cx - R - ring}px;top:${cy - R - ring}px;width:${2 * R}px;height:${2 * R}px;border-radius:50%;border:${ring}px solid var(--brand);background:var(--bg) url(${picture.src}) no-repeat;background-size:${wide}px ${tall}px;background-position:center;box-shadow:0 26px 60px -14px rgb(0 0 0 / .45)"></div>`
        document.body.append(hero)
        await Promise.all([...hero.querySelectorAll('img')].map((i) => i.decode()))
      },
      { table, still: swipe[scheme], ...size },
    )
    const path = file(scheme)
    await page
      .locator('#hero')
      .screenshot({ path, type: path.endsWith('.jpg') ? 'jpeg' : 'png', quality: path.endsWith('.jpg') ? 82 : undefined, animations: 'disabled' })
    await page.evaluate(() => document.getElementById('hero')?.remove())
  }
  await page.close()
}

test('hero', async ({ browser }) => {
  mkdirSync('public/landing', { recursive: true })
  await hero(browser, 'en', { width: 1440, height: 600 }, 2, (scheme) => `${dir}/hero-${scheme}.png`)
  for (const lang of ['en', 'de'] as const) {
    await hero(browser, lang, { width: 1180, height: 600 }, 1.5, (scheme) => `public/landing/hero-${lang}-${scheme}.jpg`)
  }
})

/**
 * The start page's other pictures, in both languages: in the hero the details on a phone, beside
 * the table with its lens; under "One comparison" three products side by side down to their
 * product type, and for a phone only their heads and prices. The amber of rows that differ is left
 * out there: in a picture this small it would cover the comparison.
 */
async function landing(browser: Browser, lang: 'en' | 'de') {
  const de = lang === 'de'
  const locale = de ? 'de-DE' : 'en-GB'
  const open = async (page: Page) => {
    await page.goto('/')
    await page
      .getByRole('button', { name: de ? 'Demo ausprobieren' : 'Try the demo' })
      .first()
      .click()
    await page.getByRole('link', { name: de ? /Sideboard/ : /sideboard/ }).click()
    await page.getByRole('tab', { name: de ? /^Produkte/ : /^Products/ }).waitFor()
    await page.addStyleTag({ content: '.demo-bar, .find-ask-toggle { display: none !important; } @media (min-width: 721px) { .find-ask { display: none; } }' })
  }
  const jpeg = (path: string) => ({ path, type: 'jpeg' as const, quality: 82, animations: 'disabled' as const, caret: 'hide' as const })

  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale, hasTouch: true, isMobile: true })
  await open(phone)
  await phone.mouse.move(0, 0)
  await phone.getByRole('button', { name: 'Arvika', exact: true }).tap()
  await phone.locator('dialog.drawer').waitFor()
  for (const scheme of ['light', 'dark'] as const) {
    await phone.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await phone.waitForTimeout(300)
    await phone.screenshot(jpeg(`public/landing/phone-${lang}-${scheme}.jpg`))
  }
  await phone.close()

  const page = await browser.newPage({ viewport: { width: 1180, height: 1400 }, deviceScaleFactor: 1.5, locale })
  await open(page)
  await page.addStyleTag({
    content: '.compare tr.differs td, .compare tr.differs th.rowhead { background: transparent !important; box-shadow: none !important; }',
  })
  for (const name of ['Arvika', 'Kanto', 'Linea']) {
    await page
      .getByRole('checkbox', { name: new RegExp(`${name}$`) })
      .first()
      .check()
  }
  await page.getByRole('button', { name: de ? 'Vergleichen' : 'Compare', exact: true }).click()
  await page.locator('table.compare').waitFor()
  await page.mouse.move(0, 0)
  // The table from its top to where its fields begin; the label column's width.
  const box = await page.evaluate(() => {
    const table = document.querySelector('table.compare')!.getBoundingClientRect()
    const groups = [...document.querySelectorAll('table.compare tr.group')].map((r) => r.getBoundingClientRect().top)
    const label = document.querySelector('table.compare thead th.rowhead')!.getBoundingClientRect().width
    return { x: table.x, y: table.y + scrollY, width: table.width, end: groups[1] + scrollY, label }
  })
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await page.waitForTimeout(300)
    await page.screenshot({
      ...jpeg(`public/landing/compare-${lang}-${scheme}.jpg`),
      fullPage: true,
      clip: { x: box.x, y: box.y, width: box.width, height: box.end - box.y },
    })
    // On a phone: without the labels and the group's bar, down to the end of the price row.
    const narrow = await page.addStyleTag({ content: '.compare tr.group { display: none !important; }' })
    const price = await page.evaluate(() => document.querySelector('table.compare tbody tr:not(.group)')!.getBoundingClientRect().bottom + scrollY)
    await page.screenshot({
      ...jpeg(`public/landing/compare-phone-${lang}-${scheme}.jpg`),
      fullPage: true,
      clip: { x: box.x + box.label, y: box.y, width: box.width - box.label, height: Math.floor(price - box.y - 2) },
    })
    await narrow.evaluate((el) => (el as Element).remove())
  }
  await page.close()
}

test('landing', async ({ browser }) => {
  mkdirSync('public/landing', { recursive: true })
  for (const lang of ['en', 'de'] as const) await landing(browser, lang)
})
