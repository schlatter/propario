// @vitest-environment node
/**
 * One story everywhere: the README says what the app's start page says (src/i18n/en.ts,
 * `overview`, which is also the website) – word for word, so they cannot contradict each other,
 * and the README's diagram names the steps of its "What it does". Change a text there, and this
 * test names every place to change with it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { en } from '../src/i18n/en'

const root = join(import.meta.dirname, '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
/** Visible words only: tags and Markdown emphasis out, entities decoded, whitespace as single spaces. */
const words = (text: string) =>
  text
    .replace(/<\/?(code|em|strong)>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\*\*/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')

const o = en.overview

it('the README tells the start page’s story in its words', () => {
  const story = [o.title, o.lead, o.whyTitle, ...o.why.map(([label]) => label), o.trustTitle.replace(/\.$/, ''), ...o.trust.flat(), o.aiTitle, o.aiText]
  const text = words(readme)
  expect(story.filter((s) => !text.includes(s))).toEqual([])
})

it('the README asks and answers the same questions as the start page', () => {
  const questions = [...readme.matchAll(/<details>([\s\S]*?)<\/details>/g)].map((m) => words(m[1]).trim())
  expect(questions).toEqual(o.faq.map(([q, a]) => `${q} ${a}`))
})

/** The steps of "What it does": the bold start of its first six points. */
const steps = [...readme.slice(readme.indexOf('## What it does')).matchAll(/^- \*\*(.+?)\.\*\*/gm)].slice(0, 6).map((m) => m[1])
const STEP_PICTURES = ['', '-narrow'].flatMap((size) => ['light', 'dark'].map((theme) => `docs/images/readme/how-it-works${size}-${theme}.svg`))

it('the start page names the same six steps as the README', () => {
  expect(o.steps.map(([title]) => title)).toEqual(steps)
})

it.each(STEP_PICTURES)('%s names the six steps of the README in order', (file) => {
  expect(steps).toHaveLength(6)
  const text = words(readFileSync(join(root, file), 'utf8'))
  const at = steps.map((t) => text.lastIndexOf(t))
  expect(at.every((i) => i >= 0)).toBe(true)
  expect([...at].sort((a, b) => a - b)).toEqual(at)
})
