// @vitest-environment node
/**
 * .github/workflows/review.yml: which descriptions say how a change was tried and reviewed, and show
 * a changed screen. Runs the workflow's own scripts, the second against a stand-in for GitHub.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'

const read = (path: string) => readFileSync(join(import.meta.dirname, '..', path), 'utf8')
const workflow = read('.github/workflows/review.yml')
const [script, pictures] = workflow
  .split(/^ +run: \|\n/m)
  .slice(1)
  .map((part) => part.split(/^ {6}\S/m)[0].replace(/^ {10}/gm, ''))
const passes = (body: string) => spawnSync('bash', ['-e', '-c', script], { env: { ...process.env, BODY: body } }).status === 0

const tried = 'How I tried it: iPhone 15, Safari; the label is readable.'
const ai = 'AI used: Claude Code, Opus 5.6, wrote the change.'

it.each([
  `${tried}\nAI used: none`,
  `${tried}\r\nAI used: None.\r\n`,
  `${tried}\n${ai}\nIndependent review: Codex in a new session; one finding, fixed.`,
  `- **How I tried it:** Firefox\n- **AI used:** Copilot with GPT-6.2, the test\n- **Independent review:** Ada; nothing found.`,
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
  `${tried}\nAI used: Claude Code, wrote the change\nIndependent review: Ada; 2 findings, fixed.`,
  `${tried}\nAI used: ChatGPT\nIndependent review: Ada; nothing found.`,
  `${tried}\n2. AI used: Copilot\nIndependent review: Ada; nothing found.`,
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

it('skips only Dependabot, and asks everybody but the maintainer for pictures', () => {
  expect(workflow.match(/^ +(- )?if: .*$/gm)).toEqual([
    "    if: github.event.pull_request.user.login != 'dependabot[bot]'",
    '      - if: always() && github.event.pull_request.user.login != github.repository_owner',
  ])
})

let bin: string
beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), 'propario-gh-'))
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\nprintf %s "$FILES"\nexit "$GH_EXIT"\n')
  chmodSync(join(bin, 'gh'), 0o755)
})
afterAll(() => rmSync(bin, { recursive: true, force: true }))

const shows = (body: string, files = ['CHANGELOG.md', 'src/pages/Compare.tsx'], gh = '0', count = String(files.length)) =>
  spawnSync('bash', ['-e', '-c', pictures], {
    env: { PATH: `${bin}:${process.env.PATH}`, REPO: 'ada/propario', NUMBER: '1', BODY: body, FILES: files.join('\n'), GH_EXIT: gh, COUNT: count },
  }).status === 0

it.each([
  'Before ![before](https://github.com/user-attachments/assets/1-2) after ![](https://github.com/user-attachments/assets/3-4)',
  '<img width="390" alt="after" src="https://github.com/user-attachments/assets/1-2" />',
  'https://github.com/user-attachments/assets/1-2',
  'No visible change: only the order of the hooks.\r\n',
  '- **No visible change:** types only',
  'No visible change: none of the texts or colours differ',
])('a changed screen passes with %j', (body) => {
  expect(shows(body)).toBe(true)
})

it.each([
  '',
  tried,
  'No visible change:',
  'No visible change: <reason>',
  'No visible change: none',
  'No visible change: n/a.',
  'No visible change: .',
  '_No visible change:_',
  '![before]()',
  'No visible change: nothing',
  'No visible change: not yet',
  '![CI](https://img.shields.io/badge/ci-ok-green)',
  '<img alt="Open in an editor" src="https://example.com/button.svg">',
  '[//]: # (No visible change: types only)',
  '<?No visible change: types only ?>',
  '<!-- ![before](https://github.com/user-attachments/assets/1-2) -->',
  read('.github/pull_request_template.md'),
])('a changed screen does not pass with %j', (body) => {
  expect(shows(body)).toBe(false)
  expect(shows(body, ['src/styles/app.css'])).toBe(false)
})

it('asks for pictures only when a screen changes, and fails when it cannot tell', () => {
  expect(shows('', ['README.md', 'src/domain/duel.ts', 'src/i18n/en.ts', 'tests/duel.test.ts', 'docs/src/a.css'])).toBe(true)
  expect(shows('', [], '1')).toBe(false)
  expect(shows('', [])).toBe(false)
  expect(shows('', ['README.md'], '0', '3000')).toBe(false)
  expect(shows('', ['README.md'], '0', '')).toBe(false)
})

it('refuses the template as it comes, and asks for the same lines', () => {
  const template = read('.github/pull_request_template.md')
  expect(passes(template)).toBe(false)
  const filled = template
    .replace('**How I tried it:**', '**How I tried it:** iPhone 15, Safari; the label is readable.')
    .replace('**AI used:**', '**AI used:** Claude Code, Opus 5.6')
    .replace('**Independent review:**', '**Independent review:** Ada; nothing found.')
  expect(passes(filled)).toBe(true)
  const picture = '<img width="390" src="https://github.com/user-attachments/assets/1-2" />'
  expect(shows(filled)).toBe(false)
  expect(shows(filled.replace(/^\| +\| +\|$/m, `| ${picture} | ${picture} |`))).toBe(true)
})
