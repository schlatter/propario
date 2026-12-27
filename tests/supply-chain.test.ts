// @vitest-environment node
/**
 * What Propario is built from cannot change unnoticed: every Action and base image is pinned to
 * exact contents, the scans stay in CI, and Dependabot proposes a new version only once it has
 * been out for a week (most poisoned releases are found and pulled within days).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const workflows = readdirSync(join(root, '.github/workflows')).map((f) => `.github/workflows/${f}`)

describe('supply chain', () => {
  it('pins every GitHub Action to a commit, with its version as a comment', () => {
    for (const file of workflows) {
      for (const line of read(file)
        .split('\n')
        .filter((l) => /^\s*-?\s*uses:/.test(l))) {
        expect(line, file).toMatch(/uses: [\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d/)
      }
    }
  })

  it('pins every base image of the container by its digest', () => {
    const from = read('Dockerfile')
      .split('\n')
      .filter((l) => /^FROM /i.test(l))
    expect(from.length).toBeGreaterThan(0)
    for (const line of from) expect(line).toMatch(/^FROM (--platform=\$BUILDPLATFORM )?\S+@sha256:[0-9a-f]{64}( AS \w+)?$/)
  })

  it('keeps the dependency audit, the secret scan and the repo policy in CI and before each commit', () => {
    const ci = read('.github/workflows/ci.yml')
    expect(ci).toMatch(/npm audit --omit=dev --audit-level=high/)
    expect(ci).toMatch(/npm audit signatures/)
    // Exactly these lines: no other condition, no warn-only.
    expect(ci).toMatch(
      /dependency-review-action@.*\n +if: github\.event_name == 'pull_request'\n +with:\n +fail-on-severity: high\n +fail-on-scopes: runtime, development\n +- /,
    )
    expect(ci).toMatch(/gitleaks\/gitleaks-action@/)
    expect(ci).toMatch(/scripts\/check-repo-policy.sh --tree/)
    expect(ci).toMatch(/^ +run: pipx run --spec zizmor==[\d.]+ zizmor --offline --no-progress \.github$/m)
    // CI runs code from pull requests: it may only read.
    expect(ci).not.toMatch(/:\s*write/)
    expect(read('.pre-commit-config.yaml')).toMatch(/id: gitleaks/)
  })

  it('runs every part of npm run verify in CI, each also when one before it failed, and none only as a warning', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    const ci = read('.github/workflows/ci.yml')
    const always = '        if: ${{ !cancelled() }}\n'
    // Without a condition on the job itself, which would skip all of it.
    expect(ci).toMatch(/^  verify:\n    name: .+\n    runs-on: ubuntu-latest\n(    #.*\n)*    timeout-minutes: \d+\n    steps:\n/m)
    const steps = [...ci.matchAll(/^      - run: (npm (?:run [\w:]+|test))\n(.*\n)/gm)]
    expect(steps.map((s) => s[1]).join(' && ')).toBe(scripts.verify)
    for (const [, name, next] of steps) expect(next, name).toBe(always)
    for (const audit of ['npm audit --omit=dev --audit-level=high', 'npm audit signatures']) expect(ci).toContain(`      - run: ${audit}\n${always}`)
    expect(ci).not.toMatch(/continue-on-error|\|\| true/)
  })

  it('scans every pull request with CodeQL, from forks and Dependabot too, and runs none of its code', () => {
    const flow = read('.github/workflows/codeql.yml')
    // The rule for main waits for this result: a filter or a condition would block those it skips.
    expect(flow).toMatch(/^  pull_request:\n  schedule:$/m)
    expect(flow).not.toMatch(/^\s*(- )?(if|paths|paths-ignore|continue-on-error|upload|run):|pull_request_target/m)
    expect(flow).toContain('language: [actions, javascript-typescript]')
    expect(flow.match(/\w+(-\w+)*: write/g)).toEqual(['security-events: write'])
  })

  it('runs only the three rule checks from main, with nothing from the pull request and no right to write', () => {
    // Events that run with this repository's rights although somebody else caused them.
    const trusted = workflows.filter((file) => /pull_request_target|workflow_run|issue_comment/.test(read(file)))
    // The policy "Rule checks run from main" in the repository's settings names the same three.
    expect(trusted.sort()).toEqual(['issue', 'review', 'security-files'].map((name) => `.github/workflows/${name}.yml`))
    for (const file of trusted) {
      const flow = read(file).replace(/^ *#.*\n/gm, '') // without comments
      // Only from main: with pull_request as well, the pull request's own version would answer too.
      expect(flow, file).toMatch(/^on:\n  pull_request_target:.*\n    types: \[opened, edited, synchronize, reopened\]\n\npermissions: \{\}$/m)
      const rights = flow.split(/^ +permissions:.*\n/m).slice(1)
      for (const block of rights) expect(block.split(/^ +(?:steps|env|runs-on):/m)[0], file).toMatch(/^( +(contents|pull-requests): read( #.*)?\n)+$/)
      expect(flow.match(/permissions:/g)?.length, file).toBe(rights.length + 1)
      // No action, so no checkout; nothing fetched or run; a description is data, never part of a script.
      expect(flow, file).not.toMatch(/uses:|secrets|\b(eval|source|curl|wget|npx|npm|node|git|python3?)\b|\b(ba|z)?sh\b|repo clone|pr checkout/)
      expect(flow.replace(/^ +[A-Z_]+: \$\{\{ [\w.]+ \}\}$/gm, ''), file).not.toContain('${{')
    }
  })

  it('lets Dependabot watch dependencies, Actions and the base image, each a week after release', () => {
    const config = read('.github/dependabot.yml')
    const blocks = config.split(/\n(?=  - package-ecosystem:)/).slice(1)
    expect(blocks.map((b) => b.match(/package-ecosystem: (\S+)/)?.[1]).sort()).toEqual(['docker', 'github-actions', 'npm'])
    for (const block of blocks) expect(Number(block.match(/default-days: (\d+)/)?.[1]), block).toBeGreaterThanOrEqual(7)
  })

  it('lets npm add a version only a week after its release, and run no install scripts', () => {
    const npmrc = read('.npmrc')
    expect(Number(npmrc.match(/^min-release-age=(\d+)$/m)?.[1])).toBeGreaterThanOrEqual(7)
    expect(npmrc).toMatch(/^ignore-scripts=true$/m)
  })

  it('merges by itself only Dependabot’s npm minor and patch updates, running nothing from them', () => {
    const flow = read('.github/workflows/dependabot-automerge.yml')
    expect(flow).toContain("github.event.pull_request.user.login == 'dependabot[bot]'")
    expect(flow).toContain("startsWith(github.head_ref, 'dependabot/npm_and_yarn/minor-and-patch-')")
    // --auto waits for the ruleset's required checks; without it the merge would not.
    expect(flow).toContain('gh pr merge --auto --squash')
    expect(flow).not.toMatch(/uses:|pull_request_target/)
  })
})
