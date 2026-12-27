/**
 * The figures of a LEGO set that are no minifigures – owls, a horse, a big figure – counted from
 * its parts list at Brickset. Used by the server, which reads the page, and by the browser, which
 * takes only these kinds and small counts from it.
 */
import type { Spec } from './product-facts.ts'

/** The animals LEGO names in its part names, as they stand there. */
const NAMED = [
  ...['owl', 'spider', 'bat', 'fish', 'crab', 'bird', 'squirrel', 'goat', 'cat', 'dog', 'horse', 'rat', 'mouse', 'frog', 'snake', 'rabbit', 'pig', 'cow'],
  ...['sheep', 'chicken', 'duck', 'parrot', 'monkey', 'bear', 'dolphin', 'shark', 'turtle', 'penguin', 'scorpion', 'fox', 'dragon'],
] as const
/** After them what LEGO only numbers ("ANIMAL NO. 31", "CREATURE, NO. 68"); a big figure stands before all. */
export const FIGURE_KINDS = ['bigfig', ...NAMED, 'animal', 'creature'] as const
export type FigureKind = (typeof FIGURE_KINDS)[number]

export const isPartsList = (url: string) => /^https?:\/\/(www\.)?brickset\.com\/inventories\//i.test(url)

/** A name that is the whole figure ("OWL, NO. 9", "FISH W. KNOB"), not a part or thing of one ("SPIDER'S WEB", "HORSE, HEAD"). */
function kindOf(name: string): FigureKind | undefined {
  const n = name.toLowerCase()
  // A big figure comes in parts; it has one left hand.
  if (/^giant\b.*\bleft hand\b/.test(n)) return 'bigfig'
  if (/\b(horn|head|body|tail|trunk|wing|wings|leg|legs|arm|hand|paw|jaw|neck|mane|saddle|bowl|bone|upper|lower|part|web|nest|egg)\b/.test(n)) return undefined
  const word = n.match(/^[a-z]+(?=$|,?\s*'?no\b|,?\s+w[./])/)?.[0]
  return FIGURE_KINDS.find((k) => k === word && k !== 'bigfig')
}

/** The figures in a parts list, one line per kind with its count. Split, not matched: the page is long and untrusted. */
export function figuresIn(html: string): Spec[] {
  const counts = new Map<FigureKind, number>()
  for (const row of html.split('<tr').slice(1)) {
    // Element, image, quantity, colour, category, design, name.
    const cells = row.split('<td').slice(1, 8)
    if (cells.length < 7) continue
    const text = (i: number) =>
      cells[i]
        .slice(0, 2000)
        // What stands between the tags.
        .split('<')
        .map((piece) => piece.slice(piece.indexOf('>') + 1))
        .join('')
        .replace(/&#39;/g, "'")
        .trim()
    if (!/^Animals (&|&amp;) Nature$/.test(text(4)) || !/^\d{1,2}$/.test(text(2))) continue
    const kind = kindOf(text(6))
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + Number(text(2)))
  }
  return [...counts].map(([name, n]) => ({ name, value: String(n) }))
}

/** "6 owls, 1 spider, 1 other animal", with each kind's name for one and for more: the big figure first, then the most, the unnamed last. '' when there are none. */
export function figuresText(specs: Spec[], names: Record<FigureKind | 'otherAnimal', readonly string[]>): string {
  const rank = (k: FigureKind) => (k === 'bigfig' ? 0 : k === 'animal' ? 2 : k === 'creature' ? 3 : 1)
  const found = FIGURE_KINDS.map((kind) => ({ kind, n: Number(specs.find((s) => s.name === kind && /^\d{1,3}$/.test(s.value))?.value ?? 0) }))
    .filter(({ n }) => n > 0)
    .sort((a, b) => rank(a.kind) - rank(b.kind) || b.n - a.n)
  const named = found.some(({ kind }) => rank(kind) === 1)
  return found.map(({ kind, n }) => `${n} ${names[kind === 'animal' && named ? 'otherAnimal' : kind][n === 1 ? 0 : 1]}`).join(', ')
}
