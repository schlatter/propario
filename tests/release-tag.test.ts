// @vitest-environment node
/**
 * scripts/release-tag.sh tags origin/main as it is on GitHub, whichever branch or worktree it is
 * run from, and never anything that is not on origin. Answered "n", it publishes nothing.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// As in release-notes.test.ts: a git hook's GIT_* variables would point git at the real repository.
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name]

let dir: string
let work: string
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.org', ...args], { cwd, encoding: 'utf8' }).trim()

function release() {
  const run = spawnSync('bash', ['scripts/release-tag.sh'], { cwd: work, input: 'n\n', encoding: 'utf8' })
  return { status: run.status, stderr: run.stderr }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'propario-release-tag-'))
  const origin = join(dir, 'origin.git')
  const upstream = join(dir, 'upstream')
  work = join(dir, 'work')
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin)
  git(dir, 'clone', '-q', origin, upstream)
  mkdirSync(join(upstream, 'scripts'))
  for (const s of ['release-tag.sh', 'release-notes.sh']) copyFileSync(join(import.meta.dirname, '..', 'scripts', s), join(upstream, 'scripts', s))
  writeFileSync(join(upstream, 'package.json'), JSON.stringify({ version: '0.18.0' }))
  writeFileSync(
    join(upstream, 'CHANGELOG.md'),
    '# Changelog\n\n## 0.18.0 — 2026-12-20\n\n- Added: duels for three.\n\n## 0.17.3 — 2026-11-22\n\n- Changed: the room view.\n',
  )
  git(upstream, 'add', '.')
  git(upstream, 'commit', '-q', '-m', 'start')
  git(upstream, 'push', '-q', 'origin', 'main')
  git(dir, 'clone', '-q', origin, work)
  git(work, 'switch', '-q', '-c', 'feature')
  // The pull request is merged on GitHub: origin/main moves on while this clone sits on its branch.
  writeFileSync(join(upstream, 'notes.txt'), 'merged\n')
  git(upstream, 'add', '.')
  git(upstream, 'commit', '-q', '-m', 'merged pull request')
  git(upstream, 'push', '-q', 'origin', 'main')
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('release-tag', () => {
  it('reads origin/main, asks, and touches neither the branch nor the working tree', () => {
    writeFileSync(join(work, 'draft.txt'), 'not committed\n')
    expect(release()).toMatchObject({ status: 1, stderr: expect.stringContaining('nothing published') })
    expect(git(work, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('feature')
    expect(git(work, 'status', '--porcelain')).toBe('?? draft.txt')
    expect(git(work, 'worktree', 'list')).not.toContain('detached')
    expect(git(work, 'tag')).toBe('')
  })

  it('names security advisories that are not published yet, and says when it could not look', () => {
    const bin = join(dir, 'bin')
    mkdirSync(bin)
    const withGh = (script: string) => {
      writeFileSync(join(bin, 'gh'), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
      const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` }
      return spawnSync('bash', ['scripts/release-tag.sh'], { cwd: work, input: 'n\n', encoding: 'utf8', env }).stdout
    }
    expect(withGh('case "$3" in *state=draft*) echo "Unpublished security advisory: GHSA-x high A title" ;; esac')).toMatch(/GHSA-x[^]*Release v0\.18\.0/)
    // Without the GitHub CLI (127: no such command), too.
    expect(withGh('exit 127')).toMatch(/\(triage\) could not be listed/)
    expect(withGh('exit 1')).toMatch(/\(draft\) could not be listed/)
  })

  it('works while main is checked out in another worktree, and ignores local commits on main', () => {
    git(work, 'switch', '-q', 'main')
    writeFileSync(join(work, 'local.txt'), 'only here\n')
    git(work, 'add', '.')
    git(work, 'commit', '-q', '-m', 'local only')
    git(work, 'worktree', 'add', '-q', join(dir, 'other'), '-b', 'other')
    const run = spawnSync('bash', ['scripts/release-tag.sh'], { cwd: join(dir, 'other'), input: 'n\n', encoding: 'utf8' })
    expect(run.stdout).toContain('Release v0.18.0 from')
    expect(run.stdout).toContain('duels for three')
    expect(run.stderr).toContain('nothing published')
  })

  it('tags the commit of origin/main, not this branch', () => {
    // With the GitHub CLI installed the script then asks GitHub about a run; origin here is a local repository, so that part may fail.
    // An annotated tag needs an identity, which a CI machine does not have.
    const who = { GIT_AUTHOR_NAME: 'Ada', GIT_AUTHOR_EMAIL: 'ada@example.org', GIT_COMMITTER_NAME: 'Ada', GIT_COMMITTER_EMAIL: 'ada@example.org' }
    const run = spawnSync('bash', ['scripts/release-tag.sh'], { cwd: work, input: 'y\n', encoding: 'utf8', env: { ...process.env, ...who } })
    expect(git(work, 'ls-remote', '--tags', 'origin'), run.stderr).toContain('refs/tags/v0.18.0')
    expect(git(work, 'rev-parse', 'v0.18.0^{commit}')).toBe(git(work, 'rev-parse', 'origin/main'))
    expect(git(work, 'rev-parse', 'v0.18.0^{commit}')).not.toBe(git(work, 'rev-parse', 'HEAD'))
  })

  it('refuses a version that is tagged already', () => {
    git(work, 'tag', '-a', 'v0.18.0', '-m', 'v0.18.0', 'origin/main')
    expect(release()).toMatchObject({ status: 1, stderr: expect.stringContaining('exists already') })
  })
})
