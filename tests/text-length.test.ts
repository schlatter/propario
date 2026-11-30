// @vitest-environment node
/**
 * Short texts on screen (docs/brand.md, "Text on screen"): at most one short sentence in the
 * flow, everything longer behind ⓘ. A text longer than MAX in English or German fails, unless its
 * key says it is not in the flow: `…Hint`/`…info` (behind ⓘ or in a tooltip) or `…Prompt`
 * (sent to one's AI, never shown). The start page tells its story in its own words (`overview`,
 * tests/docs-consistency.test.ts).
 */
import { describe, expect, it } from 'vitest'
import { de } from '../src/i18n/de'
import { en } from '../src/i18n/en'

const MAX = 120
const OFF_SCREEN = /(Hint|hint|info|Info|Prompt|prompt)$/
/** Read by one's AI, not by people: the format an answer comes back in. */
const FOR_AI = new Set(['ai.startFormat', 'ai.linkRule'])

/**
 * Longer than the rule from before it. Shorten one when its page is touched (or move it behind
 * ⓘ as a `…Hint`), then take it off this list; nothing new is added here.
 */
const KNOWN_LONG = new Set([
  'ai.noTable',
  'ai.problem.credit',
  'ai.problem.key',
  'ai.problem.rate',
  'ai.settings.subscription',
  'auth.recoveryAfterUse',
  'auth.recoveryText',
  'backup.intro',
  'backup.legacyText',
  'backup.replaceConfirmText',
  'debug.privacy',
  'debug.text',
  'filter.builtIn',
  'filter.helpSyntax',
  'firstSteps.goalPlaceholder',
  'home.deleteText',
  'importer.intro',
  'merge.intro',
  'merge.noTable',
  'pageUpdate.duplicateText',
  'pictureView.areaLabel',
  'pictureView.hintDrawing',
])

/** Every text with its key; a function is asked with 2 for each argument (plurals are longer). */
function texts(messages: object, path = ''): [string, string][] {
  return Object.entries(messages).flatMap(([k, v]): [string, string][] => {
    const key = path ? `${path}.${k}` : k
    if (typeof v === 'string') return [[key, v]]
    if (typeof v === 'function') {
      // A few take lists or objects; those are left to their own tests.
      try {
        const out = (v as (...a: number[]) => unknown)(...Array.from({ length: v.length }, () => 2))
        return typeof out === 'string' ? [[key, out]] : []
      } catch {
        return []
      }
    }
    if (v && typeof v === 'object') return texts(v, key)
    return []
  })
}

const inFlow = (key: string) => !key.startsWith('overview.') && !FOR_AI.has(key) && !OFF_SCREEN.test(key.split('.').pop()!)

describe('texts on screen are short', () => {
  for (const [lang, messages] of [
    ['en', en],
    ['de', de],
  ] as const) {
    it(`${lang}: at most ${MAX} characters in the flow, the rest behind ⓘ`, () => {
      const long = texts(messages)
        .filter(([key, text]) => inFlow(key) && !KNOWN_LONG.has(key) && text.length > MAX)
        .map(([key, text]) => `${key} (${text.length})`)
      expect(long, 'Shorten these, or move them behind ⓘ as a …Hint (docs/brand.md, "Text on screen")').toEqual([])
    })
  }

  it('the list of texts from before the rule only shrinks', () => {
    const all = new Map([...texts(en), ...texts(de).map(([k, t]) => [`de:${k}`, t] as [string, string])])
    const short = [...KNOWN_LONG].filter((key) => (all.get(key)?.length ?? 0) <= MAX && (all.get(`de:${key}`)?.length ?? 0) <= MAX)
    expect(short, 'Short now: take them off KNOWN_LONG').toEqual([])
  })
})
