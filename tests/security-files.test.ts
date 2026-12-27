// @vitest-environment node
/**
 * .github/workflows/security-files.yml: who may change the files in .github/CODEOWNERS, and what
 * their pull request must say. Runs the workflow's own script against a stand-in for GitHub.
 */
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const workflow = read('.github/workflows/security-files.yml')
const script = workflow.split(/^ +run: \|\n/m)[1].replace(/^ {10}/gm, '')
const owners = read('.github/CODEOWNERS')
const entries = owners.split('\n').filter((line) => line && !line.startsWith('#'))

let bin: string
beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), 'propario-gh-'))
  writeFileSync(
    join(bin, 'gh'),
    '#!/bin/sh\ncase "$*" in\n*contents*) printf %s "$LIST" ;;\n*files*) printf %s "$FILES" ;;\n*) exit 1 ;;\nesac\nexit "$GH_EXIT"\n',
  )
  chmodSync(join(bin, 'gh'), 0o755)
})
afterAll(() => rmSync(bin, { recursive: true, force: true }))

function check(files: string[], { author = 'ada', body = '', list = owners, count = String(files.length), head = 'ada/propario', gh = '0' } = {}) {
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    REPO: 'ada/propario',
    OWNER: 'ada',
    BASE: 'main',
    NUMBER: '1',
    HEAD: head,
    COUNT: count,
    AUTHOR: author,
    BODY: body,
    LIST: list,
    FILES: files.join('\n'),
    GH_EXIT: gh,
  }
  const run = spawnSync('bash', ['-e', '-c', script], { env, encoding: 'utf8' })
  return { ok: run.status === 0, out: run.stdout }
}

const reviewed = 'Why.\r\n\r\nSecurity review: keeps the baseline, nothing found\r\n'

describe('security files', () => {
  it('lets everybody change the rest', () => {
    expect(check(['README.md', 'src/i18n/en.ts', 'docs/server/notes.md', 'src/pages/Auth.tsx', 'tests/text-length.test.ts'], { author: 'grace' }).ok).toBe(true)
  })

  it.each(['server/store.ts', 'server/new/file.ts', 'package.json', '.github/CODEOWNERS', '.github/workflows/security-files.yml'])(
    'refuses %s from anybody else, whatever the description says',
    (file) => {
      const run = check(['README.md', file], { author: 'grace', body: reviewed })
      expect(run.ok).toBe(false)
      expect(run.out).toContain('Only the maintainer')
    },
  )

  it.each(['vite.config.js', 'compose.override.yaml', 'CLAUDE.md', 'src/AGENTS.md', 'src/CLAUDE.local.md', 'src/.claude/settings.json', 'docs/.npmrc'])(
    'counts %s as listed, as it could overrule a listed file or steer an agent',
    (file) => {
      expect(check([file], { author: 'grace' }).ok).toBe(false)
      expect(check([file]).ok).toBe(false)
    },
  )

  it('refuses a branch in a fork, where others may push, even if the maintainer opened it', () => {
    expect(check(['server/store.ts'], { body: reviewed, head: 'grace/propario' }).ok).toBe(false)
  })

  it('asks the maintainer for the result of the review', () => {
    expect(check(['server/store.ts'], { body: reviewed }).ok).toBe(true)
    for (const body of [
      '- **Security review:** keeps the baseline',
      '**Security review**: fine',
      'Security review: not needed, version only',
      'Security review: nothing found',
    ])
      expect(check(['server/store.ts'], { body }).ok, body).toBe(true)
    for (const body of [
      '',
      'Why.',
      'Security review:',
      'Security review: \r\n',
      'Security review: <verdict>',
      '- **Security review:**',
      '- **Security review:** <verdict>',
      '- **Security review:** _<verdict>_',
      '- **Security review:** "<verdict, what was found>"',
      '- **Security review:** none',
      '- **Security review:** not yet',
      'Security review: n/a',
      'Security review: pending',
      'Security review: not done',
      'Security review: TODO',
      'Security review: -',
      'Security review: `<verdict>`',
      'Security review: &lt;verdict>',
      '<!-- Security review: fine -->',
      'No Security review: later',
    ])
      expect(check(['server/store.ts'], { body }).ok, body).toBe(false)
    expect(check(['server/store.ts'], { body: read('.github/pull_request_template.md') }).ok).toBe(false)
  })

  it('fails when it cannot compare: no list, no files, more files than GitHub names', () => {
    expect(check(['README.md'], { list: '' }).ok).toBe(false)
    expect(check(['README.md'], { list: '# nothing\n' }).ok).toBe(false)
    expect(check([]).ok).toBe(false)
    expect(check(['README.md'], { count: '3000' }).ok).toBe(false)
    expect(check(['README.md'], { count: '' }).ok).toBe(false)
    expect(check(['README.md'], { gh: '1' }).ok).toBe(false)
  })

  it('takes the list from the branch it goes into, looks at old names, skips only Dependabot, runs nothing', () => {
    expect(workflow).toContain('BASE: ${{ github.event.pull_request.base.ref }}')
    expect(workflow).toContain('-f ref="$BASE"')
    expect(workflow).toContain('.previous_filename')
    expect(workflow.match(/^ +if: .*$/gm)).toEqual(["    if: github.event.pull_request.user.login != 'dependabot[bot]'"])
    expect(workflow).not.toMatch(/uses:|: write/)
  })

  it('the list has only paths that exist, in the form the check understands, and guards itself', () => {
    for (const entry of entries) {
      expect(entry).toMatch(/^\/[\w./-]+ @schlatter$/)
      const path = entry.split(' ')[0]
      expect(existsSync(join(root, path)), path).toBe(true)
    }
    const paths = entries.map((entry) => entry.split(' ')[0])
    expect(paths).toEqual(expect.arrayContaining(['/.github/', '/.claude/', '/scripts/', '/server/', '/src/shared/', '/package.json', '/SECURITY.md']))
  })
})
