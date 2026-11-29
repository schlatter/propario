/**
 * What was bought, as a CSV file that Homebox (the self-hosted home inventory,
 * github.com/sysadminsmedia/homebox) imports: one row per product bought, in its own column
 * names (`HB.*`). Checked against Homebox 0.27 with `scripts/check-homebox.ts`.
 *
 * - `HB.import_ref` is the product's id: importing a newer export updates the same items instead
 *   of adding them again.
 * - Retired products are archived there; the day it arrived and the day it was retired, which
 *   Homebox has no field for, go into the notes.
 * - The shop link, the EAN and the way back to the comparison become custom fields, which Homebox
 *   shows as links. (`HB.url` is Homebox's own address of an item and is not read on import.)
 * - Pictures do not travel: Homebox imports no attachments from a CSV.
 *
 * Pure: no browser, no Dexie, so it is tested on its own.
 */
import type { Product, Project } from '../db/types'
import { displayName } from '../domain/display'
import type { Messages } from '../i18n/en'

/** Homebox's limits, in bytes of UTF-8 (Go's len): notes 1000, custom fields 500, other text 255. */
const NOTES_MAX = 1000
const FIELD_MAX = 500
const TEXT_MAX = 255

export const HOMEBOX_HEADERS = [
  'HB.import_ref',
  'HB.name',
  'HB.manufacturer',
  'HB.model_number',
  'HB.description',
  'HB.quantity',
  'HB.location',
  'HB.labels',
  'HB.purchase_date',
  'HB.purchase_price',
  'HB.purchase_from',
  'HB.warranty_expires',
  'HB.archived',
  'HB.notes',
  'HB.field.Link',
  'HB.field.GTIN',
  'HB.field.Propario',
] as const

/**
 * Spreadsheets run a cell that starts with = + - @ as a formula; a leading ' keeps it text, and
 * Homebox removes that ' again on import (its csv_formula.go does the same on export).
 */
const neutral = (s: string) => (/^'*[=+\-@\t\r]/.test(s) ? `'${s}` : s)

const cell = (s: string) => (/[",\n\r]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)

const bytes = (s: string) => new TextEncoder().encode(s).length

/** Shortened to fit, by whole characters, with an ellipsis (3 bytes) at the end. */
function clip(s: string, max: number): string {
  if (bytes(s) <= max) return s
  let out = ''
  for (const ch of s) {
    if (bytes(out + ch) > max - 3) break
    out += ch
  }
  return `${out}…`
}

/** One label per comparison: its category, else its name (commas would split it into several). */
const label = (project: Project) => (project.category || project.name).replace(/\s*,\s*/g, ' ').trim()

export function homeboxCsv(items: { product: Product; project: Project }[], m: Messages, origin: string): string {
  const rows = items
    .filter(({ product: p }) => p.purchase.status === 'purchased')
    .map(({ product: p, project }) => {
      const notes = [
        p.purchase.note.trim(),
        p.purchase.receivedOn && `${m.field.receivedOn}: ${p.purchase.receivedOn}`,
        p.purchase.retiredOn && `${m.field.retiredOn}: ${p.purchase.retiredOn}`,
      ]
        .filter(Boolean)
        .join('\n')
      const text = [
        `propario:${p.id}`,
        clip(displayName(p, m), TEXT_MAX),
        clip(p.brand.trim(), TEXT_MAX),
        clip((p.mpn || p.model).trim(), TEXT_MAX),
        clip(
          [p.productType, p.variant]
            .map((x) => x.trim())
            .filter(Boolean)
            .join(' · '),
          TEXT_MAX,
        ),
      ]
      return [
        ...text.map(neutral),
        '1',
        // Homebox puts every item in a place; one place for what came from here, to sort later.
        'Propario',
        neutral(clip(label(project), TEXT_MAX)),
        p.purchase.date,
        p.purchase.price === null ? '' : String(p.purchase.price),
        neutral(clip(p.purchase.retailer.trim(), TEXT_MAX)),
        p.purchase.warrantyUntil ?? '',
        p.purchase.retiredOn ? 'true' : 'false',
        neutral(clip(notes, NOTES_MAX)),
        // A shortened link would lead nowhere: one too long for Homebox stays out.
        /^https?:\/\//i.test(p.url) && bytes(p.url) <= FIELD_MAX ? p.url : '',
        neutral(p.gtin.trim()),
        `${origin}/p/${project.id}?product=${p.id}`,
      ]
    })
  return [HOMEBOX_HEADERS, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
