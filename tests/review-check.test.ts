// @vitest-environment node
/** .github/workflows/review.yml: which descriptions say how a change was tried and reviewed. Runs the workflow's own script. */
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')
const workflow = read('.github/workflows/review.yml')
const script = workflow.split(/^ +run: \|\n/m)[1].replace(/^ {10}/gm, '')
const passes = (body: string) => spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, BODY: body } }).status === 0

const tried = 'How I tried it: iPhone 15, Safari; the label is readable.'
const ai = 'AI used: Claude Code, wrote the change.'

it.each([
  `${tried}\nAI used: none`,
  `${tried}\r\nAI used: None.\r\n`,
  `${tried}\n${ai}\nIndependent review: Codex in a new session; one finding, fixed.`,
  `- **How I tried it:** Firefox\n- **AI used:** Copilot, the test\n- **Independent review:** Ada; nothing found.`,
  `${tried}\n${ai}\nSecurity review: can be merged, nothing found.`,
  `${tried}\n${ai}\nSecurity review: not needed, version only`,
  `${tried}\nAI used: "none"`,
  `${tried}\nAI used: No`,
  `${tried}\nAI used: None, all by hand`,
  `${tried}\nAI used: none (typed it myself)`,
  `1. ${tried}\n2. ${ai}\n3. Independent review: Ada; nothing found.`,
  `### ${tried}\n### ${ai}\n### Independent review: none found by Ada, second look by Codex: one typo, fixed.`,
])('accepts %j', (body) => {
  expect(passes(body)).toBe(true)
})

it.each([
  '',
  'Fixes #12',
  tried,
  'AI used: none',
  `${tried}\nAI used:`,
  `${tried}\nAI used: <which tool, for what>`,
  `How I tried it:\nAI used: none`,
  `How I tried it: n/a\nAI used: none`,
  `${tried}\n${ai}`,
  `${tried}\n${ai}\nIndependent review:`,
  `${tried}\n${ai}\nIndependent review: none`,
  `${tried}\n${ai}\nIndependent review: N/A.`,
  `${tried}\n${ai}\nIndependent review: None, trivial change`,
  `${tried}\n${ai}\nIndependent review: "none"`,
  `${tried}\n${ai}\nIndependent review: not yet`,
  `${tried}\n${ai}\nIndependent review: not done, too small`,
  `${tried}\n${ai}\nIndependent review: pending`,
  `${tried}\n${ai}\n<!-- Independent review: Ada; nothing found. -->`,
  `${tried}\nAI used: none of the code, only the texts`,
])('refuses %j', (body) => {
  expect(passes(body)).toBe(false)
})

it('skips only Dependabot', () => {
  expect(workflow.match(/^ +if: .*$/gm)).toEqual(["    if: github.event.pull_request.user.login != 'dependabot[bot]'"])
})

it('refuses the template as it comes, and asks for the same lines', () => {
  const template = read('.github/pull_request_template.md')
  expect(passes(template)).toBe(false)
  const filled = template
    .replace(/^How I tried it:.*$/m, tried)
    .replace(/^AI used:.*$/m, ai)
    .replace(/^Independent review:.*$/m, 'Independent review: Ada; nothing found.')
  expect(passes(filled)).toBe(true)
})
