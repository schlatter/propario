// @vitest-environment node
/**
 * scripts/release-notes.sh decides what a release says and refuses one whose tag, package.json
 * and CHANGELOG.md disagree – before the workflow publishes anything.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// A git hook (pre-push runs these tests) exports GIT_DIR, GIT_INDEX_FILE and the like. Inherited,
// they point every git call here – and in the scripts under test – at the real repository instead
// of the throwaway one: in a worktree that rewrote its index and made it bare. Never inherit them.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

const changelog = `# Changelog

## Unreleased

- Added: something not released yet.

## 0.18.0 — 2026-12-20

- Added: duels for three.
- Fixed: a picture could stay black.
## 0.17.3 — 2026-11-22

- Changed: the room view.

## 0.17.2 — 2026-11-20

- Changed: the first version here.
`
const last = (before: string, version: string) =>
  `\n[Full changelog · v${before} to v${version}](https://github.com/schlatter/propario/compare/v${before}...v${version}) · \`ghcr.io/schlatter/propario:${version}\`\n`
let repo: string

function notes(tag: string, version = '0.18.0') {
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ version }))
  const run = spawnSync('bash', ['scripts/release-notes.sh', tag], { cwd: repo, encoding: 'utf8' })
  return { ok: run.status === 0, stdout: run.stdout, stderr: run.stderr }
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'propario-release-'))
  execFileSync('git', ['init', '-q'], { cwd: repo })
  mkdirSync(join(repo, 'scripts'))
  copyFileSync(join(import.meta.dirname, '..', 'scripts', 'release-notes.sh'), join(repo, 'scripts', 'release-notes.sh'))
  writeFileSync(join(repo, 'CHANGELOG.md'), changelog)
})

afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe('release notes', () => {
  it('prints exactly the dated entry of the tagged version', () => {
    expect(notes('v0.18.0')).toMatchObject({ ok: true, stdout: '- Added: duels for three.\n- Fixed: a picture could stay black.\n' + last('0.17.3', '0.18.0') })
    expect(notes('v0.17.3', '0.17.3').stdout).toBe('- Changed: the room view.\n' + last('0.17.2', '0.17.3'))
  })

  const printed = (entry: string) => {
    writeFileSync(
      join(repo, 'CHANGELOG.md'),
      changelog.replace(/- Added: duels[^]*?black\./, () => entry),
    )
    const { stdout, ...run } = notes('v0.18.0')
    return { ...run, stdout: stdout.replace(last('0.17.3', '0.18.0'), '') }
  }

  it('breaks no line within a sentence', () => {
    const entry = `Ask for an opinion,
without an account.

### New

- **Guests
  can duel** - on any
  device.
  - Also
    on a phone.
- Second point by @ada in
  #12
1. Sign in
   again.`
    expect(printed(entry)).toMatchObject({
      ok: true,
      stdout: `Ask for an opinion, without an account.

## New

- **Guests can duel** - on any device.
  - Also on a phone.
- Second point by @ada in #12
1. Sign in again.
`,
    })
  })

  it.each([
    ['points', '- One\n-\tTwo\n* Three\n1) Four'],
    ['an underlined heading', 'Fixed\n---\nText'],
    ['a heading sign in code', '```md\n### New\n```'],
    ['a quote', '> One\n> Two'],
    ['a table', '| A | B |\n| - | - |\n| 1 | 2 |'],
    ['a table without outer lines', 'A | B\n--- | ---\n1 | 2'],
    ['code', '```sh\ndocker compose pull\ndocker compose up -d\n```\nText'],
    ['code in a point', '1. Run\n   ```sh\n   docker compose pull\n   docker compose up -d\n   ```'],
    ['code between tildes', '~~~\none\ntwo\n~~~'],
    ['code with a fence in it', '````md\n```\none\n```\ntwo\nthree\n````'],
    ['indented code', 'Text\n\n    one\n    two'],
    ['chosen line breaks', 'One  \ntwo\\\nthree'],
  ])('leaves %s as they are', (_, entry) => {
    expect(printed(entry)).toMatchObject({ ok: true, stdout: `${entry}\n` })
  })

  // The form in docs/maintaining.md ("Its notes").
  it('prints the highlight, the box, the topics and the fold, with the headings one level up', () => {
    const entry = `### Highlight

- \`New\` **Links bring the size** by @ada in #1, #2<br>
  Paste a link, and width
  and height come along.

> [!IMPORTANT]
> **After updating:** set up the bookmark again.

### What's changed

#### Shop links

- \`New\` Links bring
  the size by @ada in #1
- \`Fixed\` No parcel's size by @ada in #2

<details><summary><b>For contributors</b></summary>

- Shorter guide by @grace in #3

</details>`
    expect(printed(entry)).toMatchObject({
      ok: true,
      stdout: `## Highlight

- \`New\` **Links bring the size** by @ada in #1, #2<br> Paste a link, and width and height come along.

> [!IMPORTANT]
> **After updating:** set up the bookmark again.

## What's changed

### Shop links

- \`New\` Links bring the size by @ada in #1
- \`Fixed\` No parcel's size by @ada in #2

<details><summary><b>For contributors</b></summary>

- Shorter guide by @grace in #3

</details>
`,
    })
  })

  it('refuses a version that package.json does not carry', () => {
    expect(notes('v0.18.0', '0.17.3')).toMatchObject({ ok: false, stderr: expect.stringContaining('package.json says 0.17.3') })
  })

  it('refuses a version without a dated CHANGELOG entry', () => {
    expect(notes('v0.19.0', '0.19.0')).toMatchObject({ ok: false, stderr: expect.stringContaining('no dated entry') })
    writeFileSync(join(repo, 'CHANGELOG.md'), changelog.replace('0.18.0 — 2026-12-20', '0.18.0'))
    expect(notes('v0.18.0').ok).toBe(false)
  })

  it('refuses an entry that is not followed by the version before', () => {
    const refused = { ok: false, stdout: '', stderr: expect.stringContaining('the version before') }
    expect(notes('v0.17.2', '0.17.2')).toMatchObject(refused)
    for (const next of ['## 0.18.0 — 2026-12-19', '## 0.19.0 — 2026-12-19', '## 0.17.3 — soon', '## 0.17.3 - 2026-11-22', '```md\n## Example\n```']) {
      writeFileSync(join(repo, 'CHANGELOG.md'), changelog.replace('## 0.17.3 — 2026-11-22', next))
      expect(notes('v0.18.0'), next).toMatchObject(refused)
    }
    // 0.9 comes before 0.10.
    writeFileSync(join(repo, 'CHANGELOG.md'), '## 0.10.0 — 2026-12-20\n\n- One\n\n## 0.9.2 — 2026-12-19\n')
    expect(notes('v0.10.0', '0.10.0').ok).toBe(true)
  })

  // The workflow's own script, with a stand-in for GitHub's answer.
  it('is published only right after the version before it', () => {
    const step = readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'release.yml'), 'utf8')
      .split('- name: Check that the release before is the latest one out')[1]
      .split('run: |\n')[1]
      .split('\n\n')[0]
      .replace(/^ {10}/gm, '')
    writeFileSync(join(repo, 'gh'), '#!/bin/sh\necho "$LATEST"\nexit "$GH_EXIT"\n')
    chmodSync(join(repo, 'gh'), 0o755)
    writeFileSync(join(repo, 'notes.md'), notes('v0.18.0').stdout)
    const publishes = (LATEST: string, GH_EXIT = '0') => {
      const env = { ...process.env, PATH: `${repo}:${process.env.PATH}`, RUNNER_TEMP: repo, GITHUB_REPOSITORY: 'ada/x', TAG: 'v0.18.0', LATEST, GH_EXIT }
      return spawnSync('bash', ['-e', '-c', step], { env }).status === 0
    }
    expect(publishes('v0.17.3')).toBe(true)
    // The same one again, a newer one, one left out in between, no answer.
    for (const latest of ['v0.18.0', 'v0.19.0', 'v0.17.2', '', 'null']) expect(publishes(latest), latest).toBe(false)
    expect(publishes('v0.17.3', '1')).toBe(false)
  })

  it('refuses tags that are not plain versions', () => {
    for (const tag of ['0.18.0', 'v0.18', 'v0.18.0-rc.1', 'latest']) expect(notes(tag).ok, tag).toBe(false)
  })
})
