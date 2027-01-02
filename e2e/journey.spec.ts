import AxeBuilder from '@axe-core/playwright'
import { deflateSync } from 'node:zlib'
import { expect, test, type BrowserContext, type Locator, type Page, type Route } from '@playwright/test'
import { makeProduct, makeProject, makeProperty } from '../src/db/factories.ts'

/**
 * One story, told in order, through the real UI with real WebAuthn ceremonies (Chromium's
 * virtual authenticator stands in for a fingerprint reader):
 *
 *   Ada sets up the instance and keeps a comparison with a product and its picture. She invites
 *   Grace, who joins with her own passkey and sees nothing – comparisons are private. Ada shares
 *   it read-only; Grace now sees it, with the picture, marked "View only". Finally Ada gets back
 *   in with her recovery key, which works exactly once.
 *
 * Every page is checked against WCAG 2.1 AA with axe, in the light and in the dark theme.
 */
test.describe.configure({ mode: 'serial' })

/** A real PNG of the given size (solid grey), to check that tall pictures stay inside their boxes. */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer) => {
    let c = 0xffffffff
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc(body))
    return Buffer.concat([len, body, sum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 0, 0, 0, 0], 8) // 8-bit greyscale
  const rows = Buffer.alloc((width + 1) * height, 0x88)
  for (let y = 0; y < height; y++) rows[y * (width + 1)] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function inside(img: Locator, box: Locator): Promise<void> {
  const [a, b] = [(await img.boundingBox())!, (await box.boundingBox())!]
  expect(a.y + a.height, 'picture bottom').toBeLessThanOrEqual(b.y + b.height + 1)
  expect(a.x + a.width, 'picture right').toBeLessThanOrEqual(b.x + b.width + 1)
}

/** Gives the page a device that holds passkeys; the function returned takes it away again. */
async function passkeyDevice(context: BrowserContext, page: Page): Promise<() => Promise<unknown>> {
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  return () => cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId })
}

/** The main navigation is a collapsible row; open it when needed. */
async function go(page: Page, name: string): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Menu' })
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await page.getByRole('navigation', { name: 'Menu' }).getByRole('link', { name, exact: true }).click()
}

/** Deletes the selected products: the selection bar's ⋯ holds Delete, a dialog asks first. */
async function deleteSelected(page: Page): Promise<void> {
  const bar = page.getByRole('region', { name: 'Side by side' })
  await bar.getByRole('button', { name: 'More', exact: true }).click()
  await bar.getByRole('button', { name: 'Delete', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
}

async function accessible(page: Page, name: string): Promise<void> {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
    const summary = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
    expect(summary, `${name} (${scheme})`).toEqual([])
  }
  await page.emulateMedia({ colorScheme: 'light' })
}

let ada: { context: BrowserContext; page: Page }
let grace: { context: BrowserContext; page: Page }
let recoveryKey = ''
let takeAdasDevice: () => Promise<unknown>
let inviteLink = ''

test('Ada sets up the instance with a passkey', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  takeAdasDevice = await passkeyDevice(context, page)
  ada = { context, page }

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await accessible(page, 'sign in')

  await page.goto(process.env.E2E_SETUP_URL!)
  await expect(page.getByRole('heading', { name: 'Welcome to Propario' })).toBeVisible()
  await accessible(page, 'join')
  await page.getByLabel('Your name').fill('Ada')
  await page.getByRole('button', { name: 'Create passkey and join' }).click()

  const key = page.locator('.recovery-key')
  await expect(key).toBeVisible()
  recoveryKey = (await key.textContent())!.trim()
  expect(recoveryKey).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/)
  await accessible(page, 'recovery key')
  await page.getByRole('button', { name: /saved it/ }).click()
  await expect(page.getByRole('heading', { name: 'Comparisons', exact: true })).toBeVisible()
  await accessible(page, 'home (empty)')
  // Signed in, the overview is in the menu.
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('link', { name: 'What Propario can do' }).click()
  await expect(page.getByRole('heading', { name: 'Compare faster, decide better.' })).toBeVisible()
  await page.goto('/')
})

test('a visitor sees what Propario does and tries the demo, which never talks to the server', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Compare faster, decide better.' })).toBeVisible()
  // The story, before and with Propario, then why, what it promises and the questions.
  for (const name of ['Same story. With Propario.', 'Why Propario?', 'Private, safe, yours.', 'Questions']) {
    await expect(page.getByRole('heading', { name })).toBeVisible()
  }
  // The sign-in is right in the opening.
  await expect(page.getByRole('button', { name: 'Sign in with passkey' })).toBeVisible()
  // The user guide and the source code are one click away.
  await expect(page.getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', 'https://github.com/schlatter/propario')
  await expect(page.getByRole('link', { name: /^User guide/ })).toHaveAttribute('href', /docs\/user-guide\.md$/)
  await accessible(page, 'overview')

  // From here on, nothing may reach the server's data.
  const calls: string[] = []
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname
    if (path.startsWith('/api/') && path !== '/api/client-error') calls.push(`${r.method()} ${path}`)
  })
  await page.getByRole('button', { name: 'Try the demo' }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Demo – invented data, nothing is saved.' })).toBeVisible()
  // Three invented comparisons of different kinds.
  await expect(page.getByRole('link', { name: /Headphones for the commute/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Robot vacuum for the ground floor/ })).toBeVisible()
  await page.getByRole('link', { name: /Living-room sideboard/ }).click()
  // Filtered, the tab says how many of all are shown; without a filter just how many there are.
  await expect(page.getByRole('tab', { name: /^Products \d\/6$/ })).toBeVisible()
  await page.getByRole('button', { name: /^Filter/ }).click()
  await page.getByRole('button', { name: 'Only eligible' }).click()
  await expect(page.getByRole('tab', { name: /^Products 6$/ })).toBeVisible()
  await page.getByRole('button', { name: 'Only eligible' }).click()
  await page.getByRole('button', { name: /^Filter/ }).click()
  await accessible(page, 'demo comparison')

  // Yes and no are the same marks on a swipe card as in the duels, not words. Its picture
  // button only says that it opens the picture, without offering paste or drop.
  await page.getByRole('link', { name: 'Swipe' }).click()
  await expect(page.locator('.swipe-zoom')).toHaveAccessibleName('Product picture – open large.')
  const softClose = page.locator('.swipe-facts > div', { hasText: 'Soft-Close' })
  await expect(softClose.getByRole('img', { name: /^(Yes|No)$/ })).toBeVisible()
  await accessible(page, 'swipe card with yes or no')
  await page.goBack()

  // Everything can be tried: a change shows at once …
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  // In the details an editor is still told that a picture may be pasted or dropped.
  await expect(page.locator('.pimg-stage')).toHaveAccessibleName('Product picture, 2 pictures – open large. Paste or drop an image here to add one.')
  await expect(page.locator('.pimg-slide')).toHaveCount(2)
  await page.getByRole('textbox', { name: 'Price', exact: true }).fill('299')
  await page.getByRole('textbox', { name: 'Price', exact: true }).press('Tab')
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.locator('table.grid tbody tr', { hasText: 'Arvika' }).first()).toContainText('€299')
  // Escape in a changed field takes back what was typed, and the details stay open to show it; the
  // next one closes them. So does the first one where nothing was changed.
  const details = page.locator('dialog.drawer')
  const comments = details.getByRole('textbox', { name: 'Comments', exact: true })
  const openArvika = () => page.getByRole('button', { name: 'Arvika', exact: true }).click()
  const takeBack = async () => {
    await page.keyboard.press('Escape')
    // Closing shows a moment later: looked at too early, closed details would still pass as open.
    await page.waitForTimeout(200)
    await expect(details).toBeVisible()
  }
  await openArvika()
  await comments.click()
  await page.keyboard.type('Ask for a sample')
  await takeBack()
  await expect(comments).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await openArvika()
  await details.getByRole('button', { name: 'Bought', exact: true }).click()
  const day = details.getByRole('textbox', { name: 'Purchase date', exact: true })
  await day.fill('')
  await day.press('Tab')
  await day.click()
  // Half a date, which the browser reports as an empty field.
  await page.keyboard.type('15')
  await takeBack()
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await openArvika()
  await day.fill('2026-01-15')
  await takeBack()
  await expect(day).toHaveValue('')
  await details.getByRole('button', { name: 'Not bought', exact: true }).click()
  await details.getByRole('button', { name: /^Delivery.*: 4/ }).click()
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  await openArvika()
  await details.getByRole('button', { name: /^Delivery.*: 4/ }).click()
  await page.keyboard.type('12')
  await takeBack()
  await expect(details.getByRole('button', { name: /^Delivery.*: 4/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
  // … and what needs a server says so; sharing is not offered at all.
  await expect(page.getByRole('button', { name: 'Share comparison' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await page.getByRole('button', { name: 'Update picture', exact: true }).click()
  await expect(page.getByText('Not in the demo – reading shop pages needs your own account.')).toBeVisible()
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()

  // Arvika's dimension drawing, marked in one step: its front and side view are found in it, and
  // under "For 3D" the frame of a view can be put right – it stays upright.
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await page.getByRole('button', { name: 'Dimension drawing' }).click()
  await expect(page.getByText('Dimension drawing: front and side view found')).toBeVisible()
  await expect(page.locator('.pimg-slide .pimg-view')).toHaveText('Dimension drawing')
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await expect(page.getByRole('button', { name: 'Dimension drawing' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'For 3D' }).click()
  const for3d = page.getByRole('dialog', { name: 'For 3D' })
  const point = (name: string) => for3d.getByRole('button', { name: `Corner ${name}` })
  const left = (name: string) => point(name).evaluate((el) => el.style.left)
  await expect(point('top left')).toBeVisible()
  // The cabinet's front sits at 150–490 of the drawing's 640 px.
  expect(Math.abs(parseFloat(await left('top left')) - 23.4)).toBeLessThan(1.5)
  await point('top left').focus()
  await page.keyboard.press('ArrowLeft')
  expect(await left('bottom left')).toBe(await left('top left'))
  // The side's frame too, in one go: the front's stays as moved.
  const movedFront = await left('top left')
  await for3d.getByRole('button', { name: 'Side', exact: true }).click()
  expect(parseFloat(await left('top left'))).toBeGreaterThan(70)
  await for3d.getByRole('button', { name: 'Front', exact: true }).click()
  expect(await left('top left')).toBe(movedFront)
  await accessible(page, 'picture for 3D')
  // Escape leads back to where it was opened.
  await page.keyboard.press('Escape')
  await expect(for3d).toHaveCount(0)
  await expect(page.locator('.pimg-bar').getByRole('button', { name: 'Edit picture' })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'For 3D' }).click()
  await for3d.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(for3d).toHaveCount(0)
  await expect(page.locator('.pimg-slide .pimg-view')).toHaveText('Dimension drawing')
  // Its form, in 3D from the details: a base and a shallower top, backs against the wall.
  await page.getByRole('button', { name: 'Show in 3D' }).click()
  const one = page.getByRole('dialog', { name: 'Arvika in 3D' })
  // Its card stands in the middle of the screen.
  const card = (await one.locator('.model3d').boundingBox())!
  expect(Math.abs(card.x + card.width / 2 - (await page.evaluate(() => document.documentElement.clientWidth)) / 2)).toBeLessThan(2)
  await expect(one.locator('canvas')).toHaveCount(1)
  // How to turn and zoom is shown in symbols, and gone at the first touch.
  await expect(one.locator('.model3d-gestures')).toBeVisible()
  await one.locator('canvas').dispatchEvent('pointerdown')
  await expect(one.locator('.model3d-gestures')).toHaveCount(0)
  // A finger dragged across the 3D view turns it – it never steps to the next product.
  await one.locator('canvas').evaluate((el) => {
    const at = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 })
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [at(300)], changedTouches: [at(300)], bubbles: true }))
    el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [at(40)], bubbles: true }))
  })
  await expect(one).toBeVisible()
  await expect(page.locator('#drawer-title')).toContainText('Arvika')
  // The form was read from the drawing's side view when it was saved: the legs stand further in.
  await one.getByRole('button', { name: 'Edit shape' }).click()
  await expect(one.locator('.model3d-parts li')).toHaveCount(2)
  await expect(one.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  // Reset: one piece again, saved at once. Opened again, the drawing is read anew.
  await one.getByRole('button', { name: 'Reset' }).click()
  await expect(one.locator('.model3d-parts')).toHaveCount(0)
  await one.getByRole('button', { name: 'Edit shape' }).click()
  await expect(one.getByText(/Read from the side view/)).toBeVisible()
  // The size stays: the cut moves, the top part takes the rest.
  await one.locator('.model3d-parts li', { hasText: 'Part 1 (bottom)' }).getByLabel('Height').fill('50')
  await expect(one.getByText('30 cm, the rest')).toBeVisible()
  await one.locator('.model3d-parts li', { hasText: 'Part 2 (top)' }).getByLabel('Depth').fill('30')
  // Deeper than the product is not taken.
  await one.locator('.model3d-parts li', { hasText: 'Part 1 (bottom)' }).getByLabel('Depth').fill('60')
  await expect(one.locator('.model3d-parts li', { hasText: 'Part 1 (bottom)' }).getByLabel('Depth')).toHaveAttribute('aria-invalid', 'true')
  await one.locator('.model3d-parts li', { hasText: 'Part 1 (bottom)' }).getByLabel('Depth').fill('42')
  await accessible(page, 'form in 3D')
  await one.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(one.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  // The photo shows Arvika from an angle: its front's corners set, it is straightened onto the front.
  await one.getByRole('button', { name: 'Front photo' }).click()
  await expect(for3d.getByRole('button', { name: /^Corner / })).toHaveCount(4)
  // Any of the product's pictures, the main one first.
  await expect(for3d.getByRole('button', { name: 'Use picture 1' })).toHaveAttribute('aria-pressed', 'true')
  await for3d.getByRole('button', { name: 'Use picture 2' }).click()
  await expect(for3d.locator('.pview-pic img')).toHaveAttribute('src', /arvika-dims/)
  await for3d.getByRole('button', { name: 'Use picture 1' }).click()
  // A side only looked at is not marked.
  await for3d.getByRole('button', { name: 'Back', exact: true }).click()
  await for3d.getByRole('button', { name: 'Front', exact: true }).click()
  await point('top right').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  // The picture already chosen, tapped again, keeps the corners set so far.
  const moved = await point('top right').getAttribute('style')
  await for3d.getByRole('button', { name: 'Use picture 1' }).click()
  expect(await point('top right').getAttribute('style')).toBe(moved)
  // The side in another picture: back at the front, its own picture and corners are shown.
  await for3d.getByRole('button', { name: 'Side', exact: true }).click()
  await for3d.getByRole('button', { name: 'Use picture 2' }).click()
  await for3d.getByRole('button', { name: 'Front', exact: true }).click()
  await expect(for3d.getByRole('button', { name: 'Use picture 1' })).toHaveAttribute('aria-pressed', 'true')
  expect(await point('top right').getAttribute('style')).toBe(moved)
  await accessible(page, 'corners of the front')
  await for3d.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(for3d).toHaveCount(0)
  // Opened again it shows the corners as saved.
  await one.getByRole('button', { name: 'Front photo' }).click()
  await expect(for3d.getByRole('button', { name: 'Not for 3D' })).toBeVisible()
  expect(Math.abs(parseFloat(await point('top right').evaluate((el) => el.style.top)) - parseFloat(moved!.split('top:')[1]))).toBeLessThan(0.1)
  await for3d.getByRole('button', { name: 'Cancel' }).click()
  await one.getByRole('button', { name: 'Close' }).click()
  // The drawing stayed the drawing, the photo is the front.
  await expect(page.locator('.pimg-slide .pimg-view')).toHaveText(['Front', 'Dimension drawing'])
  // The photo marked as the drawing: no views are "found" in it, and as the main picture it stays first.
  await page.getByRole('button', { name: 'Show picture 1' }).click()
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await page.getByRole('button', { name: 'Dimension drawing' }).click()
  await expect(page.getByText('Marked as the dimension drawing')).toBeVisible()
  await expect(page.locator('.pimg-slide .pimg-view')).toHaveText('Dimension drawing · Front')
  // The mark goes the same way; the real drawing gets it back.
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await page.getByRole('button', { name: 'Dimension drawing' }).click()
  await expect(page.locator('.pimg-slide .pimg-view')).toHaveText('Front')
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await page.getByRole('button', { name: 'Dimension drawing' }).click()
  await expect(page.locator('.pimg-slide .pimg-view')).toHaveText(['Front', 'Dimension drawing'])
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()

  // Side by side, the sizes to scale: Mira is 200 cm wide where the requirements allow 180.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('checkbox', { name: /^Select for comparison: .*Arvika$/ }).check()
  await page.getByRole('checkbox', { name: /^Select for comparison: .*Kanto$/ }).check()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  // Compare's picture buttons open large and keep the count, without offering paste or drop.
  const compared = (name: string) => page.locator('table.compare thead th', { hasText: name }).locator('.head-pic')
  await expect(compared('Arvika')).toHaveAccessibleName('Product picture, 2 pictures – open large.')
  await expect(compared('Kanto')).toHaveAccessibleName('Product picture – open large.')
  // The large view has the menu from the details, and the column shows the change at once.
  const large = page.locator('dialog.gallery')
  const editLarge = async (entry: string) => {
    await large.getByRole('button', { name: 'Edit picture' }).click()
    await large.locator('.menu-list').getByRole('button', { name: entry }).click()
  }
  const column = compared('Arvika').locator('img')
  const photo = await column.getAttribute('src')
  await compared('Arvika').click()
  await large.getByRole('button', { name: 'Next picture' }).click()
  await editLarge('Main picture')
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  await expect(column).not.toHaveAttribute('src', photo!)
  await accessible(page, 'large view from Side by side')
  await editLarge('For 3D')
  await expect(for3d).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(for3d).toHaveCount(0)
  await editLarge('Update picture')
  await expect(large.locator('.gallery-notes')).toContainText('Not in the demo')
  await large.getByRole('button', { name: 'Next picture' }).click()
  await editLarge('Main picture')
  await expect(column).toHaveAttribute('src', photo!)
  // What was read in the large view is not said again below the picture.
  await page.keyboard.press('Escape')
  await expect(large).toHaveCount(0)
  await expect(page.locator('.head-notes')).toHaveCount(0)
  // Mira is out of the running (too wide), so it joins from here.
  await page.getByRole('button', { name: 'Product', exact: true }).click()
  await page
    .getByRole('menuitem', { name: /Mira/ })
    .or(page.getByRole('button', { name: /Mira/ }))
    .first()
    .click()
  const size = page.locator('.size-compare')
  await expect(size.getByRole('heading', { name: 'Size comparison' })).toBeVisible()
  // On a wide screen the drawing and the table share one width, as wide as three columns need.
  await page.setViewportSize({ width: 1700, height: 800 })
  // Measured once the layout has followed the new width, not in the frame of the resize.
  const widths = async () => {
    const [a, b] = await Promise.all([size.boundingBox(), page.locator('.compare-wrap').boundingBox()])
    return [Math.round(a!.width), Math.round(b!.width)]
  }
  await expect.poll(async () => new Set(await widths()).size).toBe(1)
  expect((await widths())[1]).toBeLessThanOrEqual(200 + 3 * 360 + 2)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(size.locator('figcaption', { hasText: 'Mira' })).toContainText('Width 200 cm (too big), Height 78 cm')
  await expect(size.locator('figcaption', { hasText: 'Arvika' }).locator('.over')).toHaveCount(0)
  await expect(size.getByText('Width: at most 180 cm')).toBeVisible()
  await size.getByRole('button', { name: 'From above' }).click()
  await expect(size.getByRole('button', { name: 'From above' })).toHaveAttribute('aria-pressed', 'true')
  await expect(size.getByText('Width: at most 180 cm · Depth: at most 45 cm')).toBeVisible()
  await expect(size.locator('.size-over').first()).toBeVisible()
  await accessible(page, 'sizes to scale')
  // On a phone, all of it fits the width: nothing to scroll sideways in the front view.
  await page.setViewportSize({ width: 390, height: 844 })
  await size.getByRole('button', { name: 'Front', exact: true }).click()
  expect(await size.locator('.size-scroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await accessible(page, 'sizes to scale on a phone')
  // The marked drawing stands for Arvika's front.
  // Arvika's front: the photo, straightened from its corners.
  await expect(size.locator('.size-col', { hasText: 'Arvika' }).locator('image[href^="data:image/jpeg"]')).toHaveCount(1)
  // From the side, Arvika's form shows its step: two parts.
  await size.getByRole('button', { name: 'Side', exact: true }).click()
  await expect(size.locator('.size-col', { hasText: 'Arvika' }).locator('.size-line')).toHaveCount(2)
  await size.getByRole('button', { name: 'Front', exact: true }).click()
  // The products can also be laid one over the other – three here, each with its own line …
  await size.getByRole('button', { name: 'Overlaid' }).click()
  await expect(size.locator('.size-col.overlay .size-cap')).toHaveCount(3)
  await expect(size.locator('.size-col.overlay .size-fig .size-body')).toHaveCount(3)
  await expect(size.locator('.size-col.overlay .size-fig .size-body.t2')).toHaveCount(1)
  await accessible(page, 'sizes overlaid')
  // … and two, as in a duel.
  await page.getByRole('button', { name: 'Remove from comparison' }).last().click()
  await expect(size.locator('.size-col.overlay .size-fig .size-body')).toHaveCount(2)
  // In 3D: boxes of the real size to turn; three.js loads only now. No AR on this device: no button for it.
  await size.getByRole('button', { name: 'Show the products in 3D' }).click()
  const model = page.getByRole('dialog', { name: '3D view' })
  await expect(model).toBeVisible()
  await expect(model.locator('canvas')).toHaveCount(1)
  await expect(model.getByRole('img', { name: /next to a person 1.75 m tall: Arvika, Kanto/ })).toBeVisible()
  await model.getByRole('button', { name: 'Turn left' }).click()
  await expect(model.getByRole('button', { name: 'View in your room' })).toHaveCount(0)
  await accessible(page, '3D view')
  await model.getByRole('button', { name: 'Close' }).click()
  await expect(model).toBeHidden()
  // Duels show the same picture button as Compare, without the invitation to paste or drop.
  await page.goto(page.url().replace(/\/compare(\?.*)?$/, '') + '/compare?mode=duel')
  await expect(page.getByRole('heading', { name: 'Duel' })).toBeVisible()
  await expect(compared('Arvika')).toHaveAccessibleName('Product picture, 2 pictures – open large.')
  await expect(compared('Linea')).toHaveAccessibleName('Product picture – open large.')
  // A duel is for choosing: no menu there.
  await compared('Arvika').click()
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  await expect(page.getByRole('button', { name: 'Edit picture' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(calls).toEqual([])

  // Ending the demo removes its data from the browser.
  await page.getByRole('button', { name: 'End demo' }).click()
  await expect(page.getByRole('heading', { name: 'Compare faster, decide better.' })).toBeVisible()
  await expect.poll(() => page.evaluate(async () => (await indexedDB.databases()).some((d) => d.name === 'propario-demo'))).toBe(false)
  await context.close()
})

test('picture buttons in Compare, duels and Swipe only open large in German too', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-DE' })
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: 'Demo ausprobieren' }).first().click()
  await page.getByRole('link', { name: /Sideboard fürs Wohnzimmer/ }).click()
  // In the details an editor is still told that a picture may be pasted or dropped.
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await expect(page.locator('.pimg-stage')).toHaveAccessibleName('Produktbild, 2 Bilder – groß öffnen. Ein Bild hier einfügen oder hineinziehen fügt es hinzu.')
  await page.locator('dialog.drawer').getByRole('button', { name: 'Schließen', exact: true }).click()
  // Compare: the picture buttons open large, with the count where there are several.
  await page.getByRole('checkbox', { name: /Nordhaus Arvika$/ }).check()
  await page.getByRole('checkbox', { name: /Fjell Kanto$/ }).check()
  await page.getByRole('button', { name: 'Vergleichen', exact: true }).click()
  const headPic = (name: string) => page.locator('table.compare thead th', { hasText: name }).locator('.head-pic')
  await expect(headPic('Arvika')).toHaveAccessibleName('Produktbild, 2 Bilder – groß öffnen.')
  await expect(headPic('Kanto')).toHaveAccessibleName('Produktbild – groß öffnen.')
  // Duels show the same picture button as Compare.
  const base = page.url().replace(/\/compare(\?.*)?$/, '')
  await page.goto(base + '/compare?mode=duel')
  await expect(page.getByRole('heading', { name: 'Duell' })).toBeVisible()
  await expect(headPic('Arvika')).toHaveAccessibleName('Produktbild, 2 Bilder – groß öffnen.')
  await expect(headPic('Linea')).toHaveAccessibleName('Produktbild – groß öffnen.')
  // Swipe: the first card still open to a verdict is Kanto.
  await page.goto(base + '/swipe')
  await expect(page.getByRole('heading', { name: 'Gefällt’s oder nicht?' })).toBeVisible()
  await expect(page.locator('.swipe-zoom')).toHaveAccessibleName('Produktbild – groß öffnen.')
  await context.close()
})

test('Ada keeps a comparison with a product and its picture', async () => {
  const { page } = ada
  // A new comparison opens at once; its start card asks for the name first.
  await page.getByRole('button', { name: 'New comparison' }).first().click()
  const start = page.getByRole('region', { name: 'Get started' })
  const name = start.getByLabel('Comparison name')
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('New comparison')
  await page.keyboard.type('Travel tripod')
  // Pasted from a chat: the link in Markdown, written twice, the second time with an escaped &.
  const goal =
    'A light tripod for travelling, always in the day bag. Ours is too bulky: [https://shop.example/tripod-big.html?a=1&b=2](https://shop.example/tripod-big.html?a=1\\&b=2)'
  await start.getByLabel('What are you looking for, and why?').fill(goal)
  await start.getByLabel('What are you looking for, and why?').blur()
  await expect(page.locator('input.title-input')).toHaveValue('Travel tripod')

  // Instead of an empty table, three steps: name, goal and budget, candidates, and, optionally, requirements.
  await accessible(page, 'start card')
  // A new comparison has no fields yet, so it shows no tab for them.
  await expect(page.getByRole('tab', { name: /Fields/ })).toHaveCount(0)
  await expect(start.getByRole('button', { name: /Add as product/ })).toHaveCount(1)
  await start.getByRole('button', { name: 'Add as product: shop.example' }).click()
  await expect(start.getByRole('button', { name: /Add as product/ })).toHaveCount(0)
  await expect(page.locator('table.grid tbody tr')).toHaveCount(1)
  await start.getByLabel('At most (€)').fill('80')
  await start.getByLabel('At most (€)').press('Enter')
  // A common criterion fills in its words; with a number it becomes a field with an automatic check.
  await start.getByRole('button', { name: 'Weight at most … kg' }).click()
  await expect(start.getByLabel('Requirement', { exact: true })).toBeFocused()
  await page.keyboard.type('1')
  await start.getByRole('button', { name: 'Add requirement' }).click()
  await start.getByLabel('Requirement', { exact: true }).fill('Load at least 2 kg')
  await start.getByRole('button', { name: 'Add requirement' }).click()
  // The card stays while one works in it, and says when all is there.
  await expect(start.getByText('Load at least 2 kg')).toBeVisible()
  await expect(page.getByRole('tab', { name: /Requirements/ })).toContainText('2')
  await expect(page.getByRole('tab', { name: /Fields/ })).toContainText('2')
  // With a candidate in, the start leads to swiping; ✕ keeps the table. The card has its own field
  // for candidates, so the table's add button does not float over it.
  await expect(start.getByRole('link', { name: 'Swipe' })).toBeVisible()
  await expect(page.locator('.quick-add-btn')).toHaveCount(0)
  await start.getByRole('button', { name: 'Close the start' }).click()
  await expect(start).toBeHidden()
  // One main action at the top: Swipe, as the product waits for a verdict; no duel with one product.
  await expect(page.locator('.topbar-actions').getByRole('link', { name: 'Swipe' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Duel' })).toHaveCount(0)
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await expect(page.getByRole('combobox', { name: 'Field: Weight at most 1' })).toHaveValue(/.+/)
  await expect(page.getByLabel('Value: Weight at most 1')).toHaveValue('1')
  await expect(page.getByLabel('Value: Load at least 2 kg')).toHaveValue('2')
  // Columns of one's own are fields, reached from the table's Columns.
  await page.getByRole('tab', { name: /^Products/ }).click()
  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('button', { name: 'Edit fields' }).click()
  await expect(page.getByRole('tab', { name: /^Fields/ })).toHaveAttribute('aria-selected', 'true')
  // The next purchase of the same kind starts with these fields and requirements, without the products.
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'New comparison like this' }).click()
  await expect(start.getByLabel('Comparison name')).toBeFocused()
  await expect(page.getByRole('tab', { name: /Requirements/ })).toContainText('2')
  await expect(page.getByRole('tab', { name: /^Products/ })).toContainText('0')
  for (const name of ['New comparison', 'Travel tripod']) {
    if (name === 'Travel tripod') await page.getByRole('link', { name: /Travel tripod/ }).click()
    await expect(page.locator('input.title-input')).toHaveValue(name)
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  }
  await expect(page.getByRole('heading', { name: 'No comparisons yet' })).toBeVisible()

  // With one's own AI, not connected: the request is copied, the answer pasted back, and its two
  // tables, requirements with rules and products with their values, go through the preview.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'New comparison' }).first().click()
  await expect(start.getByLabel('Comparison name')).toBeFocused()
  // Typing straight away is checked above; here the name is set as a whole.
  const ai = start.getByRole('region', { name: 'Optional with AI' })
  await expect(ai).toHaveCount(0)
  await start.getByLabel('Comparison name').fill('Tripod with AI')
  await start.getByLabel('Comparison name').press('Enter')
  // A name is enough for the AI, and what goes to it stands there. A budget is in the request also
  // when it was typed or taken out just before the click.
  await expect(ai.getByText('Goes to your AI:')).toBeVisible()
  const copyRequest = ai.getByRole('button', { name: 'Copy the request' })
  const copiedRequest = () => page.evaluate(() => navigator.clipboard.readText())
  // Also while saving takes long.
  await page.route('**/api/changes', async (route) => {
    await new Promise((r) => setTimeout(r, 300))
    await route.continue()
  })
  const stored = page.waitForResponse((r) => r.url().endsWith('/api/changes') && !!r.request().postData()?.includes('"budget":70'))
  for (const [typed, budget] of [
    ['90', '€90'],
    ['100', '€100'],
    ['', ''],
    ['70', '€70'],
  ]) {
    await page.evaluate(() => navigator.clipboard.writeText('-'))
    const box = (await copyRequest.boundingBox())!
    await start.getByLabel('At most (€)').fill(typed)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect.poll(copiedRequest).toContain('# Tripod with AI')
    const text = await copiedRequest()
    if (budget) expect(text).toContain(`Budget ≤ ${budget}`)
    else expect(text).not.toContain('Budget ≤')
  }
  // The last one is no longer slowed down, and still does not overtake those before it.
  await page.unrouteAll({ behavior: 'wait' })
  await stored
  // One that could not be saved still stands in the field, so the request has it; given up, it has not.
  await page.route('**/api/changes', (route) => route.abort())
  await start.getByLabel('At most (€)').fill('120')
  await copyRequest.click()
  await expect.poll(copiedRequest).toContain('Budget ≤ €120')
  await expect(start.getByLabel('At most (€)')).toHaveAttribute('aria-invalid', 'true')
  await page.unrouteAll({ behavior: 'wait' })
  await page.getByRole('dialog', { name: 'Not saved' }).getByRole('button', { name: 'Close' }).click()
  await start.getByLabel('At most (€)').press('Escape')
  await expect(start.getByLabel('At most (€)')).toHaveValue('70')
  await copyRequest.click()
  await expect.poll(copiedRequest).toContain('Budget ≤ €70')
  await start.getByLabel('What are you looking for, and why?').fill('A light tripod for travelling that carries a camera.')
  await start.getByLabel('What are you looking for, and why?').blur()
  // Writing keeps the hint closed.
  await start.getByLabel('What are you looking for, and why?').focus()
  await expect(start.locator('.tip-text').first()).toBeHidden()
  // … but pointing at its ⓘ shows it, right where one looks.
  const goalTip = start.locator('button.info-tip').first()
  await goalTip.hover()
  await expect(goalTip.locator('.tip-text')).toBeVisible()
  await expect(goalTip.locator('.tip-text')).toBeInViewport()
  // A tap opens and closes it (a phone has no hover), and Escape closes it.
  await goalTip.focus()
  await page.keyboard.press('Escape')
  await expect(goalTip.locator('.tip-text')).toBeHidden()
  await page.mouse.move(0, 0)
  await goalTip.click()
  await expect(goalTip.locator('.tip-text')).toBeVisible()
  await goalTip.click()
  await expect(goalTip.locator('.tip-text')).toBeHidden()
  await start.getByLabel('At most (€)').click()
  await copyRequest.click()
  await expect.poll(copiedRequest).toContain('A light tripod')
  const request = await copiedRequest()
  expect(request).toContain('# Tripod with AI')
  expect(request).toContain('A light tripod for travelling that carries a camera.')
  expect(request).toContain('| Priority | Requirement | Rule | Description |')
  await ai
    .getByLabel('Your AI’s answer')
    .fill(
      [
        'A good start.',
        '',
        '| Priority | Requirement | Rule | Description |',
        '| --- | --- | --- | --- |',
        '| Must | Carries at least 2 kg | Load capacity (kg) >= 2 | camera and lens |',
        '| Important | Short when packed | Packed length (cm) <= 35 | |',
        '| Wish | Colour known | Colour is filled in | |',
        '',
        '| Link | Brand | Model | Price | Load capacity (kg) | Packed length (cm) | Comments |',
        '| --- | --- | --- | --- | --- | --- | --- |',
        '| https://shop.example/grip-3 | Gripa | Flex 3 | 63 | 3 | 30.5 | sturdy |',
        '| https://shop.example/octo-2 | Octo | Two | 26 | 2 | 40 | |',
        '| https://shop.example/tall-1 | Tall | One | 95 | 4 | | |',
        '',
        'Which lens do you use most?',
      ].join('\n'),
    )
  await expect(ai.getByText('Its answer has 3 products and 3 requirements in tables.')).toBeVisible()
  // Nothing is read from a shop before it is taken: watched from here.
  const pages: string[] = []
  const onPage = (r: { url(): string }) => {
    if (r.url().includes('/api/product-image?')) pages.push(decodeURIComponent(r.url()))
  }
  page.on('request', onPage)
  await ai.getByRole('button', { name: 'Take its table' }).click()
  const criteria = page.getByRole('region', { name: 'What matters to you?' })
  const criterion = (text: string) => criteria.getByRole('listitem').filter({ hasText: text })
  await expect(criterion('Carries at least 2 kg')).toContainText('Load capacity ≥ 2 kg')
  // The budget is one of them, and says at once which product is too expensive.
  await expect(criterion('Budget ≤ €70')).toContainText('1 of 3: Tall One')
  // A rule about a field nobody has is not promised as an automatic check.
  await expect(criterion('Colour known')).toContainText('checked by hand')
  // Another choice shows its effect before anything is saved, and can be taken back.
  const level = (text: string) => criteria.getByRole('combobox', { name: `Priority: ${text}` })
  await expect(level('Short when packed')).toHaveValue('nice')
  await expect(criterion('Short when packed')).not.toContainText('of 3')
  // A must-have all of them meet says so, and its reason opens where one looks.
  await expect(criterion('Carries at least 2 kg')).toContainText('3 of 3')
  const reason = criterion('Carries at least 2 kg').locator('button.info-tip')
  await reason.click()
  await expect(reason.locator('.tip-text')).toHaveText('camera and lens')
  await expect(reason.locator('.tip-text')).toBeInViewport()
  await reason.click()
  // What is saved without having been asked for stands there without opening anything.
  await expect(page.locator('details.merge-fields')).not.toHaveAttribute('open')
  await expect(page.getByText('Also saved: Comments')).toBeVisible()
  // The products stand in groups, and one whose must-have is not known is not said to meet it.
  const group = (name: string) => page.getByRole('region', { name })
  await expect(group('Meets every must-have (2)').getByRole('listitem')).toHaveCount(2)
  await expect(group('Fails a must-have (1)')).toContainText('Tall One')
  await level('Short when packed').selectOption('Must have')
  await expect(group('Meets every must-have (1)')).toContainText('Gripa Flex 3')
  await expect(group('Fails a must-have (2)').locator('.merge-item', { hasText: 'Octo Two' })).toContainText('Short when packed')
  await expect(page.getByText('1 of 3 meet every must-have')).toBeVisible()
  // The box still belongs to its product after it moved, and the bar counts what is ticked.
  await page.getByRole('checkbox', { name: /Octo Two/ }).uncheck()
  await expect(page.getByText('1 of 2 meet every must-have')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add 2 products, 3 requirements' })).toBeVisible()
  await expect(group('Fails a must-have (2)')).toBeVisible()
  await page.getByRole('checkbox', { name: /Octo Two/ }).check()
  await expect(criterion('Short when packed')).toContainText('✕1 of 3: Octo Two')
  await expect(criterion('Short when packed')).toContainText('?1 of 3: Tall One')
  await level('Short when packed').selectOption('Leave out')
  await expect(page.getByText('Also saved: Packed length (cm), Comments')).toBeVisible()
  await expect(criterion('Short when packed')).not.toContainText('of 3')
  await level('Short when packed').selectOption('Must have')
  await level('Colour known').selectOption('Leave out')
  await accessible(page, 'preview with requirements')
  // Taking it reads each new product's page once, as for a pasted link.
  expect(pages).toEqual([])
  await page.getByRole('button', { name: 'Add 3 products, 2 requirements' }).click()
  await expect.poll(() => pages.filter((u) => /grip-3|octo-2|tall-1/.test(u)).length).toBe(3)
  page.off('request', onPage)
  await expect(page.getByRole('tab', { name: /Requirements/ })).toContainText('2')
  await expect(page.getByRole('tab', { name: /Products/ })).toContainText('3')
  await expect(page.getByRole('tab', { name: /Fields/ })).toContainText('2')
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await expect(page.getByLabel('Value: Carries at least 2 kg')).toHaveValue('2')
  await expect(page.getByLabel('Value: Short when packed')).toHaveValue('35')
  await expect(page.getByRole('combobox', { name: 'Priority: Short when packed' })).toHaveValue('must')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('heading', { name: 'No comparisons yet' })).toBeVisible()

  // A new comparison left without anything in it leaves nothing behind: closed or gone back from.
  await page.getByRole('button', { name: 'New comparison' }).first().click()
  await page.getByRole('button', { name: 'Close the start' }).click()
  await expect(page.getByRole('heading', { name: 'No comparisons yet' })).toBeVisible()
  await page.getByRole('button', { name: 'New comparison' }).first().click()
  await expect(page.getByRole('region', { name: 'Get started' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'No comparisons yet' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'No comparisons yet' })).toBeVisible()

  // The card can be closed, and the empty table takes its place.
  await page.getByRole('button', { name: 'New comparison' }).first().click()
  await expect(page.getByRole('region', { name: 'Get started' }).getByLabel('Comparison name')).toBeFocused()
  await page.getByRole('region', { name: 'Get started' }).getByLabel('Comparison name').fill('Kitchen cabinet')
  await page.keyboard.press('Enter')
  await expect(page.locator('input.title-input')).toHaveValue('Kitchen cabinet')
  await page.getByRole('button', { name: 'Close the start' }).click()
  await expect(page.getByRole('region', { name: 'Get started' })).toHaveCount(0)

  await page.getByPlaceholder(/shop link/).fill('Arvika')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toBeVisible()
  // A new entry carries the day it was found and a blue stripe for three days.
  await expect(page.locator('tr.is-new')).toHaveCount(1)
  await expect(page.locator('tr.is-new').getByText(new Date().toLocaleDateString('en-GB'))).toBeVisible()
  await accessible(page, 'comparison')

  // By default only products still in the running show; the steps below want to see all.
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.getByRole('button', { name: 'Only eligible' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Only eligible' }).click()
  await expect(page).toHaveURL(/chips=none/)
  await page.setViewportSize({ width: 390, height: 844 })

  // Installable app: a service worker that shows a friendly page without a connection.
  expect(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active))).toBe(true)
  await page.context().setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Propario ist gerade nicht erreichbar' })).toBeVisible()
  await page.context().setOffline(false)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  // A tall cabinet: 200×1400 px. It must fit its box, not cover the text below.
  await page.locator('.pimg input[data-pick=add]').setInputFiles({ name: 'cabinet.png', mimeType: 'image/png', buffer: png(200, 1400) })
  const picture = page.locator('.pimg-slide img').first()
  await expect(picture).toHaveAttribute('src', /^\/api\/images\/[0-9a-f-]{36}$/)
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await inside(picture, page.locator('.pimg-stage'))

  // In the details a click opens the pictures large: no preview on hover. The table has one.
  await page.locator('.pimg-stage').hover()
  await expect(page.locator('.thumb-preview')).toHaveCount(0)
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  await page.locator('tr', { hasText: 'Arvika' }).locator('.thumb').hover()
  await expect(page.locator('.thumb-preview img')).toBeVisible()
  await page.mouse.move(0, 0)
  await expect(page.locator('.thumb-preview')).toHaveCount(0)
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()

  /** Deletes the picture shown in the details; it asks first. */
  const deletePicture = async () => {
    await page.getByRole('button', { name: 'Edit picture' }).click()
    await page.getByRole('button', { name: 'Delete picture' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  }
  // A further picture (e.g. a dimension drawing): added; the gallery opens at the main picture,
  // steps on, and its menu makes another picture the main one. Escape closes only the gallery.
  const mainSrc = await picture.getAttribute('src')
  await page.locator('.pimg input[data-pick=add]').setInputFiles({ name: 'drawing.png', mimeType: 'image/png', buffer: png(600, 300) })
  await expect(page.locator('.pimg-slide')).toHaveCount(2)
  // A swipe on the pictures shows the next picture, not the next product.
  const titleBefore = await page.locator('#drawer-title').textContent()
  await page.locator('.pimg-track').evaluate((el) => el.scrollTo({ left: el.clientWidth, behavior: 'instant' }))
  await expect(page.getByRole('button', { name: 'Show picture 2' })).toHaveAttribute('aria-current', 'true')
  await page.locator('.pimg-stage').evaluate((el) => {
    const at = (x: number) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: 200 })]
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: at(300), changedTouches: at(300) }))
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: at(120) }))
  })
  await expect(page.locator('#drawer-title')).toHaveText(titleBefore!)
  await page.getByRole('button', { name: 'Show picture 1' }).click()
  await expect(page.getByRole('button', { name: 'Show picture 1' })).toHaveAttribute('aria-current', 'true')
  // With a mouse, arrows at the picture's edges step too – and do not open the gallery.
  await expect(page.locator('.pimg-nav.prev')).toBeHidden()
  await page.locator('.pimg-nav.next').click()
  await expect(page.getByRole('button', { name: 'Show picture 2' })).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.pimg-nav.next')).toBeHidden()
  await page.locator('.pimg-nav.prev').click()
  await expect(page.getByRole('button', { name: 'Show picture 1' })).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('dialog.gallery')).toBeHidden()
  await page.locator('.pimg-stage').click()
  await expect(page.locator('dialog.gallery')).toBeVisible()
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  // A swipe in the gallery changes the picture, not the product.
  const productTitle = await page.locator('#drawer-title').textContent()
  await page.locator('.gallery-inner').evaluate((el) => {
    const at = (x: number) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 })]
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: at(300), changedTouches: at(300) }))
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: at(120) }))
  })
  await expect(page.locator('.gallery-count')).toHaveText('2/2')
  await expect(page.locator('#drawer-title')).toHaveText(productTitle!)
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.gallery-count')).toHaveText('2/2')
  // The menu from the details is in the gallery too, for the picture shown. The picture made the
  // main one goes to the front and stays in view.
  const gallery = page.locator('dialog.gallery', { has: page.locator('.gallery-count') })
  const edit = async (entry: string) => {
    await gallery.getByRole('button', { name: 'Edit picture' }).click()
    await gallery.locator('.menu-list').getByRole('button', { name: entry }).click()
  }
  await edit('Main picture')
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  await gallery.getByRole('button', { name: 'Edit picture' }).click()
  await expect(gallery.locator('.menu-list').getByRole('button', { name: 'Main picture' })).toHaveAttribute('aria-pressed', 'true')
  await accessible(page, 'gallery')
  await page.keyboard.press('Escape')
  await expect(gallery.locator('.menu-list')).toHaveCount(0)
  // A dialog opened from the menu keeps its arrow keys, and Escape closes only that dialog.
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.gallery-count')).toHaveText('2/2')
  await gallery.getByRole('button', { name: 'Edit picture' }).click()
  // Adding from here opens the file picker, though its input sits in the details behind the gallery.
  const chooser = page.waitForEvent('filechooser')
  await gallery.getByRole('button', { name: 'Add picture' }).click()
  await chooser
  await expect(page.locator('.gallery-notes')).toHaveCount(0)
  await edit('For 3D')
  await expect(page.locator('.pview')).toBeVisible()
  await page.locator('.pview').getByRole('button', { name: 'Side', exact: true }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.gallery-count')).toHaveText('2/2')
  await page.keyboard.press('Escape')
  await expect(page.locator('.pview')).toBeHidden()
  await expect(gallery).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog.gallery')).toBeHidden()
  await expect(page.locator('dialog.drawer')).toBeVisible()
  await expect(picture).not.toHaveAttribute('src', mainSrc!)
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await page.locator('.pimg-stage').click()
  await edit('Main picture')
  await expect(page.locator('.gallery-count')).toHaveText('1/2')
  await page.keyboard.press('Escape')
  await expect(picture).toHaveAttribute('src', mainSrc!)
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await deletePicture()
  await expect(page.locator('.pimg-slide')).toHaveCount(1)

  // Ctrl+V anywhere in the details adds a picture – two quick pastes add two; the main picture
  // is never replaced. A paste into a text field stays text.
  const paste = (target: string, width: number) =>
    page.locator(target).evaluate((el, b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, png(width, 200).toString('base64'))
  await paste('#drawer-title', 400)
  await paste('#drawer-title', 500)
  await expect(page.locator('.pimg-slide')).toHaveCount(3)
  await expect(picture).toHaveAttribute('src', mainSrc!)
  // The one marked as the drawing goes to the end and stays in view.
  const second = await page.locator('.pimg-slide img').nth(1).getAttribute('src')
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await page.getByRole('button', { name: 'Edit picture' }).click()
  await page.getByRole('button', { name: 'Dimension drawing' }).click()
  await expect(page.locator('.pimg-slide img').nth(2)).toHaveAttribute('src', second!)
  await expect(page.getByRole('button', { name: 'Show picture 3' })).toHaveAttribute('aria-current', 'true')
  await paste('dialog.drawer textarea >> nth=0', 300)
  await expect(page.locator('.pimg-slide')).toHaveCount(3)
  for (const n of [3, 2]) {
    await page.getByRole('button', { name: `Show picture ${n}` }).click()
    await deletePicture()
    await expect(page.locator('.pimg-slide')).toHaveCount(n - 1)
  }
  await expect(page.locator('.pimg-slide')).toHaveCount(1)

  // An upright further picture – stored larger than the main one – fits the gallery whole on a
  // laptop, and the magnifier enlarges it in the middle instead of pushing it to the left.
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.locator('.pimg input[data-pick=add]').setInputFiles({ name: 'tall.png', mimeType: 'image/png', buffer: png(300, 1400) })
  await expect(page.locator('.pimg-slide')).toHaveCount(2)
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await page.locator('.pimg-stage').click()
  const stage = page.locator('.gallery-stage')
  const shown = page.locator('.gallery-picture img')
  await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalHeight)).toBeGreaterThan(640)
  await inside(shown, stage)
  const drawnWidth = await shown.evaluate((img: HTMLImageElement) => (img.naturalWidth * img.clientHeight) / img.naturalHeight)
  await page.getByRole('button', { name: 'Show at full size' }).click()
  const [z, s] = [(await shown.boundingBox())!, (await stage.boundingBox())!]
  expect(z.width).toBeGreaterThan(drawnWidth * 2)
  expect(Math.abs(z.x + z.width / 2 - (s.x + s.width / 2)), 'enlarged picture centred').toBeLessThan(2)
  await page.getByRole('button', { name: 'Fit to the screen' }).click()
  await inside(shown, stage)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Show picture 2' }).click()
  await deletePicture()
  await expect(page.locator('.pimg-slide')).toHaveCount(1)
  // A single picture is no scroll region, whatever widths the layout rounds to.
  await expect(page.locator('.pimg-track')).toHaveCSS('overflow-x', 'clip')
  // Not even a script can scroll it: it is no scroll container at all (once the layout has
  // followed the removal; in the same frame it may still hold the old picture's offset).
  await expect.poll(() => page.locator('.pimg-track').evaluate((el) => ((el.scrollLeft = 8), el.scrollLeft))).toBe(0)
  await page.setViewportSize(size)
  await accessible(page, 'further pictures')

  // Excluding asks for a kind of reason (filterable) and optional details.
  await page.getByRole('button', { name: 'Excluded', exact: true }).click()
  await page.getByRole('combobox', { name: 'Reason', exact: true }).selectOption('size')
  await page.getByLabel('Details (optional)').fill('too deep')
  await page.getByLabel('Details (optional)').press('Tab')
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Reason', exact: true })).toHaveValue('size')

  // Whoever adds a product found it.
  await expect(page.getByRole('combobox', { name: 'Found by' })).toHaveValue('Ada')
  // The rarer basics wait folded under More details.
  await expect(page.getByLabel('GTIN / EAN')).toBeHidden()
  await page.locator('dialog.drawer summary', { hasText: 'More details' }).click()

  // Price with its date, the GTIN, and links to look the product up elsewhere (no tracking codes).
  await page.getByLabel('Price', { exact: true }).fill('249')
  await page.getByLabel('GTIN / EAN').fill('4006381 333931')
  await page.getByLabel('Manufacturer part no.').click()
  await expect(page.getByText(/^As of /)).toBeVisible()
  await expect(page.getByLabel('GTIN / EAN')).toHaveValue('4006381333931')
  await expect(page.getByRole('link', { name: 'Geizhals' })).toHaveAttribute('href', 'https://geizhals.de/?fs=4006381333931')
  await expect(page.getByRole('link', { name: 'Stiftung Warentest' })).toHaveAttribute('rel', 'noopener noreferrer')
  // Price searches sit with the offers, tests with tests and reviews.
  await expect(page.locator('.section', { has: page.getByRole('heading', { name: /^Offers/ }) }).getByRole('link', { name: 'Geizhals' })).toBeVisible()
  await expect(
    page.locator('.section', { has: page.getByRole('heading', { name: /^Tests & reviews/ }) }).getByRole('link', { name: 'Stiftung Warentest' }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Amazon' })).toHaveAttribute('href', 'https://www.amazon.de/s?k=4006381333931')

  // Offers: the first one starts from the product's price; a cheaper total becomes the price.
  await page.getByRole('button', { name: 'Offer', exact: true }).click()
  await expect(page.getByLabel('Price, offer 1')).toHaveValue('249')
  await page.getByRole('button', { name: 'Offer', exact: true }).click()
  await page.getByLabel('Shop, offer 2').fill('Shop B')
  await page.getByLabel('Price, offer 2').fill('199')
  await page.getByLabel('Shipping, offer 2').fill('5')
  await page.getByLabel('Shipping, offer 2').press('Tab')
  await expect(page.getByText('Best €204')).toBeVisible()
  await expect(page.getByLabel('Price', { exact: true })).toHaveValue('204')

  // An outside rating: a known source brings its scale, the value is converted to 0–100.
  await page.getByRole('button', { name: 'Source', exact: true }).click()
  await page.getByLabel('Source, entry 1').fill('Amazon')
  await page.getByLabel('Source, entry 1').press('Tab')
  await expect(page.getByLabel('Scale, source 1')).toHaveValue('stars5')
  await page.getByLabel('Rating, source 1').fill('4.5')
  await page.getByLabel('Rating, source 1').press('Tab')
  await expect(page.getByText('Product: 90/100 from 1 source')).toBeVisible()
  await accessible(page, 'product details')
  await page.keyboard.press('Escape')

  // The same link again – in another spelling – makes no second entry; the existing one opens.
  const countRows = () => page.locator('table.grid tbody tr').count()
  const addLink = async (url: string) => {
    await page.getByRole('button', { name: 'Add product' }).first().click()
    await page.getByPlaceholder(/shop link/).fill(url)
    await page.keyboard.press('Enter')
    await expect(page.locator('dialog.drawer')).toBeVisible()
    await page.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
    await expect(page.locator('dialog.drawer')).toBeHidden()
  }
  await addLink('https://shop.example/regal-1.html')
  await expect.poll(countRows).toBe(2)
  await addLink('https://www.shop.example/regal-1.html/?utm_source=mail')
  await expect.poll(countRows).toBe(2)

  // Side by side, the large view adds and deletes pictures too, and the column shows it at once.
  await page
    .getByRole('checkbox', { name: /^Select for comparison: / })
    .nth(0)
    .check()
  await page
    .getByRole('checkbox', { name: /^Select for comparison: / })
    .nth(1)
    .check()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  const column = page.locator('table.compare thead th', { hasText: 'Arvika' })
  const large = page.locator('dialog.gallery')
  const editLarge = async (entry: string) => {
    await large.getByRole('button', { name: 'Edit picture' }).click()
    await large.locator('.menu-list').getByRole('button', { name: entry }).click()
  }
  await expect(column.locator('.head-pic')).toHaveAccessibleName('Product picture – open large.')
  // Nothing is pasted while no picture is open: there it would be unclear whose it is.
  await paste('body', 610)
  await column.locator('.head-pic').click()
  await expect(page.locator('.gallery-count')).toHaveText('1/1')
  const picked = page.waitForEvent('filechooser')
  await editLarge('Add picture')
  await (await picked).setFiles({ name: 'more.png', mimeType: 'image/png', buffer: png(620, 300) })
  await expect(column.locator('.head-count')).toHaveText('2')
  await paste('dialog.gallery .gallery-head', 630)
  await expect(column.locator('.head-count')).toHaveText('3')
  for (const left of [2, 1]) {
    await large.locator('.gallery-thumb').last().click()
    await editLarge('Delete picture')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.locator('.gallery-count')).toHaveText(`${left}/${left}`)
  }
  await expect(column.locator('.head-count')).toHaveCount(0)
  // Closed before the job is done: what it says stands below the picture.
  await page.route('**/api/images**', async (route) => {
    await new Promise((done) => setTimeout(done, 500))
    await route.abort()
  })
  await paste('dialog.gallery .gallery-head', 640)
  await page.keyboard.press('Escape')
  await expect(column.getByRole('alert')).toHaveText('The image could not be loaded.')
  await page.unroute('**/api/images**')
  await accessible(page, 'side by side with a message')
  await column.locator('.head-notes').getByRole('button', { name: 'Close' }).click()
  await expect(column.locator('.head-notes')).toHaveCount(0)
  await expect(column.locator('.head-pic')).toBeFocused()
  // The only picture deleted elsewhere while it is large: the view closes, takes no paste any
  // more and does not open by itself with the next picture.
  const elsewhere = await page.context().newPage()
  await elsewhere.goto(page.url().replace(/\/compare.*$/, ''))
  await elsewhere.locator('table.grid tbody tr', { hasNotText: 'Arvika' }).locator('.name-model').click()
  const addThere = (width: number) =>
    elsewhere.locator('.pimg input[data-pick=add]').setInputFiles({ name: 'only.png', mimeType: 'image/png', buffer: png(width, 300) })
  const deleteThere = async () => {
    await elsewhere.getByRole('button', { name: 'Edit picture' }).click()
    await elsewhere.getByRole('button', { name: 'Delete picture' }).click()
    await elsewhere.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  }
  const other = page.locator('table.compare thead th:not(.rowhead)', { hasNotText: 'Arvika' }).locator('.head-pic')
  await addThere(650)
  await other.click()
  await expect(page.locator('.gallery-count')).toHaveText('1/1')
  await deleteThere()
  await expect(other).toHaveCount(0)
  await expect(large).toHaveCount(0)
  await column.locator('.head-pic').click()
  await paste('dialog.gallery .gallery-head', 660)
  await expect(column.locator('.head-count')).toHaveText('2')
  await expect(other).toHaveCount(0)
  await large.locator('.gallery-thumb').last().click()
  await editLarge('Delete picture')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.locator('.gallery-count')).toHaveText('1/1')
  await page.keyboard.press('Escape')
  await addThere(670)
  await expect(other).toHaveCount(1)
  await expect(large).toHaveCount(0)
  await deleteThere()
  await expect(other).toHaveCount(0)
  await elsewhere.close()
  // Back, not the link: the table keeps showing excluded products.
  await page.goBack()
  await expect.poll(countRows).toBe(2)
  await page.getByRole('button', { name: 'Clear selection' }).click()

  // A shop that refuses automated access (some answer with a bot check): the app says so instead
  // of staying silent, and takes what the address itself names – without any further request.
  await page.route('**/api/product-image?**', (route) => route.fulfill({ status: 422, json: { error: 'blocked' } }))
  await addLink('https://www.moebel.example/p/nordhaus-sideboard-mit-led-beleuchtung-in-landhaus-stil-1-st-AB12CD34/?variationId=AB12CD34EF')
  await page.unroute('**/api/product-image?**')
  await expect(page.getByText(/^Taken from the address instead/)).toBeVisible()
  // Its details name the refusal and the next step, also when opened again.
  await page.getByRole('button', { name: 'Nordhaus Sideboard mit Led Beleuchtung in Landhaus Stil', exact: true }).click()
  await expect(page.locator('dialog.drawer').getByText('The shop refused Propario')).toBeVisible()
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('checkbox', { name: /Select for comparison: Nordhaus Sideboard/ }).check()
  await deleteSelected(page)
  await page.getByRole('button', { name: 'Delete for good' }).click()
  await expect.poll(countRows).toBe(2)

  // The selection opens as a small menu of coloured choices; an excluded row is washed in red.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('button', { name: 'Selection: Open' }).last().click()
  await page.locator('.candidate-menu').getByRole('button', { name: 'Excluded' }).click()
  await expect(page.locator('tr.is-excluded')).toHaveCount(1)
  await accessible(page, 'excluded row')
  await page.getByRole('button', { name: 'Selection: Excluded' }).click()
  await page.locator('.candidate-menu').getByRole('button', { name: 'Open' }).click()
  await expect(page.locator('tr.is-excluded')).toHaveCount(0)

  // Selected products can be deleted – after asking twice.
  await page.getByRole('checkbox', { name: 'Select for comparison: shop.example' }).check()
  await deleteSelected(page)
  await expect(page.getByRole('heading', { name: 'Really delete?' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete for good' }).click()
  await expect.poll(countRows).toBe(1)

  // A rule on the price shows in the price column itself; its header filters by the verdict.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await page.getByLabel('Requirement', { exact: true }).fill('Budget')
  await page.getByRole('button', { name: 'Add requirement' }).click()
  await page.getByRole('button', { name: 'Add check' }).click()
  await page.getByLabel('Value: Budget', { exact: true }).fill('250')
  await page.getByLabel('Value: Budget', { exact: true }).press('Tab')
  await page.getByRole('tab', { name: /Products/ }).click()
  await expect(page.locator('td.req-pass')).toHaveCount(1)
  await expect(page.locator('.req-bar-row')).toHaveText(/Must.*1\/1/)
  const rule = page.getByRole('button', { name: /Budget\): showing all/ })
  await rule.click() // only met
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Budget\): showing only met/ }).click() // only not met
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /Budget\): showing only not met/ }).click() // all again
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toBeVisible()
  // The budget is a must for every product; the price says how far it is from it.
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await page.getByLabel('At most', { exact: true }).fill('300')
  await page.getByLabel('At most', { exact: true }).press('Tab')
  await expect(page.getByRole('combobox', { name: 'Priority: At most' })).toHaveValue('must')
  // An optional minimum with its own priority; as a must it blocks a product that is too cheap.
  await page.getByLabel('At least (optional)', { exact: true }).fill('250')
  await page.getByLabel('At least (optional)', { exact: true }).press('Tab')
  await page.getByRole('combobox', { name: 'Priority: At least (optional)' }).selectOption('must')
  await expect(page.getByText(/Your own price rule \(“Budget”\)/)).toBeVisible()
  await accessible(page, 'budget')
  await page.getByRole('tab', { name: /Products/ }).click()
  await expect(page.getByText('€46 below the minimum')).toBeVisible()
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await page.getByLabel('At least (optional)', { exact: true }).fill('')
  await page.getByLabel('At least (optional)', { exact: true }).press('Tab')
  await page.getByRole('tab', { name: /Products/ }).click()
  // Short under the price, with the column's rule mark; the sentence is its tooltip.
  await expect(page.getByTitle('€96 under budget')).toHaveText('−€96*')
  // An own price rule moves into the budget with one click (after a question), and is gone.
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await page.getByRole('button', { name: 'Take “Budget” into the budget' }).click()
  await page.getByRole('button', { name: 'Take into budget' }).click()
  await expect(page.getByLabel('At most', { exact: true })).toHaveValue('250')
  await expect(page.getByRole('button', { name: /Take “Budget”/ })).toHaveCount(0)
  await page.getByLabel('At most', { exact: true }).fill('300')
  await page.getByLabel('At most', { exact: true }).press('Tab')
  await page.getByRole('tab', { name: /Products/ }).click()
  await expect(page.getByTitle('€96 under budget')).toHaveText('−€96*')
  // A product can be the price reference instead.
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await page.locator('dialog.drawer').getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Use as price reference' }).click()
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
  // Short under the price: the reference itself is "Ref.", its sentence the tooltip.
  await expect(page.locator('.price-cell').getByTitle('Ref. (price reference)')).toHaveText('Ref.')
  await accessible(page, 'comparison with rules')

  // Quick filters toggle; the advanced query filters by any field and says what went wrong.
  await page.getByRole('button', { name: 'Favourites' }).click()
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Favourites' }).click()
  await page.getByRole('button', { name: 'Advanced' }).click()
  const queryBox = page.getByLabel('Filter query')
  await queryBox.fill('Price < 250 AND Found by = Ada')
  await expect(page.getByText('1 of 1 products match')).toBeVisible()
  await expect(page).toHaveURL(/q=Price/)
  await queryBox.fill('Price > 250')
  await expect(page.getByRole('button', { name: 'Arvika', exact: true })).toHaveCount(0)
  await queryBox.fill('Depth < 40')
  await expect(page.getByText(/No field called “Depth”/)).toBeVisible()
  await accessible(page, 'advanced filter')
  await queryBox.fill('')
  await page.getByRole('button', { name: 'Advanced' }).click()

  // Double-click on a column's edge: as narrow as the header and values allow, nothing cut off.
  const col = page.locator('col[data-col="retailer"]')
  const before = await col.evaluate((c: HTMLElement) => parseFloat(c.style.width))
  await page.locator('th[data-fit="retailer"] .resizer').dblclick()
  await expect.poll(() => col.evaluate((c: HTMLElement) => parseFloat(c.style.width))).not.toBe(before)
  const label = page.locator('th[data-fit="retailer"] .th-sort > span').first()
  expect(await label.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
})

test('Ada moves rows and decides by swiping', async () => {
  const { page } = ada
  await page.getByRole('button', { name: 'Add product' }).first().click()
  await page.getByPlaceholder(/shop link/).fill('Borre')
  await page.keyboard.press('Enter')
  const names = () => page.locator('table.grid tbody .name-model').allTextContents()
  await expect.poll(names).toEqual(['Arvika', 'Borre'])

  // The handle moves a row with the keyboard as well as by dragging.
  await page.getByRole('button', { name: 'Move Borre' }).focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(names).toEqual(['Borre', 'Arvika'])
  const handle = page.getByRole('button', { name: 'Move Borre' })
  const target = page.locator('table.grid tbody tr').nth(1)
  const from = (await handle.boundingBox())!
  const to = (await target.boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2, to.y + to.height - 4, { steps: 8 })
  await page.mouse.up()
  await expect.poll(names).toEqual(['Arvika', 'Borre'])

  // Columns move by dragging their header, or with Alt+arrow keys on it.
  const heads = () => page.locator('table.grid thead th[data-col] .th-sort > span:first-child').allTextContents()
  const [first, second] = await heads()
  await page.locator('table.grid thead th[data-col] .th-sort').first().focus()
  await page.keyboard.press('Alt+ArrowRight')
  await expect.poll(async () => (await heads()).slice(0, 2)).toEqual([second, first])
  await page.setViewportSize({ width: 1280, height: 800 })
  const a = (await page.locator('table.grid thead th[data-col]').nth(1).boundingBox())!
  const b = (await page.locator('table.grid thead th[data-col]').nth(0).boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + 4, b.y + b.height / 2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await heads()).slice(0, 2)).toEqual([first, second])
  await page.setViewportSize({ width: 390, height: 844 })

  // On a phone the quick filters fold away, and the fixed columns leave room for the others.
  await expect(page.getByRole('button', { name: 'Favourites' })).toBeHidden()
  await page.getByRole('button', { name: /^Filter/ }).click()
  await expect(page.getByRole('button', { name: 'Favourites' })).toBeVisible()
  await page.getByRole('button', { name: /^Filter/ }).click()
  const nameColumn = page.locator('table.grid thead th.col-name')
  const nameWidth = await nameColumn.evaluate((th) => th.getBoundingClientRect().width)
  // A picture people can still recognise (40 px), the rest of the screen for the data.
  expect(nameWidth).toBeLessThanOrEqual(150)
  expect(
    await page
      .locator('table.grid tbody .name-cell .thumb')
      .first()
      .evaluate((t) => t.getBoundingClientRect().width),
  ).toBeGreaterThanOrEqual(40)
  // A long name wraps (two lines at most) – it never makes the column wider.
  await page
    .locator('table.grid tbody .name-model')
    .first()
    .evaluate((b) => (b.textContent = 'Vitrine mit drei Schubladen und zwei Glastüren aus massivem Kiefernholz'))
  expect(await nameColumn.evaluate((th) => th.getBoundingClientRect().width)).toBe(nameWidth)
  // Scrolled sideways, only the pictures stay, so more of the data fits; at the left edge the names return.
  const wrap = page.locator('.project-page .table-wrap')
  const topName = page.locator('table.grid tbody .name-model').first()
  // 200: no button is half under the fixed column, which would count as too small a target.
  await wrap.evaluate((w) => (w.scrollLeft = 200))
  await expect(topName).toBeHidden()
  await expect(page.locator('table.grid tbody .name-cell .thumb').first()).toBeVisible()
  expect(await nameColumn.evaluate((th) => th.getBoundingClientRect().width)).toBeLessThanOrEqual(56)
  await accessible(page, 'table on a phone, scrolled sideways')
  await wrap.evaluate((w) => (w.scrollLeft = 0))
  await expect(topName).toBeVisible()
  expect(await nameColumn.evaluate((th) => th.getBoundingClientRect().width)).toBe(nameWidth)
  // Adding floats as a round button left of "Find and ask", where the thumb is; it opens above them.
  const add = (await page.getByRole('button', { name: 'Add product' }).boundingBox())!
  const ask = (await page.getByRole('button', { name: 'Find and ask' }).boundingBox())!
  expect(Math.abs(add.y - ask.y)).toBeLessThan(2)
  expect(add.x + add.width).toBeLessThan(ask.x)
  expect(add.width).toBeGreaterThanOrEqual(44)
  await page.getByRole('button', { name: 'Add product' }).first().click()
  await expect(page.getByPlaceholder(/shop link/)).toBeInViewport()
  expect((await page.locator('.quick-add-pop').boundingBox())!.y + 1).toBeLessThan(add.y)
  await page.keyboard.press('Escape')
  // The filter field, filter and columns in one row, right below the tabs.
  const tops = await Promise.all(
    [
      page.getByRole('searchbox', { name: 'Filter products…' }),
      page.getByRole('button', { name: /^Filter/ }),
      page.getByRole('button', { name: 'Columns' }),
    ].map(async (l) => (await l.boundingBox())!.y),
  )
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(8)
  const tabsBottom = (await page.getByRole('tablist').boundingBox())!
  expect(Math.min(...tops) - (tabsBottom.y + tabsBottom.height)).toBeLessThan(24)
  // The stage is the dot before the name; its menu names every stage.
  await page.getByRole('button', { name: /^Stage: / }).click()
  for (const name of ['Researching', 'Comparing', 'Decided', 'Purchased', 'Archived'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await accessible(page, 'table on a phone')
  // Selected, the bar shows symbols only: compare first, then ⋯ with the rest, closing last; all in one row.
  const boxes = page.locator('table.grid tbody input[type=checkbox]')
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  const bar = page.getByRole('region', { name: 'Side by side' })
  await expect(bar.getByText('2 selected')).toBeVisible()
  const barButtons = [
    bar.getByRole('button', { name: 'Compare', exact: true }),
    bar.getByRole('button', { name: 'More', exact: true }),
    bar.getByRole('button', { name: 'Clear selection' }),
  ]
  const barBoxes = await Promise.all(barButtons.map(async (b) => (await b.boundingBox())!))
  expect(barBoxes.map((b) => b.x)).toEqual([...barBoxes.map((b) => b.x)].sort((a, b) => a - b))
  expect(Math.max(...barBoxes.map((b) => b.y)) - Math.min(...barBoxes.map((b) => b.y))).toBeLessThan(4)
  expect(barBoxes[0].width).toBeLessThan(50)
  await barButtons[1].click()
  for (const name of ['Update details', 'Export', 'Delete']) await expect(bar.getByRole('button', { name, exact: true })).toBeInViewport()
  await accessible(page, 'selection on a phone')
  // Exporting the selection: a file with just those two products.
  await bar.getByRole('button', { name: 'Export', exact: true }).click()
  const exported = page.waitForEvent('download')
  await bar.getByRole('button', { name: '.json' }).click()
  const backup = JSON.parse((await import('node:fs')).readFileSync(await (await exported).path(), 'utf8'))
  expect(backup.products).toHaveLength(2)
  await barButtons[2].click()
  await expect(bar).toBeHidden()

  await page.getByRole('link', { name: 'Swipe' }).click()
  await expect(page.getByRole('heading', { name: 'Like it or not?' })).toBeVisible()
  await accessible(page, 'swipe')
  const card = page.locator('.swipe-media img')
  if (await card.count()) {
    await expect.poll(() => card.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    await inside(card, page.locator('.swipe-media'))
  }
  // A star of one's own right on the card; the picture opens large without casting a vote.
  const cardStar = page.locator('.swipe-card').getByRole('button', { name: 'Favourite' })
  await cardStar.click()
  await expect(cardStar).toHaveAttribute('aria-pressed', 'true')
  if (await card.count()) {
    await expect(page.locator('.swipe-zoom')).toHaveAccessibleName('Product picture – open large.')
    await page.locator('.swipe-zoom').click()
    await expect(page.locator('dialog.gallery')).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await expect(page.locator('dialog.gallery')).toBeHidden()
    await expect(page.getByRole('status', { name: '0 of 2 decided' })).toBeVisible()
  }
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('status', { name: '1 of 2 decided' })).toBeVisible()
  await page.getByRole('button', { name: 'I don’t like it', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'All decided' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Arvika' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to the table' }).click()
  // The table shows each one's own verdict as its symbol.
  await expect(page.locator('.verdict-trigger.like')).toHaveCount(1)
  await expect(page.locator('.verdict-trigger.dislike')).toHaveCount(1)

  // A swipe in the wrong direction is put right in the details, where the verdict can be given too.
  await page
    .locator('table.grid tbody tr', { has: page.locator('.verdict-trigger.dislike') })
    .locator('.name-model')
    .click()
  // The details show one's own verdict as in the table; a tap opens the three choices.
  const verdict = page.locator('dialog.drawer .verdict-trigger')
  await expect(verdict).toHaveAccessibleName('Your verdict: I don’t like it')
  await verdict.click()
  await page
    .locator('.verdict-menu')
    .getByRole('button', { name: /^I like it/ })
    .click()
  await expect(verdict).toHaveAccessibleName('Your verdict: I like it')
  // Voting made it checked; the star is its own, for everyone.
  await expect(page.getByRole('group', { name: 'Selection' }).getByRole('button', { name: 'Checked' })).toHaveAttribute('aria-pressed', 'true')
  await page
    .locator('dialog.drawer')
    .getByRole('button', { name: /Favourite/ })
    .click()
  await expect(page.locator('dialog.drawer').getByRole('button', { name: /Favourite/ })).toHaveAttribute('aria-pressed', 'true')
  // The price shows its currency.
  await expect(page.locator('dialog.drawer .input-affix .affix')).toHaveText('€')
  await expect(page.getByRole('textbox', { name: 'Price', exact: true })).toBeVisible()
  // Every free-text field says what belongs in it.
  await expect(page.getByRole('textbox', { name: 'Comments', exact: true })).toHaveAccessibleDescription(/Everything else about this product/)
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveAccessibleDescription(/usually taken from the shop page/)
  await expect(page.getByText('Notes (seen by everyone in this comparison)')).toHaveCount(0)
  await accessible(page, 'details with verdict')
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.locator('.verdict-trigger.like')).toHaveCount(2)
  await expect(page.locator('.verdict-trigger.dislike')).toHaveCount(0)
  // The verdict is set right in the table too: only one's own shows; without one, neutral (paler).
  const trigger = page.locator('table.grid tbody tr').first().locator('.verdict-trigger')
  await expect(trigger).toHaveAccessibleName('Your verdict: I like it')
  await trigger.click()
  await page
    .locator('.verdict-menu')
    .getByRole('button', { name: /^I like it/ })
    .click()
  await expect(trigger).toHaveAccessibleName('Your verdict: none yet')
  await expect(trigger).toHaveClass(/unset/)
  await expect(trigger).not.toHaveClass(/neutral/)
  await trigger.click()
  await accessible(page, 'table with verdict menu')
  await page
    .locator('.verdict-menu')
    .getByRole('button', { name: /^I like it/ })
    .click()
  await expect(trigger).toHaveAccessibleName('Your verdict: I like it')

  // Duels are a knockout tournament. Two products: the final decides – and can become the decision.
  const tableUrl = page.url()
  await page.goto(tableUrl.replace(/\?.*$/, '') + '/compare?mode=duel')
  await expect(page.getByText('Which is better?')).toBeVisible()
  await expect(page.getByText('Final · Duel 1 of 1')).toBeVisible()
  const [leftName, rightName] = await page.locator('.duel-choices .duel-name').allTextContents()
  await accessible(page, 'duel')
  // The two products come first: the drawing to scale waits folded, and stays as one leaves it.
  await expect(page.locator('details.size-compare[open]')).toHaveCount(0)
  // A product's column grows to 360 px at most, so the values stay near their names.
  for (const w of await page.locator('table.compare thead th[scope=col]').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width)))
    expect(w).toBeLessThanOrEqual(361)
  // With two products there is no other duel to play first: nothing to skip.
  await expect(page.getByRole('button', { name: 'Later' })).toHaveCount(0)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByText('Your tournament is over.')).toBeVisible()
  await expect(page.locator('.podium .podium-1')).toContainText(rightName)
  await expect(page.locator('.confetti')).toBeAttached()
  await expect(page.locator('.ranking-table.why tbody tr').first()).toContainText(`Final: beat ${leftName}`)
  await accessible(page, 'tournament result')
  await expect(page.locator('.ranking-table tbody tr').first()).toContainText(rightName)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.duel-choices .duel-name')).toHaveText([leftName, rightName])
  await page.locator('.duel-choices .btn').first().click()
  await expect(page.locator('.ranking-table tbody tr').first()).toContainText(leftName)
  await page.getByRole('button', { name: `${leftName} as the decision` }).click()
  await expect(page.locator('.ranking-table tr.is-decision')).toContainText(leftName)
  // How everyone's tournaments become one ranking waits folded, as a picture of the steps.
  const how = page.locator('details.rank-flow')
  await expect(how.getByRole('listitem').first()).toBeHidden()
  await how.getByText('How the joint ranking comes about').click()
  await expect(how.getByRole('listitem')).toHaveCount(5)
  await expect(how).toContainText('Then the better average of the places')
  await accessible(page, 'how the joint ranking comes about')
  // A new tournament keeps the finished one, to be read again.
  await page.getByRole('button', { name: 'New tournament' }).click()
  await page.locator('dialog[open]').getByRole('button', { name: 'New tournament' }).click()
  await expect(page.getByRole('heading', { name: 'Earlier tournaments' })).toBeVisible()
  const earlier = page.locator('details.past-tournament')
  await expect(earlier).toHaveCount(1)
  await earlier.locator('summary').click()
  await expect(earlier).toContainText(leftName)
  await accessible(page, 'earlier tournament')
  // Played again, so the table has its places once more.
  await page.locator('.duel-choices .btn').first().click()
  await expect(page.locator('.ranking-table tbody tr').first()).toContainText(leftName)
  await page.goto(tableUrl)
  // The table now shows the place and is sorted by it; from "Place", the manual order can return.
  await expect(page.locator('table.grid tbody tr').first()).toContainText(leftName)
  await expect(page.locator('table.grid tbody tr').first().locator('.rank-cell')).toHaveText('1')
  await expect(page.locator('table.grid thead th[data-fit="rank"]')).toHaveAttribute('aria-sort', 'ascending')
  // A long name in the decision bar wraps: the page never gets wider than the phone, so the
  // floating buttons stay in sight and the details still fill the screen.
  const decision = page.locator('.decision-bar .decision-name')
  await decision.evaluate((b) => (b.textContent = 'Vitrine mit drei Schubladen und zwei Glastüren aus massivem Kiefernholz'))
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(page.getByRole('button', { name: 'Add product' }).first()).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Find and ask' })).toBeInViewport()
  await decision.click()
  await expect(page.locator('dialog.drawer')).toBeVisible()
  expect(await page.locator('dialog.drawer').boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 })
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  // On a wide screen the details stand in the middle.
  await page.setViewportSize({ width: 1280, height: 800 })
  await decision.click()
  await expect(page.locator('dialog.drawer')).toBeVisible()
  const sheet = (await page.locator('dialog.drawer').boundingBox())!
  expect(Math.abs(sheet.x - (1280 - sheet.x - sheet.width))).toBeLessThanOrEqual(1)
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })

  // Without a connection a change shows at once, is taken back when it cannot be saved, and the
  // app says so – it never waits with nothing happening.
  await page.locator('table.grid tbody .name-model').first().click()
  const selection = page.getByRole('group', { name: 'Selection' })
  const chosen = await selection.locator('[aria-pressed="true"]').textContent()
  await page.context().setOffline(true)
  await selection.getByRole('button', { name: 'Excluded' }).click()
  await expect(page.getByText('No connection to the server – the change was not saved.')).toBeVisible()
  await expect(selection.locator('[aria-pressed="true"]')).toHaveText(chosen!)
  await page.context().setOffline(false)
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()

  // Side by side: the best price green, the worst red, the distance to the best; more products join from there.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('button', { name: 'Price: —' }).click()
  await page.keyboard.type('300')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Add product' }).first().click()
  await page.getByPlaceholder(/shop link/).fill('Cleo')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  // Selecting as on a computer: Shift takes the range, either way; Ctrl on a row picks it without
  // opening or editing what was clicked.
  const ticks = page.locator('table.grid tbody input[type=checkbox]')
  await expect(ticks).toHaveCount(3)
  const picked = () => ticks.evaluateAll((all) => all.map((box) => (box as HTMLInputElement).checked))
  await ticks.nth(0).click()
  await ticks.nth(2).click({ modifiers: ['Shift'] })
  expect(await picked()).toEqual([true, true, true])
  await ticks.nth(1).click({ modifiers: ['Shift'] })
  expect(await picked()).toEqual([true, false, false])
  const rowNames = page.locator('table.grid tbody .name-model')
  await rowNames.nth(2).click({ modifiers: ['Control'] })
  expect(await picked()).toEqual([true, false, true])
  await expect(page.locator('dialog.drawer')).toBeHidden()
  await page.getByRole('button', { name: 'Clear selection' }).click()
  // After "select all" no range starts from an earlier row.
  await page.locator('table.grid thead input[type=checkbox]').check()
  await ticks.nth(0).click({ modifiers: ['Shift'] })
  expect(await picked()).toEqual([false, true, true])
  await page.getByRole('button', { name: 'Clear selection' }).click()
  // With nothing selected there is no range to extend.
  await rowNames.nth(2).click({ modifiers: ['Shift'] })
  expect(await picked()).toEqual([false, false, true])
  await page.getByRole('button', { name: 'Clear selection' }).click()
  await page.getByRole('checkbox', { name: 'Select for comparison: Arvika' }).check()
  await page.getByRole('checkbox', { name: 'Select for comparison: Borre' }).check()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await expect(page.locator('.num-cell.best').getByText('€204')).toBeVisible()
  await expect(page.locator('.num-cell.worst').getByText('€300')).toBeVisible()
  await expect(page.getByText('+€96 to the best')).toBeVisible()
  await accessible(page, 'side by side')
  await page.getByRole('button', { name: 'Product', exact: true }).click()
  await page
    .getByRole('menuitem', { name: 'Cleo' })
    .or(page.getByRole('button', { name: 'Cleo' }))
    .first()
    .click()
  await expect(page.locator('table.compare thead th[scope=col]')).toHaveCount(3)
  // The page ends where its content ends: nothing inside the scrolling table stretches it (a low
  // window, so the table scrolls in its box).
  const tall = page.viewportSize()!
  await page.setViewportSize({ width: tall.width, height: 420 })
  const ends = await page.evaluate(() => ({
    page: document.documentElement.scrollHeight,
    main: document.querySelector('main')!.getBoundingClientRect().bottom + scrollY,
  }))
  expect(ends.page).toBeLessThanOrEqual(Math.ceil(ends.main) + 1)
  // Scrolled to the end, the table's box fills the screen below the top bar: no empty space under it.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  const box = await page.evaluate(() => {
    const r = document.querySelector('.compare-wrap')!.getBoundingClientRect()
    return { top: r.top, gap: innerHeight - r.bottom, bar: document.querySelector('.topbar')!.getBoundingClientRect().bottom }
  })
  expect(box.gap).toBeLessThanOrEqual(24)
  expect(box.top).toBeGreaterThanOrEqual(box.bar)
  await page.setViewportSize(tall)

  // Back in the table, whichever way, the products last side by side are selected; a product taken
  // out is no step of its own, and the last one stays instead of an empty page.
  const columns = page.locator('table.compare thead th[scope=col]')
  await page.goBack()
  await expect.poll(picked).toEqual([true, true, true])
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await columns.filter({ hasText: 'Cleo' }).getByRole('button', { name: 'Remove from comparison' }).click()
  await expect(columns).toHaveCount(2)
  await page.locator('main .crumb').click()
  await expect(page.getByRole('checkbox', { name: 'Select for comparison: Cleo' })).not.toBeChecked()
  await expect.poll(async () => (await picked()).filter(Boolean).length).toBe(2)
  // A copy of the comparison starts with nothing selected.
  const original = page.url()
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  await page.locator('.menu-list').getByRole('button', { name: 'Duplicate' }).click()
  await expect(page).not.toHaveURL(original)
  await expect(page.getByRole('checkbox', { name: 'Select for comparison: Arvika' })).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'Clear selection' })).toHaveCount(0)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await page.goto(original)
  await page.getByRole('checkbox', { name: 'Select for comparison: Arvika' }).check()
  await page.getByRole('checkbox', { name: 'Select for comparison: Borre' }).check()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await columns.filter({ hasText: 'Borre' }).getByRole('button', { name: 'Remove from comparison' }).click()
  await expect(columns).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Remove from comparison' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Product', exact: true })).toBeVisible()
  await accessible(page, 'side by side with one product')
  await page.goBack()
  await expect(page.getByRole('checkbox', { name: 'Select for comparison: Arvika' })).toBeChecked()
  expect((await picked()).filter(Boolean)).toHaveLength(1)
  await page.getByRole('button', { name: 'Clear selection' }).click()

  // "Share → Propario" from another app: the link lands in the chosen comparison, once.
  const shared = '/share?title=Regal%20Cleo&text=Schau%20mal%3A%20https%3A%2F%2Fshop.example%2Fcleo-7.html'
  await page.goto(shared)
  await expect(page.getByRole('heading', { name: 'Add product' })).toBeVisible()
  await accessible(page, 'share target')
  await page.getByRole('button', { name: /Kitchen cabinet/ }).click()
  await expect(page.locator('dialog.drawer')).toBeVisible()
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\?product=/)
  // Nothing came from the shop: sharing says so, as pasting a link does.
  await expect(page.getByText(/^shop\.example: /)).toBeVisible()
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
  const before = await page.locator('table.grid tbody tr').count()
  await page.goto(shared)
  await page.getByRole('button', { name: /Kitchen cabinet/ }).click()
  await expect(page.locator('dialog.drawer')).toBeVisible()
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => page.locator('table.grid tbody tr').count()).toBe(before)
  // The shop cannot be read, so the shared title names the product. Tidy up for the steps that follow.
  await page.getByRole('checkbox', { name: /Select for comparison: .*Regal Cleo/ }).check()
  await deleteSelected(page)
  await page.getByRole('button', { name: 'Delete for good' }).click()

  // The "Add to Propario" bookmark: taken from Settings, run on a shop page, its product lands
  // in the chosen comparison with what the browser read there.
  const comparison = page.url()
  await page.goto('/settings')
  const bookmark = await page.getByRole('link', { name: 'Add to Propario' }).getAttribute('href')
  expect(bookmark).toMatch(/^javascript:/)
  await accessible(page, 'settings with the bookmark')
  const shop = await page.context().newPage()
  await shop.route('https://shop.example/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<title>Regal Mira</title><script type="application/ld+json">{"@type":"Product","name":"Regal Mira","offers":{"price":"79","priceCurrency":"EUR"}}</script>`,
    }),
  )
  await shop.goto('https://shop.example/mira.html')
  const opened = page.context().waitForEvent('page')
  await shop.evaluate(decodeURIComponent(bookmark!.slice('javascript:'.length)))
  const taken = await opened
  await expect(taken.getByText('shop.example · €79')).toBeVisible()
  await taken.getByRole('button', { name: /Kitchen cabinet/ }).click()
  await expect(taken.locator('dialog.drawer')).toBeVisible()
  await expect(taken.locator('dialog.drawer').getByRole('textbox', { name: 'Model' })).toHaveValue('Regal Mira')
  await taken.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
  await taken.getByRole('checkbox', { name: /Select for comparison: .*Mira/ }).check()
  await deleteSelected(taken)
  await taken.getByRole('button', { name: 'Delete for good' }).click()
  await taken.close()

  // A bookmark saved earlier mixes a page's products: its loose price does not count, and it is renewed right here.
  const oldPage = { url: 'https://shop.example/mira.html', html: '<meta itemprop="price" content="5"><meta itemprop="priceCurrency" content="EUR">' }
  await page.goto(`/share#page=${encodeURIComponent(JSON.stringify(oldPage))}`)
  await expect(page.getByText('Your bookmark is out of date')).toBeVisible()
  await expect(page.getByText('€5')).toHaveCount(0)
  await accessible(page, 'a page from an older bookmark')
  await page.getByRole('button', { name: 'Set up the bookmark' }).click()
  const renewing = page.getByRole('dialog', { name: 'Set up the bookmark' })
  await expect(renewing.getByText('Delete the old bookmark, then drag')).toBeVisible()
  await expect(renewing.getByRole('button', { name: 'Copy bookmark address' })).toBeVisible()
  await accessible(page, 'renewing the bookmark')

  // A page the server cannot read: the details say what to do in the picture's place, and the
  // bookmark offers to complete that very product.
  await page.goto(comparison)
  await page.getByRole('button', { name: 'Add product' }).first().click()
  await page.locator('.quick-add input').fill('https://shop.example/regal-luna-eiche.html')
  await page.keyboard.press('Enter')
  const details = page.locator('dialog.drawer')
  await expect(details.getByText('Picture and price are missing')).toBeVisible()
  await expect(details.getByRole('link', { name: 'Open product page' })).toHaveAttribute('href', 'https://shop.example/regal-luna-eiche.html')
  await accessible(page, 'details with the shop page step')
  await details.getByRole('button', { name: 'Set up the bookmark' }).click()
  const setup = page.getByRole('dialog', { name: 'Set up the bookmark' })
  await expect(setup.getByRole('button', { name: 'Copy bookmark address' })).toBeVisible()
  // The steps are in sight, not covered by the ⓘ text: the mouse still is where it opened the dialog.
  await expect(setup.locator('.tip-text')).toBeHidden()
  await accessible(page, 'setting up the bookmark')
  await setup.getByRole('button', { name: 'Close' }).click()
  await shop.goto('https://shop.example/regal-luna-eiche.html')
  const openedAgain = page.context().waitForEvent('page')
  await shop.evaluate(decodeURIComponent(bookmark!.slice('javascript:'.length)))
  const completing = await openedAgain
  await expect(completing.getByRole('heading', { name: 'Complete this product' })).toBeVisible()
  await accessible(completing, 'completing a product')
  await completing.getByRole('button', { name: /Regal Luna Eiche/ }).click()
  await expect(completing.locator('dialog.drawer').getByRole('textbox', { name: 'Price' })).toHaveValue(/79/)
  await expect(completing.getByText('Picture and price are missing')).toHaveCount(0)
  await completing.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()
  await completing.getByRole('checkbox', { name: /Select for comparison: .*Luna/ }).check()
  await deleteSelected(completing)
  await completing.getByRole('button', { name: 'Delete for good' }).click()
  await completing.close()
  await shop.close()
  await page.goto(comparison)

  // One "Export" entry opens the formats.
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  // One short row of formats, each named by its extension.
  const formats = page.getByRole('group', { name: 'Export' }).getByRole('button')
  await expect(formats).toHaveText(['.xlsx', '.ods', '.csv', '.json'])
  await expect(page.getByRole('button', { name: '.csv' })).toHaveAccessibleDescription('Products as a table (.csv)')
  await accessible(page, 'export formats')
  await page.keyboard.press('Escape')

  // "Find and ask", bottom right. Without AI: the shops' search for the comparison's name.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Find and ask' }).click()
  const panel = page.getByRole('dialog', { name: 'Find and ask' })
  await expect(panel.getByRole('searchbox', { name: 'Search for' })).toBeFocused()
  await panel.getByRole('searchbox', { name: 'Search for' }).fill('wall cabinet')
  await expect(panel.getByRole('link', { name: 'Geizhals' })).toHaveAttribute('href', 'https://geizhals.de/?fs=wall%20cabinet')
  await expect(panel.getByRole('link', { name: 'idealo' })).toHaveAttribute('target', '_blank')
  await expect(panel.getByRole('link', { name: 'Google' })).toHaveAttribute('href', 'https://www.google.com/search?udm=28&q=wall%20cabinet')
  // Used and deals too; eBay and Kleinanzeigen search up to the price given.
  await panel.getByRole('textbox', { name: 'Up to (€)' }).fill('300')
  await expect(panel.getByRole('link', { name: 'Kleinanzeigen' })).toHaveAttribute('href', 'https://www.kleinanzeigen.de/s-preis::300/wall-cabinet/k0')
  await expect(panel.getByRole('link', { name: 'eBay' })).toHaveAttribute('href', /_udhi=300$/)
  await expect(panel.getByRole('link', { name: 'mydealz' })).toHaveAttribute('href', 'https://www.mydealz.de/search?q=wall%20cabinet')
  // With one's own AI, on its own tab: a request for more products …
  await panel.getByRole('tab', { name: 'Ask AI' }).click()
  await expect(panel.getByRole('tab', { name: 'Ask AI' })).toHaveAttribute('aria-selected', 'true')
  await expect(panel.getByRole('searchbox', { name: 'Search for' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Copy product search', exact: true }).click()
  await expect(page.getByText('Copied – paste it into the AI you use.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Suggest up to 5 more products')
  // … or one's own question; the comparison goes with it, without names of people.
  await panel.getByRole('textbox', { name: 'Your question' }).fill('Which is the quietest?')
  await panel.getByRole('button', { name: 'Copy question', exact: true }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('# Kitchen cabinet')
  expect(copied).toContain('Which is the quietest?')
  expect(copied).toContain('### Arvika')
  // One's own AI is off unless switched on in Settings: then the panel only copies.
  await expect(panel.getByText('Or connect your AI and ask right here:')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: 'Ask question' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Find and ask' })).toBeFocused()

  // The AI answers with the table from the copy: one product changed, one new. Pasted back, the
  // first updates its product and the second is added – after a preview.
  const tableLines = copied.slice(copied.indexOf('## Products as a table')).split('\n')
  const header = tableLines.find((l) => l.startsWith('| '))!
  const cols = header.split('|').map((c) => c.trim())
  const arvikaRow = tableLines.find((l) => /\| Arvika \|/.test(l))!.split('|')
  arvikaRow[cols.indexOf('Price')] = ' 244 '
  const newRow = cols.map((c) => (c === 'Model' ? ' Dora ' : c === 'Price' ? ' 299 ' : c === '' ? '' : ' '))
  const answer = `Here is the updated table:\n\n${header}\n${tableLines[tableLines.indexOf(header) + 1]}\n${arvikaRow.join('|')}\n${newRow.join('|')}\n\nGood luck!`
  // Pasted back right in the panel. Which chat opens after copying is this device's choice. An
  // answer with neither table nor links is turned away; product links in it can be ticked and
  // added (Propario then reads each page itself); a table opens the preview, already read.
  await page.getByRole('button', { name: 'Find and ask' }).click()
  await panel.getByRole('tab', { name: 'Ask AI' }).click()
  const openIn = panel.getByRole('combobox', { name: 'Open in' })
  await openIn.selectOption('ChatGPT')
  await expect(openIn).toHaveValue('ChatGPT')
  await openIn.selectOption({ label: 'Don’t open' })
  const pasteBox = panel.getByRole('textbox', { name: 'Its answer' })
  await pasteBox.fill('Arvika fits best.')
  await expect(panel.getByText('No table and no product links in it.')).toBeVisible()
  await pasteBox.fill('Look at https://shop.example/dora?utm_source=chatgpt.com and https://shop.example/edda.')
  await expect(panel.getByRole('group', { name: 'Links in the answer (2)' })).toBeVisible()
  await expect(panel.getByRole('checkbox', { name: /shop\.example \/dora$/ })).toBeChecked()
  await panel.getByRole('checkbox', { name: /edda/ }).uncheck()
  await expect(panel.getByRole('button', { name: 'Add 1 product' })).toBeEnabled()
  // Marked and copied from the chat's page, a table loses its format: said so, its links not offered.
  await pasteBox.fill('Link\n\nBrand\n\nModel\n\nPrice\n\nhttps://shop.example/dora')
  await expect(panel.getByText('A table broke in copying.')).toBeVisible()
  await expect(panel.getByRole('checkbox', { name: /dora/ })).toHaveCount(0)
  // A whole chat: its last criteria are read, the first can be chosen. A yes/no rule brings its
  // field; unticked, the requirement is checked by hand and the field stays out.
  const criteria = (rows: string) => `| Priority | Requirement | Rule |\n| --- | --- | --- |\n${rows}\n\n`
  await pasteBox.fill(
    `${criteria('| Must | First idea | |')}Better:\n\n${criteria('| Must | Closes gently | Soft close = yes |\n| Wish | Built well | Joint = dovetail |\n| Wish | Inside at most 40 cm | |\n| Wish | Price max. 80 | Theme: City |')}`,
  )
  await expect(panel.getByText('Its answer has 4 requirements in tables.')).toBeVisible()
  await panel.getByRole('button', { name: 'Take its table' }).click()
  const criteriaFrom = page.getByRole('combobox', { name: 'Requirements from' })
  await expect(criteriaFrom.locator('option:checked')).toHaveText('Closes gently … (4 rows)')
  // A check taken from the words is shown as it is saved, also beside a rule nobody understands.
  const proposed = (text: string) => page.locator('.crit', { hasText: text })
  await expect(proposed('Inside at most')).toContainText('≤ 40 cm')
  await expect(proposed('Price max. 80')).toContainText('≤ 80')
  await criteriaFrom.selectOption('First idea (1 row)')
  await expect(proposed('First idea')).toBeVisible()
  await expect(proposed('Closes gently')).toHaveCount(0)
  await criteriaFrom.selectOption('Closes gently … (4 rows)')
  await page.getByRole('checkbox', { name: 'new field “Joint”' }).uncheck()
  await expect(proposed('Built well')).toContainText('checked by hand')
  await accessible(page, 'requirements of an answer')
  // Another table: the field comes back, with the answer in it.
  await page.getByRole('button', { name: 'Other table' }).click()
  await expect(page.getByRole('textbox', { name: 'Table' })).toHaveValue(/Closes gently/)
  await page.goBack()
  await page.getByRole('button', { name: 'Find and ask' }).click()
  await panel.getByRole('tab', { name: 'Ask AI' }).click()
  // An AI proposes, it does not decide: its columns about that are left out, and it says so. The same
  // table pasted as one's own keeps them, and the preview shows them.
  const deciding =
    '| Link | Model | Price | Image | Selection | Exclusion reason | Purchased |\n|---|---|---|---|---|---|---|\n| https://shop.example/edda | Edda | 199 | https://pictures.example/edda.jpg?size=2 | excluded | too wide | yes |'
  await pasteBox.fill(deciding)
  await panel.getByRole('button', { name: 'Take its table' }).click()
  const edda = page.locator('.merge-item', { hasText: 'Edda' })
  await expect(page.getByText('Left out, you decide: Selection, Exclusion reason, Purchased')).toBeVisible()
  await expect(edda.locator('.pill')).toHaveCount(0)
  // Saving reads from these sites, so they are seen before.
  await expect(page.getByText('After saving, Propario reads from these sites once.')).toBeVisible()
  await expect(edda.getByText('shop.example', { exact: true })).toBeVisible()
  await expect(edda.getByText('Picture: pictures.example', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Other table' }).click()
  await page.getByRole('textbox', { name: 'Table' }).fill(`${deciding}\n| https://shop.example/lund | Lund | 299 | https://shop.example/lund.jpg | | | |`)
  await page.getByRole('button', { name: 'Read table' }).click()
  await expect(edda.locator('.pill')).toHaveText(['Excluded', 'Bought'])
  await expect(edda).toContainText('too wide')
  // A picture from the same site names it once.
  await expect(page.locator('.merge-item', { hasText: 'Lund' })).not.toContainText('Picture')
  await accessible(page, 'decisions of a table')
  await page.goBack()
  await page.getByRole('button', { name: 'Find and ask' }).click()
  await panel.getByRole('tab', { name: 'Ask AI' }).click()
  await pasteBox.fill(answer)
  await panel.getByRole('button', { name: 'Take its table' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1 new, 1 with changes' })).toBeVisible()
  await expect(page.locator('.merge-item.update')).toContainText('€244')
  await accessible(page, 'merge preview')
  await page.getByRole('button', { name: 'Add 1 product, update 1' }).click()
  await expect(page.getByText('1 added, 1 updated.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dora', exact: true })).toBeVisible()
  await expect(page.locator('table.grid tbody tr', { hasText: 'Arvika' })).toContainText('244')

  // In the details, ← → (or a swipe on a phone) step through the products in the table's order.
  await page.goto(page.url().replace(/\?.*$/, ''))
  await page.locator('table.grid tbody .name-model').first().click()
  const firstName = await page.locator('#drawer-title').textContent()
  await expect(page.locator('.step-count')).toHaveText(/^1\//)
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.step-count')).toHaveText(/^2\//)
  await expect(page.locator('#drawer-title')).not.toHaveText(firstName!)
  await expect(page.locator('#drawer-title')).toBeFocused()
  await page.getByRole('button', { name: 'Previous product' }).click()
  await expect(page.locator('#drawer-title')).toHaveText(firstName!)
  // A swipe to the left (a finger moving right to left) shows the next product.
  await page.locator('.drawer-inner').evaluate((el) => {
    const at = (x: number) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: 400 })]
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: at(300), changedTouches: at(300) }))
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: at(120) }))
  })
  await expect(page.locator('.step-count')).toHaveText(/^2\//)
  await accessible(page, 'stepping through products')
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close' }).click()

  // Requirements: a missing field is created from the requirement's words, the common priorities
  // come first, and a row moves into another group with the keyboard on its handle.
  await page.goto(page.url().replace(/\?.*$/, '') + '?tab=requirements')
  const addReq = async (label: string, category: string) => {
    await page.locator('form.quick-add input[aria-label="Requirement"]').fill(label)
    await page.locator('form.quick-add select[aria-label="Priority"]').selectOption('nice')
    await page.getByRole('button', { name: 'Add requirement' }).click()
    await expect(page.getByRole('textbox', { name: 'Requirement', exact: true }).last()).toHaveValue(label)
    // The add bar stays short; a category is given in the row.
    await page.getByLabel(`Category: ${label}`).fill(category)
    await page.getByLabel(`Category: ${label}`).press('Enter')
    await expect(page.locator('table.req-table tr.group th', { hasText: category })).toBeVisible()
  }
  await addReq('Maximale Tiefe 40 cm', 'Size')
  await page.getByRole('button', { name: 'New field “Tiefe” (cm)' }).click()
  await expect(page.getByLabel('Value: Maximale Tiefe 40 cm')).toHaveValue('40')
  await expect(page.getByRole('tab', { name: /Fields 1/ })).toBeVisible()
  // Fields are a table like the requirements: edited in place, moved by their handle.
  await page.getByRole('tab', { name: /Fields 1/ }).click()
  await expect(page.locator('table.fields-table tbody tr')).toHaveCount(1)
  await expect(page.getByLabel('Unit: Tiefe')).toHaveValue('cm')
  await page.getByLabel('When comparing: Tiefe').selectOption('lower')
  await expect(page.getByLabel('When comparing: Tiefe')).toHaveValue('lower')
  // A desktop has room for the whole table: nothing to scroll sideways.
  expect(await page.locator('.table-wrap:has(table.fields-table)').evaluate((w) => w.scrollWidth - w.clientWidth)).toBeLessThanOrEqual(1)
  // On a phone the handles fold away and the name stays in view; a requirement's row stays one
  // line high, because its description keeps a column of its own.
  const desk = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page
      .locator('table.fields-table tbody td:nth-child(1)')
      .first()
      .evaluate((td) => td.getBoundingClientRect().width),
  ).toBeLessThan(2)
  await page.getByRole('tab', { name: /^Requirements/ }).click()
  const reqRow = page.locator('table.req-table:not(.fields-table) tbody tr:not(.group)').first()
  expect(await reqRow.evaluate((tr) => tr.getBoundingClientRect().height)).toBeLessThan(80)
  expect(
    await page
      .locator('table.req-table:not(.fields-table) col')
      .nth(5)
      .evaluate((c) => c.getBoundingClientRect().width),
  ).toBeGreaterThan(150)
  await accessible(page, 'requirements on a phone')
  await page.setViewportSize(desk)
  await page.getByRole('tab', { name: /^Fields/ }).click()
  // The tab bar has nothing to scroll on a desktop, so no empty scroll bar.
  expect(await page.locator('.tabs').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true)
  await accessible(page, 'fields table')
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await addReq('Soft close', 'Comfort')
  // Two to choose from, nothing else.
  const prio = page.getByLabel('Priority: Soft close')
  await expect(prio.locator('option')).toHaveText(['Must have', 'Nice to have'])
  await page.getByRole('button', { name: 'Move Soft close' }).focus()
  await page.keyboard.press('ArrowUp')
  await expect(page.getByLabel('Category: Soft close')).toHaveValue('Size')
  await accessible(page, 'requirements table')

  // The start page points at what is new.
  await page.goto('/')
  // On a phone a comparison's ⋯ shows all its actions, Delete too (the card does not cut it off).
  const wide = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 844 })
  await page
    .getByRole('button', { name: /^Actions: / })
    .first()
    .click()
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  // Category and status fold behind the filter button; "Archived" is one of the statuses.
  const statuses = page.getByRole('group', { name: 'Status' })
  await expect(statuses).toBeHidden()
  await page.getByRole('button', { name: /^Filter/ }).click()
  await expect(statuses.getByRole('button', { name: 'Archived' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Show archived' })).toHaveCount(0)
  await accessible(page, 'start page filters on a phone')
  await page.setViewportSize(wide)
  await page
    .getByRole('link', { name: /\d+ new/ })
    .first()
    .click()
  await expect(page).toHaveURL(/chips=new/)
})

test('several products bought in one comparison, one retired, all in the list of what was bought', async () => {
  const { page } = ada
  await page.setViewportSize({ width: 1280, height: 800 })
  // A tripod, its spare and one not bought, as a table with a purchase date.
  const csv = 'Brand,Model,Price,Purchase date\nGripa,Flex 3,63,2026-11-20\nOcto,Two,26,2026-11-24\nPixa,Evo,30,\n'
  await page.goto('/import')
  await page.locator('input[type=file]').setInputFiles({ name: 'Tripods.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('link', { name: /^Tripods: 3 products/ }).click()
  // Newest purchase first, each with its date.
  const bought = page.locator('.decision-bar.purchased .bought-list li')
  await expect(bought).toHaveCount(2)
  await expect(bought.first()).toContainText('Two')
  await expect(bought.last()).toContainText('Flex 3')
  await expect(page.locator('table.grid tbody tr.is-bought')).toHaveCount(2)
  await expect(page.locator('table.grid tbody tr.is-bought .bought-tag').first()).toHaveText('Bought')
  await expect(page.locator('table.grid tbody tr:not(.is-bought)')).toContainText('Evo')
  await accessible(page, 'several bought')
  // Bought ones can leave the table; the filter stays with the comparison.
  await page.getByRole('button', { name: 'Hide bought' }).click()
  await expect(page.locator('table.grid tbody tr')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('table.grid tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Hide bought' }).click()
  await expect(page.locator('table.grid tbody tr')).toHaveCount(3)
  // The start page names the newest and how many more.
  await page.goto('/')
  const card = page.locator('.card-pick').filter({ hasText: '1 more bought' })
  await expect(card).toContainText('Two')
  // As a table, sorted: one row a comparison; view and order are kept for the next visit.
  await page.getByRole('button', { name: 'Show as table' }).click()
  await page.getByRole('button', { name: 'Sort: Last changed' }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Decided first' }).click()
  await expect(page.locator('table.home-table tbody tr').filter({ hasText: 'Tripods' })).toContainText('Two')
  await accessible(page, 'comparisons as a table')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Show as table' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Sort: Decided first' })).toBeVisible()
  await page.getByRole('button', { name: 'Show as table' }).click()
  await page.getByRole('button', { name: 'Sort: Decided first' }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Last changed' }).click()
  await page.getByRole('link', { name: 'Tripods' }).click()

  // Ordered, then here: the day it arrived is today, and the return deadline counts from it.
  const drawer = page.locator('dialog.drawer')
  await page.locator('table.grid tbody .name-model', { hasText: 'Evo' }).click()
  const status = drawer.getByRole('group', { name: 'Purchase status' })
  await status.getByRole('button', { name: 'Ordered' }).click()
  await drawer.getByLabel('Purchase date', { exact: true }).fill('2026-11-20')
  await drawer.getByLabel('Purchase date', { exact: true }).press('Enter')
  await status.getByRole('button', { name: 'Bought', exact: true }).click()
  const today = new Date()
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  await expect(drawer.getByLabel('Arrived on')).toHaveValue(iso(today))
  await expect(drawer.getByLabel('Return until')).toHaveValue(iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 14)))
  // Does it replace one? Retiring takes one click; the other stays in use (several Lego sets do).
  await expect(drawer.getByRole('button', { name: 'Retire Octo Two' })).toBeVisible()
  await drawer.getByRole('button', { name: 'Retire Gripa Flex 3' }).click()
  await expect(drawer.getByRole('status').filter({ hasText: 'Gripa Flex 3 is retired.' })).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Retire Gripa Flex 3' })).toHaveCount(0)
  await accessible(page, 'replaces one')
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
  // The old one stays in the table as a reference, grey, and leaves the bar.
  await expect(bought).toHaveCount(2)
  await expect(page.locator('table.grid tbody tr.is-retired .bought-tag')).toHaveText('Retired')
  await page.locator('table.grid tbody .name-model', { hasText: 'Flex 3' }).click()
  await expect(drawer.getByLabel('No longer in use since')).toHaveValue(iso(today))
  await expect(drawer.getByLabel('Purchase note')).toHaveValue('replaced by Pixa Evo')
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()

  // Everything bought in one list; the retired one only when asked for.
  await go(page, 'Bought')
  await expect(page.getByRole('heading', { name: 'Bought', level: 1 })).toBeVisible()
  await page.getByRole('searchbox').fill('Tripods')
  const list = page.locator('table.bought-table tbody tr')
  await expect(list).toHaveCount(2)
  await page.getByRole('button', { name: /^Show retired/ }).click()
  await expect(list).toHaveCount(3)
  await expect(list.filter({ hasText: 'Flex 3' }).locator('.bought-tag')).toHaveText('Retired')
  await accessible(page, 'bought')
  const fs = await import('node:fs')
  // The table as shown, for a spreadsheet: from the page's ⋯, as everywhere.
  const more = page.getByRole('button', { name: 'More', exact: true })
  await more.click()
  await page.locator('.menu-list').getByRole('button', { name: 'Export' }).click()
  const sheet = page.waitForEvent('download')
  await page.locator('.menu-list').getByRole('button', { name: '.csv', exact: true }).click()
  const sheetOut = fs.readFileSync(await (await sheet).path(), 'utf8')
  expect(sheetOut).toMatch(/^\ufeff"Product","Comparison","Status","Purchase date",/)
  expect(sheetOut.trim().split('\n')).toHaveLength(4)
  // The file for Homebox: retired archived, the comparison linked.
  await more.click()
  const download = page.waitForEvent('download')
  await page.locator('.menu-list').getByRole('button', { name: 'For Homebox (.csv)' }).click()
  const csvOut = fs.readFileSync(await (await download).path(), 'utf8')
  expect(csvOut.split('\r\n')[0]).toMatch(/^HB\.import_ref,HB\.name,/)
  expect(csvOut).toMatch(/,Gripa Flex 3,Gripa,Flex 3,.*,true,/)
  expect(csvOut).toMatch(/,Octo Two,Octo,Two,.*,false,/)
  // One's own AI gets the table with the question, copied here (no AI connected).
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Ask AI' }).click()
  const ask = page.getByRole('dialog', { name: 'Ask AI', exact: true })
  await ask.getByLabel('Open in').selectOption('')
  await ask.getByRole('textbox', { name: 'Your question' }).fill('Which warranty ends first?')
  await accessible(page, 'ask about what was bought')
  await ask.getByRole('button', { name: 'Copy question' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toMatch(/^# Bought\n\nWhich warranty ends first\?\n\n\| Product \| Comparison/)
  expect(copied).toContain('| Gripa Flex 3 | Tripods | Retired |')
  await ask.getByRole('button', { name: 'Close' }).click()
  await list.filter({ hasText: 'Two' }).getByRole('link', { name: 'Octo Two' }).click()
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()

  // With more than three the bar names the newest three and leads to all of them.
  const sets = ['Brand,Model,Price,Purchase date', ...[1, 2, 3, 4, 5].map((n) => `Klotz,Set ${n},10,2026-10-0${n}`)].join('\n')
  await page.goto('/import')
  await page.locator('input[type=file]').setInputFiles({ name: 'Brick sets.csv', mimeType: 'text/csv', buffer: Buffer.from(sets) })
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('link', { name: /^Brick sets: 5 products/ }).click()
  await expect(bought).toHaveCount(3)
  await expect(bought.first()).toContainText('Set 5')
  await accessible(page, 'many bought')
  await page.getByRole('link', { name: 'All bought' }).click()
  await expect(page.locator('table.bought-table tbody tr')).toHaveCount(5)
  // The comparison's name stays in the browser, also when the page is loaded again.
  expect(new URL(page.url()).search).toBe('')
  await page.reload()
  await expect(page.locator('table.bought-table tbody tr')).toHaveCount(5)
  await go(page, 'Bought')
  await expect(page.getByRole('searchbox')).toHaveValue('')

  // What you have, as a reference in the next comparison – a copy that is not bought twice.
  await page.goto('/import')
  await page.locator('input[type=file]').setInputFiles({ name: 'Travel.csv', mimeType: 'text/csv', buffer: Buffer.from('Brand,Model\nNordhaus,Mini\n') })
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('link', { name: /^Travel: 1 products/ }).click()
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Add what you have' }).click()
  const owned = page.getByRole('dialog', { name: 'What you have' })
  await owned.getByRole('searchbox').fill('Tripods')
  await expect(owned.getByRole('checkbox')).toHaveCount(3)
  await accessible(page, 'what you have')
  await owned.getByRole('checkbox', { name: /Gripa Flex 3/ }).check()
  await owned.getByRole('button', { name: 'Add 1 as reference' }).click()
  await expect(owned).toBeHidden()
  await expect(page.locator('table.grid tbody tr.is-owned .bought-tag')).toHaveText('Yours')
  await expect(page.locator('table.grid tbody tr.is-owned')).toContainText('Flex 3')
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Add what you have' }).click()
  await owned.getByRole('searchbox').fill('Tripods')
  await expect(owned.getByRole('checkbox')).toHaveCount(2)
  await owned.getByRole('button', { name: 'Cancel' }).click()
  await go(page, 'Bought')
  await expect(page.getByRole('heading', { name: 'Bought', level: 1 })).toBeVisible()
  await page.getByRole('searchbox').fill('Flex 3')
  await page.getByRole('button', { name: /^Show retired/ }).click()
  await expect(page.locator('table.bought-table tbody tr')).toHaveCount(1)

  // Moved, not copied: Evo leaves Tripods for Travel, with its purchase.
  await page.goto('/')
  await page.getByRole('link', { name: 'Tripods' }).click()
  await page.getByRole('checkbox', { name: /^Select for comparison: .*Evo$/ }).check()
  const bar = page.getByRole('region', { name: 'Side by side' })
  await bar.getByRole('button', { name: 'More', exact: true }).click()
  await bar.getByRole('button', { name: 'Move to …' }).click()
  const move = page.getByRole('dialog', { name: 'Move to which comparison?' })
  await expect(move.getByRole('button', { name: /^Tripods/ })).toHaveCount(0)
  await accessible(page, 'move')
  await move.getByRole('button', { name: /^Travel/ }).click()
  await expect(move).toBeHidden()
  await expect(page.getByText('1 product moved to “Travel”.')).toBeVisible()
  await expect(page.locator('table.grid tbody tr')).toHaveCount(2)
  await expect(page.locator('table.grid tbody')).not.toContainText('Evo')
  await page.goto('/')
  await page.getByRole('link', { name: 'Travel' }).click()
  await expect(page.locator('table.grid tbody tr.is-bought')).toContainText('Evo')

  for (const name of ['Travel', 'Tripods']) {
    await page.goto('/')
    await page.getByRole('link', { name }).click()
    await page.getByRole('button', { name: 'More', exact: true }).click()
    await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
})

test('a LEGO set: its number from the link, its details from Brickset only when asked', async () => {
  const { page } = ada
  await page.goto('/import')
  const csv = 'Brand,Model\nNordhaus,Arvika\n'
  await page.locator('input[type=file]').setInputFiles({ name: 'Mills.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.getByRole('link', { name: /^Mills: 1 products/ }).click()

  // lego.com refuses; Brickset (an invented set here) answers as the server passes it on.
  const facts = {
    name: 'LEGO 99123 Harbour Mill',
    specs: Object.entries({ Number: '99123-1', Name: 'Harbour Mill', Theme: 'Inventa', Pieces: '2345', Minifigs: '7 , all new', 'Age range': '18+' }).map(
      ([name, value]) => ({ name, value, table: true }),
    ),
  }
  const read: string[] = []
  let known = true
  let partsRead = false
  const answer = (route: Route) => {
    const target = new URL(route.request().url()).searchParams.get('url')!
    read.push(target)
    if (!target.startsWith('https://brickset.com/')) return route.fulfill({ status: 422, json: { error: 'blocked' } })
    if (target === 'https://brickset.com/inventories/99123-1')
      return route.fulfill({
        status: 422,
        json: partsRead ? { error: 'no-image', facts: { specs: [{ name: 'owl', value: '6' }] } } : { error: 'blocked' },
      })
    if (!known) return route.fulfill({ status: 404, json: { error: 'not-found' } })
    return route.fulfill({
      contentType: 'image/png',
      headers: { 'X-Product-Facts': Buffer.from(JSON.stringify(facts)).toString('base64url') },
      body: png(240, 160),
    })
  }
  await page.route('**/api/product-image?**', answer)
  const drawer = page.locator('dialog.drawer')
  await page.getByRole('button', { name: 'Add product' }).first().click()
  await page.getByPlaceholder(/shop link/).fill('https://www.lego.com/de-de/product/old-harbour-mill-99123')
  await page.keyboard.press('Enter')
  await expect(drawer.getByLabel('Manufacturer part no.')).toHaveValue('99123')
  await expect(drawer.getByRole('link', { name: 'Brickset' })).toHaveAttribute('href', 'https://brickset.com/sets/99123-1/')
  expect(read).toEqual(['https://www.lego.com/de-de/product/old-harbour-mill-99123'])

  // Asked first; "Keep as it is" changes nothing, not even the fields.
  // The box that says LEGO refused offers it first.
  await expect(drawer.getByText('The shop refused Propario')).toBeVisible()
  await drawer.locator('.page-step').getByRole('button', { name: 'Fill from Brickset' }).click()
  const ask = page.getByRole('dialog', { name: 'Take details from Brickset?' })
  await expect(ask).toContainText('Set 99123, “Harbour Mill”')
  await ask.getByRole('button', { name: 'Keep as it is' }).click()
  const fill = async () => {
    await drawer.getByRole('button', { name: 'More', exact: true }).first().click()
    await page.locator('.menu-list').getByRole('button', { name: 'Fill from Brickset' }).click()
  }
  await fill()
  await expect(ask).toContainText('Pieces: 2,345 (new field)')
  await expect(ask).toContainText('Other figures: could not be read (new field)')
  await expect(ask).toContainText('Subtheme: not stated (new field)')
  await accessible(page, 'take a set from Brickset')
  await ask.getByRole('button', { name: 'Keep as it is' }).click()
  await expect(drawer.getByText('Minifigures')).toHaveCount(0)
  await fill()
  await ask.getByRole('button', { name: 'Take it' }).click()
  await expect(page.getByText(/^Taken from Brickset: /)).toBeVisible()
  await expect(drawer.locator('.fact').filter({ hasText: 'Minifigures' })).toContainText('7')
  await expect(drawer.locator('.fact').filter({ hasText: 'Theme' }).first()).toContainText('Inventa')
  // The parts list refused: said so, and asking again later fills the field.
  await fill()
  await expect(page.getByText('Brickset is not answering for set 99123 right now.')).toBeVisible()
  partsRead = true
  await fill()
  await expect(ask).toContainText('Other figures: 6 owls')
  await ask.getByRole('button', { name: 'Take it' }).click()
  await expect(drawer.locator('.fact').filter({ hasText: 'Other figures' })).toContainText('6 owls')
  // The name the link gave stays, and so does the link.
  await expect(drawer.getByLabel('Model', { exact: true })).toHaveValue('Old Harbour Mill')
  await expect(drawer.getByLabel('Product link', { exact: true })).toHaveValue('https://www.lego.com/de-de/product/old-harbour-mill-99123')
  await fill()
  await expect(page.getByText('Brickset has nothing new on set 99123.')).toBeVisible()
  known = false
  await fill()
  await expect(page.getByText(/^Brickset has no page for set 99123\./)).toBeVisible()
  await page.unroute('**/api/product-image?**')

  // Another brand has no such entry.
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Arvika', exact: true }).click()
  await drawer.getByRole('button', { name: 'More', exact: true }).first().click()
  await expect(page.locator('.menu-list').getByRole('button', { name: 'Duplicate' })).toBeVisible()
  await expect(page.locator('.menu-list').getByRole('button', { name: 'Fill from Brickset' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()

  // A field that was removed stays removed; the Fields tab offers it again.
  await page.getByRole('tab', { name: /Fields/ }).click()
  await expect(page.getByRole('button', { name: /^LEGO:/ })).toHaveCount(0)
  await page
    .getByRole('row', { name: /Subtheme/ })
    .getByRole('button', { name: /Delete/ })
    .click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('button', { name: 'LEGO: Subtheme' }).click()
  await expect(page.getByRole('button', { name: /^LEGO:/ })).toHaveCount(0)
  // The price per piece came with them, calculated: 2,345 pieces.
  await expect(page.getByLabel('Factor: Price per piece')).toHaveValue('100')
  await accessible(page, 'a calculated field')
  // On a phone the whole calculation is within reach: the cell cuts off what does not fit.
  const cut = await page.locator('.formula-cell').evaluateAll((list) =>
    list.filter((x) => {
      const cell = x.closest('td')!.getBoundingClientRect()
      return [...x.querySelectorAll('select, input, button')].some((c) => c.getBoundingClientRect().right > cell.right + 1)
    }),
  )
  expect(cut).toHaveLength(0)

  // A requirement can ask for the brand; without a value it checks nothing yet.
  await page.getByRole('tab', { name: /Requirements/ }).click()
  await page.getByPlaceholder('e.g. Maximum depth').fill('Original LEGO')
  await page.getByRole('button', { name: 'Add requirement' }).click()
  await page.getByRole('button', { name: 'Add check' }).click()
  await page.getByLabel('Field: Original LEGO').selectOption({ label: 'Brand' })
  await page.getByLabel('Value: Original LEGO').fill('lego')
  await page.getByLabel('Value: Original LEGO').press('Enter')
  // Or only whether a field has a value: nothing to type.
  await page.getByPlaceholder('e.g. Maximum depth').fill('Price known')
  await page.getByRole('button', { name: 'Add requirement' }).click()
  await page.getByRole('button', { name: 'Add check' }).click()
  await page.getByLabel('Field: Price known').selectOption({ label: 'Price' })
  await page.getByLabel('Rule: Price known').selectOption({ label: 'is filled in' })
  await expect(page.getByLabel('Value: Price known')).toHaveCount(0)

  await page.getByRole('tab', { name: /Products/ }).click()
  await page.getByRole('button', { name: 'Old Harbour Mill', exact: true }).click()
  const perPiece = drawer.locator('.fact').filter({ hasText: 'Price per piece' }).locator('dd')
  await expect(perPiece).not.toContainText('ct')
  await drawer.getByLabel('Price', { exact: true }).fill('234.5')
  await drawer.getByLabel('Price', { exact: true }).press('Enter')
  await expect(perPiece).toContainText('10 ct')
  await expect(drawer.getByRole('button', { name: /^Original LEGO: Met/i })).toBeVisible()
  await expect(drawer.getByRole('button', { name: /^Price known: Met/i })).toBeVisible()
  // An entered value wins; cleared, the calculation is back.
  const enter = async (v: string) => {
    await perPiece.getByRole('button').click()
    await perPiece.getByRole('textbox').fill(v)
    await perPiece.getByRole('textbox').press('Enter')
  }
  await enter('9')
  await expect(perPiece).toContainText('9 ct')
  await enter('10')
  await enter('')
  await expect(perPiece).toContainText('= 10 ct')
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()

  // A choice field takes a subtheme it does not offer yet as a new choice, said before.
  await page.getByRole('tab', { name: /Fields/ }).click()
  const subtheme = page.getByRole('row', { name: /Subtheme/ })
  await subtheme.locator('select').first().selectOption('select')
  const choices = subtheme.getByLabel(/^Choices/)
  await choices.fill('Mills')
  await choices.press('Enter')
  known = true
  facts.specs.push({ name: 'Subtheme', value: 'Harbour', table: true })
  await page.route('**/api/product-image?**', answer)
  await page.getByRole('tab', { name: /Products/ }).click()
  await page.getByRole('button', { name: 'Old Harbour Mill', exact: true }).click()
  await fill()
  await expect(ask).toContainText('Subtheme: Harbour (new choice)')
  await ask.getByRole('button', { name: 'Take it' }).click()
  await expect(drawer.locator('.fact').filter({ hasText: 'Subtheme' })).toContainText('Harbour')
  await page.unroute('**/api/product-image?**')
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('tab', { name: /Fields/ }).click()
  await expect(choices).toHaveValue('Mills; Harbour')

  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
})

test('a comparison exported as .json comes back on the import page whole, its picture included', async () => {
  const { page } = ada
  // As another instance exports it: the picture travels inside the file.
  const project = { id: 'exported-tent', name: 'Exported tent', category: '' }
  const picture = `data:image/png;base64,${png(240, 160).toString('base64')}`
  const file = {
    app: 'propario',
    kind: 'project',
    schemaVersion: 1,
    exportedAt: '2026-11-27T17:31:00.000Z',
    projects: [project],
    properties: [],
    products: [{ id: 'exported-dora', projectId: project.id, brand: 'Nordhaus', model: 'Dora', url: 'https://shop.example/dora', image: picture }],
    requirements: [],
  }
  await page.goto('/import')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'propario-Exported_tent.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
  await page.getByRole('link', { name: 'Exported tent: 1 products, 0 requirements' }).click()
  const thumb = page.locator('table.grid tbody .name-cell .thumb img').first()
  await expect(thumb).toHaveAttribute('src', /^\/api\/images\//)
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('link', { name: 'Exported tent' })).toHaveCount(0)
})

test('Ada starts with the AI she connected, and can still paste an answer', async () => {
  const { page } = ada
  await expect(page.getByRole('heading', { name: 'Comparisons', exact: true })).toBeVisible()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  // No provider is called: the server's answers about it are given here.
  const table = (model: string) =>
    `| Priority | Requirement | Rule |\n| --- | --- | --- |\n| Must have | Light | Weight (g) <= 200 |\n\n| Link | Model | Price | Weight (g) |\n| --- | --- | --- | --- |\n| https://shop.example/${model} | ${model} | 40 | 150 |`
  let asked = ''
  await page.route('**/api/me/ai', (route) => route.fulfill({ json: { provider: 'anthropic', model: 'claude', keyHint: 'abcd' } }))
  // The list of models cannot be loaded at first: the section says why, and the model in use stays.
  let refused = 'key'
  await page.route('**/api/me/ai/models', (route) => route.fulfill({ status: 400, json: { error: 'ai', reason: refused, detail: '' } }))
  await page.route('**/api/ai/ask', async (route) => {
    asked = (route.request().postDataJSON() as { text: string }).text
    await route.fulfill({ json: { answer: `Two types.\n\n${table('Sonic-1')}` } })
  })
  await go(page, 'Settings')
  const aiSwitch = page.getByRole('group', { name: 'Ask your AI from Propario' })
  await aiSwitch.getByRole('button', { name: 'On, with an API key' }).click()
  await expect(page.getByText('key …abcd')).toBeVisible()
  const yourAi = page.getByRole('region', { name: 'Your AI' })
  await expect(yourAi.getByRole('alert')).toHaveText(/^Your provider rejected the API key/)
  refused = 'unreachable'
  await page.reload()
  await expect(yourAi.getByRole('alert')).toHaveText(/could not be reached|cannot be reached|no answer/i)
  await expect(yourAi.getByLabel('Model')).toHaveValue('claude')
  await expect(yourAi.getByRole('button', { name: 'Remove' })).toBeEnabled()
  await accessible(page, 'settings without the list of models')
  await page.unroute('**/api/me/ai/models')
  await page.route('**/api/me/ai/models', (route) => route.fulfill({ json: ['claude', 'claude-2'] }))
  await page.reload()
  await expect(yourAi.getByRole('option', { name: 'claude-2' })).toBeAttached()
  await expect(yourAi.getByRole('alert')).toHaveCount(0)

  await page.goto('/')
  await page.getByRole('button', { name: 'New comparison' }).first().click()
  const start = page.getByRole('region', { name: 'Get started' })
  await start.getByLabel('Comparison name').fill('Toothbrush')
  await start.getByLabel('Comparison name').press('Enter')
  const ai = start.getByRole('region', { name: 'Optional with AI' })
  const ask = ai.getByRole('button', { name: 'Ask Claude (Anthropic)' })
  // Opened again, too: that an AI is connected is known only a moment after the page is there.
  await expect(ask).toBeVisible()
  await page.reload()
  await expect(ask).toBeVisible()
  await expect(ai.getByText('Goes to your AI:')).toBeVisible()
  await accessible(page, 'start card with a connected AI')
  await start.getByLabel('At most (€)').fill('60')
  await ask.click()
  await expect(ai.getByText('Its answer has 1 product and 1 requirement in tables.')).toBeVisible()
  expect(asked).toContain('# Toothbrush')
  expect(asked).toContain('Budget ≤ €60')
  // Another AI, or no credit: copying brings the field for an answer here as well.
  await expect(ai.getByLabel('Your AI’s answer')).toHaveCount(0)
  await ai.getByRole('button', { name: 'Copy the request' }).click()
  await expect(ai.getByLabel('Your AI’s answer')).toBeVisible()
  await ai.getByLabel('Your AI’s answer').fill(table('Sonic-2'))
  await expect(ai.getByRole('button', { name: 'Take its table' })).toHaveCount(2)
  await ai.getByRole('button', { name: 'Take its table' }).first().click()
  await expect(page.locator('.merge-item', { hasText: 'Sonic-1' })).toBeVisible()
  await page.goBack()

  await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.locator('.menu-list').getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await go(page, 'Settings')
  await aiSwitch.getByRole('button', { name: 'Off' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Off' }).click()
  await expect(aiSwitch.getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true')
  await page.unroute('**/api/me/ai')
  await page.unroute('**/api/me/ai/models')
  await page.unroute('**/api/ai/ask')
})

test('Ada invites Grace, who joins and sees nothing that is not hers', async ({ browser }) => {
  const { page } = ada
  await go(page, 'Settings')
  // One's own AI: off until switched on; on, it is connected with an API key (no provider is
  // called in this story). Off again, nothing of it is left.
  await expect(page.getByRole('heading', { name: 'Your AI' })).toBeVisible()
  const aiSwitch = page.getByRole('group', { name: 'Ask your AI from Propario' })
  await expect(aiSwitch.getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('API key')).toHaveCount(0)
  await aiSwitch.getByRole('button', { name: 'On, with an API key' }).click()
  await expect(page.getByRole('button', { name: 'Claude (Anthropic)' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('API key')).toHaveAttribute('type', 'password')
  await expect(page.getByRole('button', { name: 'Connect' })).toBeDisabled()
  await expect(page.getByText(/does not include an API key/)).toBeVisible()
  await accessible(page, 'settings with your AI on')
  await aiSwitch.getByRole('button', { name: 'Off' }).click()
  await expect(page.getByLabel('API key')).toHaveCount(0)
  await accessible(page, 'settings')
  await expect(page.getByRole('link', { name: 'Source code' })).toHaveAttribute('href', 'https://github.com/schlatter/propario')
  await page.getByLabel('For whom (optional)').fill('Grace')
  await page.getByRole('button', { name: 'Create invitation' }).click()
  inviteLink = (await page.locator('.recovery-key.small-key').textContent())!.trim()
  expect(inviteLink).toMatch(/\/join\?invite=/)

  const context = await browser.newContext()
  const gpage = await context.newPage()
  await passkeyDevice(context, gpage)
  grace = { context, page: gpage }
  await gpage.goto(inviteLink)
  await gpage.getByLabel('Your name').fill('Grace')
  await gpage.getByRole('button', { name: 'Create passkey and join' }).click()
  await gpage.getByRole('button', { name: /saved it/ }).click()
  await expect(gpage.getByRole('heading', { name: 'No comparisons yet' })).toBeVisible()

  // The invitation works once.
  const other = await browser.newContext()
  const opage = await other.newPage()
  await passkeyDevice(other, opage)
  await opage.goto(inviteLink)
  await opage.getByLabel('Your name').fill('Mallory')
  await opage.getByRole('button', { name: 'Create passkey and join' }).click()
  await expect(opage.getByRole('alert')).toContainText('invalid, used or expired')
  await other.close()
})

test('shared for viewing, Grace sees the comparison and its picture and swipes for herself, but changes nothing shared', async () => {
  const { page } = ada
  await go(page, 'Comparisons')
  await page.getByRole('link', { name: 'Kitchen cabinet' }).click()
  await page.getByRole('button', { name: 'Share comparison' }).click()
  await accessible(page, 'share dialog')
  // Who may swipe is said behind ⓘ, below the title and whole inside the dialog; Escape closes
  // only the explanation, a second one the dialog.
  const dialog = page.getByRole('dialog', { name: 'Share comparison' })
  const tip = dialog.locator('button.info-tip').first()
  await tip.click()
  await expect(tip.locator('.tip-text')).toBeVisible()
  const [box, text] = await Promise.all([dialog.boundingBox(), tip.locator('.tip-text').boundingBox()])
  expect(text!.y).toBeGreaterThanOrEqual(box!.y)
  if (process.env.SHARE_SHOT) await page.screenshot({ path: process.env.SHARE_SHOT })
  await page.keyboard.press('Escape')
  await expect(tip.locator('.tip-text')).toBeHidden()
  await expect(dialog).toBeVisible()
  await page.getByLabel('Grace').selectOption('viewer')
  await page.getByRole('button', { name: 'Close' }).click()

  const g = grace.page
  await g.reload()
  await g.getByRole('link', { name: 'Kitchen cabinet' }).click()
  await expect(g.getByText('View only')).toBeVisible()
  const thumb = g.locator('.thumb img').first()
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
  await expect(g.getByRole('button', { name: 'Share comparison' })).toHaveCount(0)
  // A viewer has no button that adds, and hides excluded products only for herself.
  await expect(g.getByRole('button', { name: 'Add product' })).toHaveCount(0)
  // Nothing on the page, its tabs, its menu or the details offers a change; her own verdict and star do.
  const changes = g.locator(
    'main.project-page :is(input, textarea):read-write:not([type=search]), .topbar :is(input, textarea), main.project-page :is(.select, .cell-select):enabled, main.project-page .grip, .candidate-trigger, .matrix td button, .req-check button',
  )
  for (const tab of ['Requirements', 'Fields', 'Notes', 'Products']) {
    await g.getByRole('tab', { name: tab }).click()
    await expect(g.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true')
    await expect(changes, tab).toHaveCount(0)
  }
  await g.locator('.topbar-actions').getByRole('button', { name: 'More', exact: true }).click()
  await expect(g.locator('.menu-list').getByRole('button', { name: 'Duplicate' })).toBeVisible()
  await expect(g.locator('.menu-list').getByRole('button', { name: /^(Name & category|Archive|Delete)$/ })).toHaveCount(0)
  await g.keyboard.press('Escape')
  await g.locator('table.grid tbody .name-model').first().click()
  await expect(g.locator('dialog.drawer .drawer-body')).toBeVisible()
  await expect(changes, 'details').toHaveCount(0)
  await expect(g.locator('dialog.drawer').getByRole('button', { name: /^(More|Offer|Final decision|Bought|Ordered)$/ })).toHaveCount(0)
  await expect(g.locator('dialog.drawer .verdict-trigger')).toBeEnabled()
  await expect(g.locator('dialog.drawer').getByRole('button', { name: 'Favourite' })).toBeEnabled()
  await accessible(g, 'details for viewing only')
  await g.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  // Nor one that changes its pictures, in the details or the large view.
  await thumb.click()
  await expect(g.locator('dialog.drawer .pimg-slide img').first()).toBeVisible()
  await expect(g.getByRole('button', { name: 'Edit picture' })).toHaveCount(0)
  // Pasting a picture does nothing for a viewer: no new picture, no error, and the
  // stage does not invite her to paste or drop one.
  const slides = await g.locator('.pimg-slide').count()
  await expect(g.locator('.pimg-stage')).not.toHaveAttribute('aria-label', /Paste or drop/)
  const ignored = await g.locator('dialog.drawer').evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const data = new DataTransfer()
    data.items.add(new File([bytes], 'pasted.png', { type: 'image/png' }))
    return el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, png(400, 200).toString('base64'))
  expect(ignored).toBe(true)
  await expect(g.locator('.pimg-slide')).toHaveCount(slides)
  await expect(g.locator('.pimg-error')).toHaveCount(0)
  await g.locator('.pimg-stage').click()
  await expect(g.locator('dialog.gallery')).toBeVisible()
  await expect(g.getByRole('button', { name: 'Edit picture' })).toHaveCount(0)
  await g.keyboard.press('Escape')
  await g.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  // Nor in the large view from Side by side.
  const comparison = g.url().split('?')[0]
  await g
    .getByRole('checkbox', { name: /^Select for comparison: / })
    .nth(0)
    .check()
  await g
    .getByRole('checkbox', { name: /^Select for comparison: / })
    .nth(1)
    .check()
  await g.getByRole('button', { name: 'Compare', exact: true }).click()
  await g.locator('.head-pic').first().click()
  await expect(g.locator('dialog.gallery .gallery-title')).toBeVisible()
  await expect(g.getByRole('button', { name: 'Edit picture' })).toHaveCount(0)
  await g.goto(comparison)
  const hide = g.getByRole('button', { name: 'Hide excluded' })
  if (!(await hide.isVisible())) await g.locator('.filter-toggle').click()
  const was = await hide.getAttribute('aria-pressed')
  await hide.click()
  await expect(hide).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true')
  await expect(g.getByText(/read only|could not be saved/i)).toHaveCount(0)
  // Viewing includes judging for oneself: Grace swipes, and her verdict is kept by the server.
  await g.locator('.topbar-actions').getByRole('link', { name: 'Swipe' }).click()
  await expect(g.locator('.swipe-count')).toHaveText(/^0\//)
  await g.keyboard.press('ArrowRight')
  await expect(g.locator('.swipe-count')).toHaveText(/^1\//)
  await expect(g.getByText(/read only|could not be saved/i)).toHaveCount(0)
  await g.reload()
  await expect(g.locator('.swipe-count')).toHaveText(/^1\//)
})

test('a tab opened for Ada reads and saves nothing once Grace is signed in in the same browser', async ({ browser }) => {
  // One browser, first with Ada's session, then with Grace's: as after signing out and in from another tab.
  const context = await browser.newContext()
  await context.addCookies(await ada.context.cookies())
  const tab = await context.newPage()
  await tab.goto('/')
  await expect(tab.getByRole('link', { name: 'Kitchen cabinet' })).toBeVisible()
  await tab.getByRole('button', { name: 'New comparison' }).first().click()
  await tab.getByRole('textbox').first().fill('Written in the tab of Ada')
  await context.addCookies(await grace.context.cookies())
  const started = tab.waitForEvent('load')
  await tab.getByRole('textbox').first().press('Enter')
  await started
  await go(tab, 'Settings')
  await expect(tab.getByLabel('Your name')).toHaveValue('Grace')
  for (const { page } of [ada, grace]) expect(await (await page.request.get('/api/sync')).text()).not.toContain('Written in the tab of Ada')
  await context.close()
})

test('Ada invites Hedy from the comparison, who joins and has it right away', async ({ browser }) => {
  const { page } = ada
  await go(page, 'Comparisons')
  await page.getByRole('link', { name: 'Kitchen cabinet' }).click()
  await page.getByRole('button', { name: 'Share comparison' }).click()
  const dialog = page.getByRole('dialog', { name: 'Share comparison' })
  await dialog.getByText('Invite someone to join').click()
  await dialog.getByLabel('For whom (optional)').fill('Hedy')
  await dialog.getByRole('button', { name: 'Create invitation' }).click()
  const link = (await dialog.locator('.recovery-key.small-key').textContent())!.trim()
  await expect(dialog.getByRole('button', { name: 'Revoke' })).toBeVisible()
  await accessible(page, 'share dialog with an invitation')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()

  const context = await browser.newContext()
  const hedy = await context.newPage()
  await passkeyDevice(context, hedy)
  await hedy.goto(link)
  await hedy.getByLabel('Your name').fill('Hedy')
  await hedy.getByRole('button', { name: 'Create passkey and join' }).click()
  await hedy.getByRole('button', { name: /saved it/ }).click()
  await expect(hedy).toHaveURL(/\/p\//)
  await expect(hedy.getByText('View only')).toBeVisible()
  await context.close()
})

test('Ada asks Joan, who swipes and duels on her phone without an account, and both show in the comparison', async ({ browser }) => {
  const { page } = ada
  const headers = { origin: new URL(page.url()).origin }
  const me = ((await (await page.request.get('/api/session')).json()) as { user: { id: string } }).user.id
  const project = makeProject({ name: 'Reading chair', notes: 'Our secret notes' })
  const width = makeProperty(project.id, { name: 'Width', type: 'number', unit: 'cm' })
  const send = async (changes: object[]) => expect((await page.request.post('/api/changes', { headers, data: { changes } })).ok()).toBe(true)
  await send([
    { op: 'create', kind: 'projects', record: project },
    { op: 'create', kind: 'properties', record: width },
  ])
  const upload = await page.request.post(`/api/images?project=${project.id}`, { headers: { ...headers, 'content-type': 'image/png' }, data: png(60, 40) })
  const image = ((await upload.json()) as { path: string }).path
  const [alba, brisa, cosy] = ['Alba', 'Brisa', 'Cosy'].map((model, order) =>
    makeProduct(project.id, {
      model,
      order,
      price: 100 + order,
      image: order ? '' : image,
      values: { [width.id]: 70 + order },
      votes: order < 1 ? { [me]: 'like' } : {},
    }),
  )
  await send([alba, brisa, cosy].map((record) => ({ op: 'create', kind: 'products', record })))

  // The owner's side: a name, a link, and what a guest sees said beside it.
  await page.goto(`/p/${project.id}`)
  await page.getByRole('button', { name: 'Share comparison' }).click()
  const dialog = page.getByRole('dialog', { name: 'Share comparison' })
  await expect(dialog.locator('.tip-text').first()).toBeHidden()
  await dialog.getByText('Ask for an opinion').click()
  await dialog.getByLabel('Their name').fill('Joan')
  await dialog.getByRole('button', { name: 'Create guest link' }).click()
  const box = dialog.locator('.recovery-key.small-key')
  const link = (await box.textContent())!.trim()
  await accessible(page, 'share dialog with a guest')

  // Joan's side: only what docs/self-hosting.md says to open is asked for.
  const context = await browser.newContext()
  const joan = await context.newPage()
  const open = /^\/(guest|api\/guest(\/.*)?|assets\/.*|favicon\.svg)$/
  const outside: string[] = []
  context.on('request', (r) => {
    const { protocol, pathname } = new URL(r.url())
    if (protocol.startsWith('http') && !open.test(pathname)) outside.push(pathname)
  })
  await joan.goto(link)
  await expect(joan.getByRole('heading', { name: 'Hello Joan' })).toBeVisible()
  await expect(joan.getByText('Everyone in this comparison sees your verdicts and duels, as Joan (guest).')).toBeVisible()
  await accessible(joan, 'guest welcome')
  await joan.getByRole('button', { name: 'Start' }).click()
  await expect(joan.locator('.swipe-media img')).toHaveAttribute('src', /^blob:/)
  await expect(joan.getByRole('button', { name: 'Favourite' })).toHaveCount(0)
  await accessible(joan, 'guest card')
  // What the ⓘ says stands on the screen, not above it.
  await joan.locator('.guest-top .info-tip').click()
  await expect(joan.locator('.guest-top .tip-text')).toBeInViewport({ ratio: 1 })
  await joan.keyboard.press('Escape')

  // A verdict that cannot be saved comes back, and the page says so.
  await joan.route('**/api/guest', (route) => (route.request().method() === 'PUT' ? route.abort() : route.continue()))
  await joan.getByRole('button', { name: 'I like it' }).click()
  await expect(joan.getByText('the change was not saved')).toBeVisible()
  await expect(joan.locator('.swipe-count')).toHaveText(/^0\/3/)
  await expect(joan.locator('.swipe-card')).toHaveAttribute('aria-label', 'Alba')
  await joan.unroute('**/api/guest')
  for (const [verdict, count] of [
    ['I don’t like it', /^1\/3/],
    ['I like it', /2\/3/],
  ] as const) {
    await joan.getByRole('button', { name: verdict, exact: true }).click()
    await expect(joan.locator('.swipe-count')).toHaveText(count)
  }
  await joan.getByRole('button', { name: 'I like it', exact: true }).click()

  // One product is in the running: she is told to come back. Taken back, a card is there again.
  await expect(joan.getByText('Come back with this link until')).toBeVisible()
  await joan.getByRole('button', { name: 'Undo: Cosy' }).click()
  await expect(joan.locator('.swipe-card')).toHaveAttribute('aria-label', 'Cosy')
  await joan.getByRole('button', { name: 'Neutral' }).click()
  await expect(joan.getByText('Come back with this link until')).toBeVisible()
  await accessible(joan, 'guest done, no duel yet')

  // Ada stars another; back with the same link, the duel is there.
  await send([{ op: 'patch', kind: 'products', id: cosy.id, projectId: project.id, patch: { favorites: { [me]: true } } }])
  await joan.reload()
  await joan.getByRole('button', { name: 'On to duels' }).click()
  await expect(joan.getByText('Final · Duel 1 of 1')).toBeVisible()
  await expect(joan.locator('.duel-choices .duel-name')).toHaveText(['Alba', 'Cosy'])
  await accessible(joan, 'guest duel')
  await joan.locator('.duel-choices .btn').last().click()
  await expect(joan.getByText('Thank you, that was all!')).toBeVisible()
  await accessible(joan, 'guest result')
  const text = await joan.locator('body').innerText()
  for (const hidden of ['secret', 'Ada', 'Joint ranking']) expect(text).not.toContain(hidden)
  expect(outside).toEqual([])
  // Her browser keeps nothing of it.
  const kept = await joan.evaluate(async () => [
    localStorage.length,
    sessionStorage.length,
    (await indexedDB.databases()).length,
    (await caches.keys()).length,
    (await navigator.serviceWorker.getRegistrations()).length,
  ])
  expect(kept).toEqual([0, 0, 0, 0, 0])
  expect(await context.cookies()).toEqual([])

  // Both show in the comparison under her name.
  await page.goto(`/p/${project.id}`)
  await expect(page.getByRole('button', { name: /Joan \(guest\): I don’t like it/ }).first()).toBeVisible()
  await page.goto(`/p/${project.id}/compare?mode=duel`)
  await expect(page.getByRole('heading', { name: 'Result · Joan (guest)' })).toBeVisible()

  // A new link stops the old one, also in a page that is still open; the verdicts stay.
  await page.goto(`/p/${project.id}`)
  await page.getByRole('button', { name: 'Share comparison' }).click()
  await dialog.getByText('Ask for an opinion (1)').click()
  await dialog.getByLabel('Their name').fill('joan')
  await expect(dialog.getByRole('button', { name: 'Create guest link' })).toBeDisabled()
  await expect(dialog.getByText('Joan already has a link.')).toBeVisible()
  await dialog.getByRole('button', { name: 'New link: Joan' }).click()
  await page.getByRole('dialog', { name: 'New link for Joan?' }).getByRole('button', { name: 'New link' }).click()
  await expect(box).toBeVisible()
  const next = (await box.textContent())!.trim()
  expect(next).not.toBe(link)
  await joan.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(joan.getByRole('heading', { name: 'This link does not work' })).toBeVisible()
  await accessible(joan, 'guest link ended')
  // The new one opened in the same tab: only what stands after the # changes.
  await joan.goto(next)
  await expect(joan.getByText('Your duels are done too. Thank you!')).toBeVisible()

  // Removed, nothing of hers is left.
  await dialog.getByRole('button', { name: 'Remove: Joan' }).click()
  await page.getByRole('dialog', { name: 'Remove Joan?' }).getByRole('button', { name: 'Remove' }).click()
  await expect(dialog.getByRole('button', { name: 'Remove: Joan' })).toHaveCount(0)
  await expect(box).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('button', { name: /guest/ })).toHaveCount(0)
  await joan.reload()
  await expect(joan.getByRole('heading', { name: 'This link does not work' })).toBeVisible()
  await context.close()
  await send([{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }])
})

test('Joan, asked as a guest, joins with what she said, and a page open elsewhere shows her name', async ({ browser }) => {
  const { page } = ada
  const headers = { origin: new URL(page.url()).origin }
  const me = ((await (await page.request.get('/api/session')).json()) as { user: { id: string } }).user.id
  const project = makeProject({ name: 'Floor lamp', notes: 'Our notes' })
  const [alba, brisa] = ['Alba', 'Brisa'].map((model, order) => makeProduct(project.id, { model, order, votes: { [me]: 'like' } }))
  const changes = [{ op: 'create', kind: 'projects', record: project }, ...[alba, brisa].map((record) => ({ op: 'create', kind: 'products', record }))]
  expect((await page.request.post('/api/changes', { headers, data: { changes } })).ok()).toBe(true)
  const made = await page.request.post(`/api/projects/${project.id}/guests`, { headers, data: { name: 'Joan' } })
  const guestLink = ((await made.json()) as { link: string }).link
  const asGuest = { ...headers, 'propario-guest': guestLink.split('#')[1] }
  for (const data of [
    { product: alba.id, vote: 'like' },
    { product: brisa.id, vote: 'dislike' },
    { duel: { seeds: [alba.id, brisa.id], results: [[brisa.id, alba.id]] } },
  ])
    expect((await page.request.put('/api/guest', { headers: asGuest, data })).ok()).toBe(true)

  // Ada invites her from the guest's row, and reads there what changes.
  await page.goto(`/p/${project.id}`)
  await expect(page.getByRole('button', { name: /Joan \(guest\): I don’t like it/ }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Share comparison' }).click()
  const dialog = page.getByRole('dialog', { name: 'Share comparison' })
  await dialog.getByText('Ask for an opinion (1)').click()
  const row = dialog.getByRole('listitem').filter({ hasText: 'link works until' })
  await row.getByRole('button', { name: 'Invite to join: Joan' }).click()
  await expect(row.getByText('They see the whole comparison')).toBeVisible()
  await accessible(page, 'inviting a guest to join')
  await row.getByLabel('Access').selectOption('Can edit')
  await row.getByRole('button', { name: 'Create invitation' }).click()
  const box = row.locator('.recovery-key.small-key')
  const revoked = (await box.textContent())!.trim()
  await expect(row.getByRole('button', { name: 'Copy link' })).toBeFocused()
  await expect(row.getByText('Invited to join · Can edit')).toBeVisible()
  await accessible(page, 'a guest invited to join')
  // However far down, the way out stays in sight.
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 })
  // Taken back, the link goes too; the next one is for her.
  await row.getByRole('button', { name: 'Revoke: Joan' }).click()
  const question = page.getByRole('alertdialog').filter({ hasText: 'Revoke the invitation for Joan?' })
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(row.getByText('Invited to join · Can edit')).toBeVisible()
  await expect(row.getByRole('button', { name: 'Revoke: Joan' })).toBeFocused()
  await row.getByRole('button', { name: 'Revoke: Joan' }).click()
  await question.getByRole('button', { name: 'Revoke' }).click()
  await expect(box).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Invite to join: Joan' })).toBeFocused()
  await row.getByRole('button', { name: 'Invite to join: Joan' }).click()
  await row.getByRole('button', { name: 'Create invitation' }).click()
  const link = (await box.textContent())!.trim()
  expect(link).toMatch(/\/join\?invite=/)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()

  const context = await browser.newContext()
  const joan = await context.newPage()
  await passkeyDevice(context, joan)
  await joan.goto(revoked)
  await joan.getByLabel('Your name').fill('Joan')
  await joan.getByRole('button', { name: 'Create passkey and join' }).click()
  await expect(joan.getByText('This invitation link is invalid')).toBeVisible()
  await joan.goto(link)
  await expect(joan.getByText('What you said as a guest then stands under that name.')).toBeVisible()
  await joan.getByLabel('Your name').fill('Joan')
  await joan.getByRole('button', { name: 'Create passkey and join' }).click()
  await joan.getByRole('button', { name: /saved it/ }).click()
  await expect(joan).toHaveURL(new RegExp(`/p/${project.id}`))
  await expect(joan.getByText('View only')).toBeVisible()
  await joan.goto(`/p/${project.id}/compare?mode=duel`)
  await expect(joan.getByText('Brisa').first()).toBeVisible()

  // Ada's page was never loaded again: the guest is gone from it, and the name is there.
  await expect(page.getByRole('button', { name: /· Joan: I don’t like it/ }).first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: /guest/ })).toHaveCount(0)
  await page.goto(`/p/${project.id}/compare?mode=duel`)
  await expect(page.getByRole('heading', { name: 'Result · Joan' })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: /guest/ })).toHaveCount(0)
  expect((await page.request.get('/api/guest', { headers: asGuest })).status()).toBe(404)
  await joan.goto(guestLink)
  await expect(joan.getByRole('heading', { name: 'This link does not work' })).toBeVisible()

  const people = (await (await page.request.get('/api/users')).json()) as { id: string; name: string }[]
  await page.request.delete(`/api/users/${people.find((p) => p.name === 'Joan')!.id}`, { headers })
  await context.close()
  await page.request.post('/api/changes', { headers, data: { changes: [{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }] } })
})

test('text typed while the server cannot be reached is not lost, in an open field or a closed one', async () => {
  const { page } = ada
  await go(page, 'Comparisons')
  await page.getByRole('link', { name: 'Kitchen cabinet' }).click()
  const details = page.locator('table.grid tbody .name-model').first()
  await details.click()
  const drawer = page.locator('dialog.drawer')
  const comments = drawer.getByRole('textbox', { name: 'Comments', exact: true })
  const pros = drawer.getByRole('textbox', { name: 'Pros', exact: true })
  const [before, prosBefore] = [await comments.inputValue(), await pros.inputValue()]
  const failed = page.getByRole('alertdialog')
  const again = failed.getByRole('button', { name: 'Try again' })
  const offline = () => page.route('**/api/changes', (route) => route.abort())
  const online = () => page.unroute('**/api/changes')

  // The details stay open: the text stays in its field, marked, also after the message is closed.
  await offline()
  await comments.fill('Asked the shop: delivery takes three weeks.')
  await comments.blur()
  await expect(failed).toContainText('the change was not saved')
  // It came by itself: neither a stray key nor a tap beside it gives the text up.
  await expect(again).toBeFocused()
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  await expect(failed).toBeVisible()
  await accessible(page, 'a change that was not saved')
  await failed.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(comments).toHaveValue('Asked the shop: delivery takes three weeks.')
  await expect(comments).toHaveAttribute('aria-invalid', 'true')

  // Leaving the field sends it again; sent from the message, the mark goes as well.
  await comments.focus()
  await comments.blur()
  await expect(failed).toBeVisible()
  await online()
  await again.click()
  await expect(failed).toHaveCount(0)
  await expect(comments).toHaveValue('Asked the shop: delivery takes three weeks.')
  await expect(comments).not.toHaveAttribute('aria-invalid', 'true')

  // Two fields, and the details closed right after typing: the message still holds both.
  let giveUp = () => {}
  const slow = new Promise<void>((resolve) => (giveUp = resolve))
  await page.route('**/api/changes', (route) => slow.then(() => route.abort()))
  await pros.fill('Quiet hinges')
  await comments.fill('The hinges are on the left.')
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(drawer).toBeHidden()
  giveUp()
  await again.click()
  await expect(again).toBeVisible() // still no connection: it asks again
  const saved = (text: string) => page.waitForResponse((r) => r.url().endsWith('/api/changes') && r.ok() && (r.request().postData() ?? '').includes(text))
  const both = Promise.all([saved('Quiet hinges'), saved('The hinges are on the left.')])
  await online()
  await again.click()
  await both
  await expect(failed).toHaveCount(0)
  await page.reload()
  await details.click()
  await expect(comments).toHaveValue('The hinges are on the left.')
  await expect(pros).toHaveValue('Quiet hinges')

  // Back while still typing: the field goes without a blur, its text is saved all the same.
  await comments.fill('Typed, then went back.')
  await page.goBack()
  await expect(drawer).toBeHidden()
  await details.click()
  await expect(comments).toHaveValue('Typed, then went back.')

  await pros.fill(prosBefore)
  await comments.fill(before)
  await comments.blur()
  await drawer.getByRole('button', { name: 'Close', exact: true }).click()
})

test('troubleshooting: a detailed log on one device and a support package without contents', async () => {
  const { page } = ada
  await go(page, 'Settings')
  await page.getByRole('checkbox', { name: 'Detailed log on this device' }).check()
  await go(page, 'Comparisons')
  await page.getByRole('link', { name: 'Kitchen cabinet' }).click()
  await page.locator('table.grid tbody .name-model').first().click()
  const selection = page.getByRole('group', { name: 'Selection' })
  const was = (await selection.locator('[aria-pressed="true"]').textContent())!
  await selection.getByRole('button', { name: was === 'Checked' ? 'Open' : 'Checked', exact: true }).click()
  await selection.getByRole('button', { name: was, exact: true }).click()
  await expect.poll(() => page.evaluate(() => (localStorage.getItem('pv.debug.log') ?? '').includes('saved in'))).toBe(true)
  await page.locator('dialog.drawer').getByRole('button', { name: 'Close', exact: true }).click()
  await go(page, 'Settings')
  await expect(page.getByText(/\d+ entries logged so far/)).toBeVisible()
  await accessible(page, 'settings with troubleshooting')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download support package' }).click()
  const file = await (await download).path()
  const text = (await import('node:fs')).readFileSync(file, 'utf8')
  const pack = JSON.parse(text)
  expect(pack).toMatchObject({ app: 'propario-support', startStep: 'ready', log: { on: true } })
  expect(pack.records.products).toBeGreaterThan(0)
  expect(pack.log.entries.some((e: { kind: string; text: string }) => e.kind === 'request' && /^POST \/api\/changes 200/.test(e.text))).toBe(true)
  // Technical only: no names of comparisons or products.
  expect(text).not.toContain('Kitchen cabinet')
  expect(text).not.toContain('Arvika')
  await page.getByRole('checkbox', { name: 'Detailed log on this device' }).uncheck()
})

test('after an update, a long-open app reloads itself instead of going blank', async () => {
  const { page, context } = ada
  // A page started before the update, which has not loaded the import parts yet.
  await page.goto('/')
  await page.getByRole('link', { name: 'Kitchen cabinet' }).click()
  await expect(page.getByRole('tab', { name: /Products/ })).toBeVisible()

  // The server now runs a newer version and no longer has the old page's files.
  // (The new version's service worker has also cleared the old version's cached files.)
  let gone = true
  await page.evaluate(async () => Promise.all((await caches.keys()).map((k) => caches.delete(k))))
  await context.route('**/version.json', (route) => route.fulfill({ json: { version: '99.0.0+newer' } }))
  await context.route('**/assets/Merge-*.js', (route) => (gone ? route.fulfill({ status: 404, body: 'Not found' }) : route.continue()))

  // Opening a part not loaded yet fails – and the app reloads, landing where it was headed.
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  await page.getByRole('button', { name: 'Add from a table' }).click()
  await reloaded
  gone = false
  await expect(page.getByRole('heading', { name: 'Add from a table' })).toBeVisible()

  // Coming back to the app after an update reloads it before anything is tapped (once a minute
  // at most, so the guard of the reload above is cleared first).
  await page.evaluate(() => sessionStorage.clear())
  const again = page.waitForEvent('load')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await again

  // Anything else that breaks shows a way out instead of a blank page.
  await context.unrouteAll()
  await page.evaluate(() => sessionStorage.clear())
  await context.route('**/assets/Merge-*.js', (route) => route.fulfill({ status: 404, body: 'Not found' }))
  await page.goto('/')
  await page.evaluate(async () => Promise.all((await caches.keys()).map((k) => caches.delete(k))))
  await page.evaluate(() => sessionStorage.setItem('propario-reloaded-at', String(Date.now())))
  await page.getByRole('link', { name: 'Kitchen cabinet' }).click()
  await page.getByRole('button', { name: 'More', exact: true }).first().click()
  await page.getByRole('button', { name: 'Add from a table' }).click()
  await expect(page.getByRole('heading', { name: 'Propario needs to be reloaded' })).toBeVisible()
  await expect(page.getByText(/reference [0-9a-f]{8}/)).toBeVisible()
  await accessible(page, 'crash screen')
  await context.unrouteAll()
  await page.getByRole('button', { name: 'Reload', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Add from a table' })).toBeVisible()
})

test('a start that hangs or fails says where, reports it, and resetting the browser helps', async () => {
  const page = await ada.context.newPage()
  // The server does not answer: after a while the page says which step hangs and reports it.
  // The page's clock jumps over the wait instead of the test sitting through it.
  await page.clock.install()
  const asked = page.waitForRequest('**/api/session')
  await page.route('**/api/session', () => {})
  const reported = page.waitForRequest('**/api/client-error')
  await page.goto('/')
  await asked
  await page.clock.fastForward(10_000) // STUCK_AFTER in src/ui/StartProblem.tsx
  await expect(page.getByRole('heading', { name: 'Propario is not starting' })).toBeVisible()
  await expect(page.getByText('It stopped while checking the sign-in.')).toBeVisible()
  const request = await reported
  expect(request.postDataJSON()).toMatchObject({ kind: 'stuck', step: 'session' })
  expect((await request.response())?.status()).toBe(200)
  await page.getByText('Details for troubleshooting').click()
  await expect(page.getByText(/Reference: [0-9a-f]{8}/)).toBeVisible()
  await accessible(page, 'start stuck')

  // A failing server is shown as that, not as the sign-in page.
  await page.unrouteAll()
  await page.route('**/api/session', (route) => route.fulfill({ status: 500, json: { error: 'internal', ref: 'deadbeef' } }))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Propario could not start' })).toBeVisible()

  // Resetting this browser keeps the sign-in; the data comes back from the server.
  await page.unrouteAll()
  await page.getByRole('link', { name: 'Reset this browser' }).click()
  await expect(page.getByRole('heading', { name: 'Reset Propario in this browser' })).toBeVisible()
  await accessible(page, 'reset page')
  await page.getByRole('link', { name: 'Reset now' }).click()
  // The browser clears Propario's copy itself (Clear-Site-Data), and the page checks it did.
  await expect(page.getByRole('heading', { name: 'Done' })).toBeVisible()
  expect(await page.evaluate(async () => (await caches.keys()).length + (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
  await page.getByRole('link', { name: 'Open Propario' }).click()
  await expect(page.getByRole('link', { name: 'Kitchen cabinet' })).toBeVisible()
  await page.close()
})

test('a passkey Ada has confirms a new recovery key and a new passkey', async () => {
  const { page, context } = ada
  await go(page, 'Settings')
  const key = page.locator('.recovery-key:not(.small-key)') // the other one is an invitation link
  const renew = async () => {
    await page.getByRole('button', { name: 'Create new recovery key' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Create new recovery key' }).click()
  }
  // A page that a proxy sends in place of the answer is no new key, and she is told.
  await page.route('**/api/me/recovery-key', (route) => route.fulfill({ contentType: 'text/html', body: 'Sorry' }))
  await renew()
  await expect(page.getByRole('alert')).toContainText('No answer from the server')
  await expect(key).toHaveCount(0)
  await page.unroute('**/api/me/recovery-key')
  await renew()
  await expect(key).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  recoveryKey = (await key.textContent())!.trim()
  await page.getByRole('button', { name: /saved it/ }).click()

  await expect(page.getByText(/Passkey \d · Added/)).toHaveCount(1)
  await page.getByRole('button', { name: 'Add passkey' }).click()
  const dialog = page.getByRole('dialog', { name: 'Confirmed' })
  await expect(dialog).toBeVisible()
  await accessible(page, 'new passkey')
  // This device holds one already.
  await dialog.getByRole('button', { name: 'Create passkey' }).click()
  await expect(page.getByRole('alert')).toContainText('This device already has a passkey.')
  await expect(page.getByText(/Passkey \d · Added/)).toHaveCount(1)
  await page.getByRole('button', { name: 'Add passkey' }).click()
  await expect(dialog).toBeVisible()
  // The new one is made on another device.
  await takeAdasDevice()
  await passkeyDevice(context, page)
  await dialog.getByRole('button', { name: 'Create passkey' }).click()
  await expect(page.getByText(/Passkey \d · Added/)).toHaveCount(2)
})

test('the recovery key gets Ada back in exactly once', async ({ browser }) => {
  await go(ada.page, 'Settings')
  // Without an answer from the server she is still signed in, and told so.
  await ada.page.route('**/api/auth/logout', (route) => route.abort())
  await ada.page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(ada.page.getByText('you are still signed in')).toBeVisible()
  await ada.page.unroute('**/api/auth/logout')
  await ada.page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(ada.page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await page.getByRole('button', { name: 'Lost your passkey?' }).click()
  await page.getByLabel('Recovery key').fill(recoveryKey)
  await page.getByRole('button', { name: 'Use recovery key' }).click()
  await expect(page.locator('.recovery-key')).toBeVisible()
  const nextKey = (await page.locator('.recovery-key').textContent())!.trim()
  await page.getByRole('button', { name: /saved it/ }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  // Nothing is left to confirm with: this once, the new passkey is made without.
  await passkeyDevice(context, page)
  await page.getByRole('button', { name: 'Add passkey' }).click()
  await expect(page.getByText(/Passkey \d · Added/)).toHaveCount(3)

  const again = await browser.newContext()
  const apage = await again.newPage()
  await apage.goto('/')
  await apage.getByRole('button', { name: 'Lost your passkey?' }).click()
  await apage.getByLabel('Recovery key').fill(recoveryKey)
  await apage.getByRole('button', { name: 'Use recovery key' }).click()
  await expect(apage.getByRole('alert')).toContainText('not valid')

  // The server took the key, but its answer with the next one got lost: she is told what to do.
  await apage.route('**/api/auth/recover', async (route) => {
    await route.fulfill({ response: await route.fetch(), contentType: 'text/html', body: 'Sorry' })
  })
  await apage.getByLabel('Recovery key').fill(nextKey)
  await apage.getByRole('button', { name: 'Use recovery key' }).click()
  await expect(apage.getByRole('alert')).toContainText('your new key did not arrive')
  await accessible(apage, 'recovery key lost')
  await apage.getByRole('button', { name: 'Continue to Settings' }).click()
  await passkeyDevice(again, apage)
  await apage.getByRole('button', { name: 'Add passkey' }).click()
  await expect(apage.getByText(/Passkey \d · Added/)).toHaveCount(4)
  // Removing one asks first; cancelled, nothing is sent.
  let removed = 0
  apage.on('request', (r) => r.method() === 'DELETE' && removed++)
  await apage.getByRole('button', { name: 'Remove passkey: Passkey 2' }).click()
  await apage.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(apage.getByRole('alertdialog')).toHaveCount(0)
  expect(removed).toBe(0)
  await expect(apage.getByText(/Passkey \d · Added/)).toHaveCount(4)
  await apage.getByRole('button', { name: 'Remove passkey: Passkey 2' }).click()
  await apage.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click()
  await expect(apage.getByText(/Passkey \d · Added/)).toHaveCount(3)
  expect(removed).toBe(1)
  await Promise.all([context.close(), again.close(), ada.context.close(), grace.context.close()])
})
