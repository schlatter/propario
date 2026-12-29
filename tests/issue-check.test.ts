// @vitest-environment node
/** .github/workflows/issue.yml: which descriptions of a pull request name their issue. Runs the workflow's own script. */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')
const workflow = read('.github/workflows/issue.yml')
const script = workflow.split(/^ +run: \|\n/m)[1].replace(/^ {10}/gm, '')
const passes = (body: string) => spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, BODY: body } }).status === 0

it.each(['Why.\r\n\r\nFixes #12\r\n', 'closes: #3', 'Part of #12, the screens follow.', 'No issue: release 0.41.0'])('accepts %j', (body) => {
  expect(passes(body)).toBe(true)
})

it.each(['', 'Better now.', 'Fixes #', 'See #12', 'No issue:', 'No issue: \r\n', 'No issue: <reason>', '<!-- Fixes #12 -->', '<!-- Fixes #12'])(
  'refuses %j',
  (body) => {
    expect(passes(body)).toBe(false)
  },
)

it('skips only Dependabot', () => {
  expect(workflow.match(/^ +if: .*$/gm)).toEqual(["    if: github.event.pull_request.user.login != 'dependabot[bot]'"])
})

it('refuses the template as it comes', () => {
  expect(passes(read('.github/pull_request_template.md'))).toBe(false)
})

it('takes the reason that the release template gives', () => {
  expect(passes(read('.github/PULL_REQUEST_TEMPLATE/release.md'))).toBe(true)
})
