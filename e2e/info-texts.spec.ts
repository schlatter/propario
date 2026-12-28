import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * Every ⓘ text can be read (src/ui/InfoTip.tsx). The text hangs from the nearest positioned element
 * around it, so where it opens depends on where its ⓘ stands: far off the screen, behind a table's
 * frame, or gone as soon as the mouse moves onto it. Opens each ⓘ of the demo that is a button of
 * its own, on a phone and on a desktop, and names the ones a person could not read.
 *
 * Not reached, so look at these by hand:
 * - Things bought and its "Ask AI" panel, "Ask AI" in Find and ask
 * - the dialogs: sharing, moving a product, the steps of the bookmark, the 3D view and its editor
 * - a duel, the start card of an empty comparison, the page a guest sees
 * - what the demo leaves out: the bookmark in Settings, the recovery key (after joining, signing in with it, a new one)
 * - the ⓘ inside a field's label, which is no button and opens with its field
 * - German, whose texts are longer
 */
const desktop = { width: 1280, height: 800 }
const phone = { width: 390, height: 844 }

async function demo(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await page.getByRole('link', { name: /Living-room sideboard/ }).click()
  await page.getByRole('tab', { name: /^Products/ }).waitFor()
}

const tab = (name: RegExp) => async (page: Page) => {
  await page.getByRole('tab', { name }).click()
  // Until then the tab before is still there, with its ⓘ.
  await page.getByRole('tab', { name, selected: true }).waitFor()
}

/** The views, how many ⓘ they have at least (so none goes missing unseen), and the way there from the one before. */
const views: { name: string; tips: number; open: (page: Page) => Promise<void> }[] = [
  { name: 'Requirements', tips: 2, open: tab(/^Requirements/) },
  { name: 'Fields', tips: 1, open: tab(/^Fields/) },
  { name: 'Notes', tips: 0, open: tab(/^Notes/) },
  { name: 'Products', tips: 0, open: tab(/^Products/) },
  {
    name: 'product details',
    tips: 2,
    open: async (page) => {
      await page.getByRole('button', { name: 'Arvika', exact: true }).click()
      await page.getByRole('textbox', { name: 'Price', exact: true }).waitFor()
    },
  },
  {
    name: 'Settings',
    tips: 3,
    open: async (page) => {
      await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
      await page.getByRole('button', { name: 'Menu', exact: true }).click()
      await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name: 'Settings', exact: true }).click()
      await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor()
    },
  },
]

/** What keeps a person from reading the open text; empty when nothing does. */
const unreadable = (text: Locator) =>
  text.evaluate((el: HTMLElement) => {
    if (getComputedStyle(el).visibility !== 'visible') return 'does not open'
    const box = el.getBoundingClientRect()
    if (box.left < 0 || box.top < 0 || box.right > document.documentElement.clientWidth || box.bottom > window.innerHeight)
      return `reaches off the screen (left ${Math.round(box.left)}, top ${Math.round(box.top)}, right ${Math.round(box.right)}, bottom ${Math.round(box.bottom)})`
    const words = document.createRange()
    words.selectNodeContents(el)
    if (words.getBoundingClientRect().bottom > box.bottom) return 'is longer than its box'
    // Its position does not show that something covers it or cuts it off; what a point on it hits does.
    el.style.pointerEvents = 'auto'
    const spread = [0.05, 0.5, 0.95]
    const hidden = spread
      .flatMap((x) => spread.map((y) => [x, y]))
      .filter(([x, y]) => {
        return document.elementFromPoint(box.left + box.width * x!, box.top + box.height * y!) !== el
      })
    el.style.pointerEvents = ''
    return hidden.length ? `is covered or cut off at ${hidden.length} of 9 points` : ''
  })

/** Slowly from the ⓘ straight to the middle of its text, as a person does who wants to point at it. */
async function moveOnto(page: Page, tip: Locator, text: Locator) {
  const from = (await tip.boundingBox())!
  const to = (await text.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 60 })
}

for (const [device, viewport] of Object.entries({ phone, desktop })) {
  test(`every ⓘ text can be read on a ${device}`, async ({ browser }) => {
    const touch = device === 'phone'
    const page = await browser.newPage({ viewport, locale: 'en-GB', hasTouch: touch, isMobile: touch })
    await demo(page)
    for (const view of views) {
      await view.open(page)
      const tips = page.locator('button.info-tip:visible')
      await expect.poll(() => tips.count(), `ⓘ in ${view.name}`).toBeGreaterThanOrEqual(view.tips)
      for (const tip of await tips.all()) {
        const label = `${view.name}, ⓘ "${(await tip.getAttribute('aria-label'))!.slice(0, 50)}…"`
        const text = tip.locator('.tip-text')
        // As a person would: into the middle of the screen, also sideways inside a table.
        await tip.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }))
        await (touch ? tip.tap() : tip.hover())
        await expect.soft(text, label).toHaveCSS('opacity', '1')
        const problem = await unreadable(text)
        expect.soft(problem, label).toBe('')
        if (!touch && !problem) {
          await moveOnto(page, tip, text)
          expect.soft(await text.isVisible(), `${label} stays open when the mouse moves onto it`).toBe(true)
        }
        // Closed again, so it does not lie over the next one: neither focus nor pointer holds it open. A tap leaves
        // the pointer on the ⓘ, and a move to where the mouse already is tells the page nothing, so it moves twice.
        await tip.blur()
        await page.mouse.move(1, 1)
        await page.mouse.move(0, 0)
        await expect.soft(text, `${label} closes again`).toBeHidden()
      }
    }
    await page.close()
  })
}
