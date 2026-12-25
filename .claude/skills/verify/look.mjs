// Opens the built-in demo on a throwaway dev server and photographs one view at phone and desktop
// width, light and dark, English and German. Fails on a page wider than its screen, an error in
// the page or a console error. Usage and the steps file: SKILL.md next to this file.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const [out, stepsFile] = process.argv.slice(2)
if (!out) {
  console.error('usage: node .claude/skills/verify/look.mjs <picture folder> [steps.mjs]')
  process.exit(2)
}
const steps = stepsFile ? (await import(pathToFileURL(resolve(stepsFile)).href)).default : async () => {}
mkdirSync(out, { recursive: true })

const port = await new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})
const origin = `http://localhost:${port}`
// Its own data folder and key: ./data and .dev-data-key stay untouched.
const dataDir = mkdtempSync(join(tmpdir(), 'propario-look-'))
const server = spawn('node_modules/.bin/vite', ['--port', String(port), '--strictPort'], {
  env: { ...process.env, DATA_DIR: dataDir, DATA_KEY: randomBytes(32).toString('base64'), ORIGIN: origin, PROPARIO_IMAGE_FETCH: 'off' },
  stdio: ['ignore', 'ignore', 'inherit'],
})
const problems = []

async function look(browser, width, lang) {
  const name = `${width}-${lang}`
  const context = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 800 },
    locale: lang === 'de' ? 'de-DE' : 'en-GB',
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (e) => problems.push(`${name}: page error: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: console: ${m.text()}`))
  try {
    await page.goto(origin)
    await page
      .getByRole('button', { name: lang === 'de' ? 'Demo ausprobieren' : 'Try the demo' })
      .first()
      .click()
    await page.locator('a[href*="/p/"]').first().waitFor()
    await steps(page, { lang, width })
    await page.waitForTimeout(300)
    const wide = await page.evaluate(() => document.documentElement.scrollWidth)
    if (wide > width) problems.push(`${name}: page is ${wide} px wide`)
  } catch (e) {
    problems.push(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`)
  }
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme })
    await page.screenshot({ path: join(out, `${name}-${scheme}.png`), animations: 'disabled' })
  }
  await context.close()
}

let browser
try {
  const deadline = Date.now() + 30_000
  while (!(await fetch(origin).catch(() => null))?.ok) {
    if (server.exitCode !== null || Date.now() > deadline) throw new Error('The dev server did not start')
    await new Promise((r) => setTimeout(r, 200))
  }
  browser = await chromium.launch()
  await Promise.all([390, 1280].flatMap((width) => ['en', 'de'].map((lang) => look(browser, width, lang))))
} finally {
  await browser?.close()
  server.kill()
  rmSync(dataDir, { recursive: true, force: true })
}
console.log(problems.length ? problems.join('\n') : `No problems. 8 pictures in ${out}`)
process.exit(problems.length ? 1 : 0)
