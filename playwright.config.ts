import { defineConfig } from '@playwright/test'
import { createHash } from 'node:crypto'

// One port per checkout, so worktrees can run their tests side by side; E2E_PORT if two collide.
const defaultPort =
  4200 +
  (createHash('sha256')
    .update(import.meta.dirname)
    .digest()
    .readUInt16BE(0) %
    800)
process.env.E2E_ORIGIN = `http://localhost:${Number(process.env.E2E_PORT || defaultPort)}`

/** End-to-end tests run against the production server and build (`npm run test:e2e` builds first). */
export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/global-setup.ts',
  reporter: 'list',
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_ORIGIN,
    locale: 'en-GB',
    viewport: { width: 390, height: 844 },
    // CI keeps test-results/ of a failed run for a week (.github/workflows/ci.yml).
    screenshot: 'only-on-failure',
  },
})
