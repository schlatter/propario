/**
 * What people see once after an update ("What's new"), at most four short lines in every language.
 * Only the newest release: the next one replaces it. The full list is CHANGELOG.md.
 */
import type { Locale } from './i18n'

export const RELEASE: { version: string; notes: Record<Locale, string[]> } = {
  version: '0.45.0',
  notes: {
    en: [
      'Side by side: back in the table, the products you compared are still selected.',
      'Taking products out no longer ends on an empty page: the last one stays.',
      'The large view of a picture there has the menu Edit picture.',
      'Quick changes on a slow connection are kept, also when you sign out right after.',
    ],
    de: [
      'Gegenüberstellung: Zurück in der Tabelle sind die verglichenen Produkte noch ausgewählt.',
      'Produkte herausnehmen endet nicht mehr auf einer leeren Seite: Das letzte bleibt stehen.',
      'Die große Ansicht eines Bildes hat dort das Menü Bild bearbeiten.',
      'Schnelle Änderungen bei langsamer Verbindung bleiben erhalten, auch wenn du dich gleich abmeldest.',
    ],
  },
}

/** The release part of a version like 0.2.0+4d837a1. */
export const releaseOf = (version: string) => version.split('+')[0]

export const notesFor = (version: string) => (releaseOf(version) === RELEASE.version ? RELEASE.notes : undefined)
