// Starts the built app on a free port with throwaway data and fills it for one user test:
// Ada, who has used Propario for a year, her partner Grace, and an invitation for a newcomer.
// Goes in through the same doors as people: the setup link, passkeys, /api/changes.
// Usage: node .claude/skills/user-test/serve.mjs <folder>   (stop: SIGTERM; its data is gone then)
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { longTime } from './seed.mjs'

if (!process.argv[2]) {
  console.error('usage: node .claude/skills/user-test/serve.mjs <folder>')
  process.exit(2)
}
const out = resolve(process.argv[2])
mkdirSync(out, { recursive: true, mode: 0o700 })
const port = await new Promise((done) => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})
const origin = `http://localhost:${port}`
const dataDir = mkdtempSync(join(tmpdir(), 'propario-user-test-'))
// Production as people host it, shop pages included: a pasted link is the main way in.
const server = spawn('node', ['--disable-warning=ExperimentalWarning', 'server/main.ts'], {
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    HOST: '127.0.0.1',
    ORIGIN: origin,
    DATA_DIR: dataDir,
    DATA_KEY: randomBytes(32).toString('base64'),
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
// However this ends, also by an error nobody caught: no server and no data stay behind.
process.on('exit', () => {
  server.kill()
  rmSync(dataDir, { recursive: true, force: true })
})
process.on('SIGTERM', () => process.exit(0))
process.on('SIGINT', () => process.exit(0))
server.on('exit', (code) => process.exit(code ?? 1))

const setupUrl = await new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error('The server printed no setup link')), 30_000)
  let text = ''
  server.stdout.on('data', (chunk) => {
    text += chunk
    const link = text.match(/http:\/\/localhost:\d+\/join\?setup=\S+/)
    if (link) {
      clearTimeout(timer)
      done(link[0])
    }
  })
})
// Later lines are what goes wrong while somebody uses the app.
server.stdout.on('data', (chunk) => process.stdout.write(`[server] ${chunk}`))

const phone = { viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
const desktop = { viewport: { width: 1440, height: 900 } }
// Copying works after a tap, as on a real device; without this the test browser refuses it.
const german = { locale: 'de-DE', timezoneId: 'Europe/Berlin', permissions: ['clipboard-read', 'clipboard-write'] }

const browser = await chromium.launch()
try {
  /** A person with an account and a passkey of their own, in a browser of their own. */
  const join_ = async (link, name) => {
    const context = await browser.newContext(german)
    await context.credentials.install()
    const page = await context.newPage()
    await page.goto(link)
    await page.getByLabel('Dein Name').fill(name)
    await page.getByRole('button', { name: 'Passkey erstellen und beitreten' }).click()
    await page.getByRole('button', { name: 'Gespeichert – weiter' }).click()
    await page.getByRole('heading', { name: 'Vergleiche', exact: true }).waitFor()
    const call = (path, body, method = 'POST') =>
      page.evaluate(
        async ([path, body, method]) => {
          const res = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })
          if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`)
          return res.json()
        },
        [path, body, method],
      )
    const { user } = await call('/api/session', undefined, 'GET')
    return { context, page, call, id: user.id }
  }
  const ada = await join_(setupUrl, 'Ada')
  const invite = async () => (await ada.call('/api/invites', { label: '' })).link
  const grace = await join_(await invite(), 'Grace')
  await longTime(ada, grace)

  const config = (file, contextOptions) =>
    writeFileSync(
      join(out, file),
      JSON.stringify({ browser: { browserName: 'chromium', isolated: true, contextOptions: { ...german, ...contextOptions } }, outputDir: join(out, 'auto') }),
      { mode: 0o600 },
    )
  await ada.context.storageState({ path: join(out, 'ada-state.json'), credentials: true })
  config('long-time.json', { ...desktop, storageState: join(out, 'ada-state.json') })
  config('first-time.json', phone)
  console.log(`Ready\naddress: ${origin}\ninvitation: ${await invite()}`)
} catch (e) {
  console.error(e)
  await browser.close()
  process.exit(1)
}
await browser.close()
