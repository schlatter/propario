/**
 * What people see once after an update ("What's new"), at most four short lines in every language.
 * Only the newest release: the next one replaces it. The full list is CHANGELOG.md.
 */
import type { Locale } from './i18n'

export const RELEASE: { version: string; notes: Record<Locale, string[]> } = {
  version: '0.44.0',
  notes: {
    en: [
      'Start with your own AI: copy once, paste once. A name is enough, a budget and a goal help.',
      'In the preview you set each criterion to Must have or Nice to have and see which products fit.',
      'Requirements are only Must have or Nice to have, and every nice-to-have counts the same.',
      'So the fit of your existing comparisons, and their order by it, can change.',
    ],
    de: [
      'Start mit deiner eigenen KI: einmal kopieren, einmal einfügen. Ein Name genügt, Budget und Ziel helfen.',
      'In der Vorschau machst du jedes Kriterium zu Muss oder Wunsch und siehst, welche Produkte passen.',
      'Anforderungen sind nur noch Muss oder Wunsch, und jeder Wunsch zählt gleich viel.',
      'Dadurch kann sich in bestehenden Vergleichen die Eignung ändern, und damit die Reihenfolge nach Eignung.',
    ],
  },
}

/** The release part of a version like 0.2.0+4d837a1. */
export const releaseOf = (version: string) => version.split('+')[0]

export const notesFor = (version: string) => (releaseOf(version) === RELEASE.version ? RELEASE.notes : undefined)
