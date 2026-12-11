/**
 * Draws the README's pictures – the four promises under the title, the six steps of "How it
 * works" (wide and narrow) and the demo link – light and dark, into docs/images/readme/.
 *
 *   node scripts/readme-art.ts
 *
 * Change them here, never in the SVGs. The symbols are shared with the start page
 * (src/shared/symbols.ts); the app keeps its own glyphs (docs/brand.md). The steps' words are those of
 * "What it does" in README.md; tests/docs-consistency.test.ts keeps them in step.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { SYMBOLS } from '../src/shared/symbols.ts'

const DIR = 'docs/images/readme'
const FONT = "system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
const THEMES = {
  light: { ink: '#1f2328', petrol: '#1f7a80', tile: '#1f7a801f', arrow: '#8a9597' },
  dark: { ink: '#e6edf3', petrol: '#5cbcc1', tile: '#5cbcc126', arrow: '#6e7a7c' },
}
const AMBER = '#f2b33d'
const AMBER_INK = '#1d1503'
type Theme = (typeof THEMES)['light']

const symbol = (name: string, x: number, y: number, size: number, color: string) =>
  `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${(SYMBOLS as Record<string, string>)[name]}"/></g>`

/** Text is fitted into an estimated width, so another system font cannot make it overflow. */
const fit = (s: string, size: number, weight: number) => Math.round(s.length * size * (weight >= 600 ? 0.58 : 0.54))
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const text = (s: string, x: number, y: number, size: number, weight: number, color: string, anchor = 'start') =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" textLength="${fit(s, size, weight)}" lengthAdjust="spacingAndGlyphs">${esc(s)}</text>`

const svg = (w: number, h: number, label: string, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">\n` +
  `  <title>${esc(label)}</title>\n  ${body}\n</svg>\n`

// ---------- the four promises: one picture each, so a line breaks between them, never inside ----------

const PROMISES: [string, string, string][] = [
  ['self-hosted', 'server', 'Self-hosted'],
  ['private', 'shield', 'Private by default'],
  ['passkeys', 'fingerprint', 'Passkeys'],
  ['free-software', 'heartHands', 'Free software'],
]

function promise(icon: string, label: string, t: Theme) {
  const w = 30 + fit(label, 15, 500) + 4
  return svg(w, 24, label, symbol(icon, 0, 1, 22, t.petrol) + text(label, 30, 17.5, 15, 500, t.ink))
}

// ---------- how it works ----------

const STEPS: [string, string, string][] = [
  ['link', 'One link', 'is enough'],
  ['checks', 'Define your', 'requirements'],
  ['columns', 'Side by side, not', 'all over the place'],
  ['thumbs', 'Sort out', 'quickly'],
  ['swords', 'Settle it', 'in duels'],
  ['people', 'Decide', 'together'],
]
const STEPS_LABEL =
  'How you decide with Propario: 1 One link is enough, 2 Define your requirements, 3 Side by side, not all over the place, 4 Sort out quickly, 5 Settle it in duels, 6 Decide together.'

function step(i: number, cx: number, y: number, t: Theme) {
  const [icon, a, b] = STEPS[i]
  return (
    `<rect x="${cx - 28}" y="${y + 6}" width="56" height="56" rx="16" fill="${t.tile}"/>` +
    symbol(icon, cx - 14, y + 20, 28, t.petrol) +
    `<circle cx="${cx + 26}" cy="${y + 8}" r="10" fill="${AMBER}"/>` +
    `<text x="${cx + 26}" y="${y + 12.5}" font-family="${FONT}" font-size="12" font-weight="700" fill="${AMBER_INK}" text-anchor="middle">${i + 1}</text>` +
    text(a, cx, y + 84, 13.5, 600, t.ink, 'middle') +
    text(b, cx, y + 102, 13.5, 600, t.ink, 'middle')
  )
}
const arrow = (x: number, y: number, t: Theme) =>
  `<path d="M${x - 9} ${y}h18m-5-5l5 5-5 5" fill="none" stroke="${t.arrow}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`

function steps(columns: number, colWidth: number, t: Theme) {
  const rows = Math.ceil(STEPS.length / columns)
  const rowHeight = 120
  let body = ''
  STEPS.forEach((_, i) => {
    const row = Math.floor(i / columns)
    const col = i % columns
    const cx = col * colWidth + colWidth / 2
    body += step(i, cx, row * rowHeight, t)
    if (col < columns - 1 && i < STEPS.length - 1) body += arrow(cx + colWidth / 2, row * rowHeight + 34, t)
  })
  return svg(columns * colWidth, rows * rowHeight - 8, STEPS_LABEL, body)
}

// ---------- the demo: a quiet pill leading the row of links ----------

function demoPill(t: Theme) {
  const label = 'Try the demo'
  const w = 34 + fit(label, 14, 600) + 16
  return svg(
    w,
    30,
    'Try the demo, right in your browser',
    `<rect x="0.5" y="0.5" width="${w - 1}" height="29" rx="14.5" fill="${t.tile}" stroke="${t.petrol}" stroke-opacity="0.45"/>` +
      `<path d="M14 10v10l8.5-5z" fill="${t.petrol}" stroke="${t.petrol}" stroke-width="1.5" stroke-linejoin="round"/>` +
      text(label, 32, 19.5, 14, 600, t.petrol),
  )
}

mkdirSync(DIR, { recursive: true })
for (const [name, t] of Object.entries(THEMES)) {
  for (const [file, icon, label] of PROMISES) writeFileSync(`${DIR}/${file}-${name}.svg`, promise(icon, label, t))
  writeFileSync(`${DIR}/how-it-works-${name}.svg`, steps(6, 148, t))
  writeFileSync(`${DIR}/how-it-works-narrow-${name}.svg`, steps(3, 150, t))
  writeFileSync(`${DIR}/demo-${name}.svg`, demoPill(t))
}
console.log(`Written to ${DIR}/`)
