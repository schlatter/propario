import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LOCALES } from '../src/i18n'
import { notesFor, RELEASE } from '../src/releases'

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const changelog = readFileSync('CHANGELOG.md', 'utf8')
const semver = (v: string) => v.split('.').map(Number)

describe('releases', () => {
  it('has at most four short lines, in every language', () => {
    for (const locale of Object.keys(LOCALES)) {
      const notes = RELEASE.notes[locale as keyof typeof RELEASE.notes]
      expect(notes.length, locale).toBeGreaterThan(0)
      expect(notes.length, locale).toBeLessThanOrEqual(4)
      for (const line of notes) expect(line.length, line).toBeLessThanOrEqual(110)
    }
  })

  it('belongs to the minor version in package.json, as only a patch comes without notes', () => {
    const [notes, app] = [semver(RELEASE.version), semver(pkg.version)]
    expect(notes.slice(0, 2)).toEqual(app.slice(0, 2))
    expect(notes[2]).toBeLessThanOrEqual(app[2])
  })

  it('has notes for its own version, whatever the build, and for no other', () => {
    expect(notesFor(`${RELEASE.version}+4d837a1`)).toBe(RELEASE.notes)
    expect(notesFor('0.1.0')).toBeUndefined()
  })

  it('every release in package.json has a changelog entry', () => {
    expect(changelog).toMatch(new RegExp(`^## ${pkg.version.replace(/\./g, '\\.')} — \\d{4}-\\d{2}-\\d{2}$`, 'm'))
    expect(changelog).toMatch(/^## Unreleased$/m)
  })
})
