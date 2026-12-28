/**
 * Duels as a knockout tournament, one person at a time, like a World Cup: who wins a duel goes
 * on, who loses is out; the two who lose the semi-finals play for third place. First place needs
 * a win in every round.
 *
 * Stored are only who was drawn (`seeds`) and what was decided (`results`): the tree and every
 * place follow from these, so each place can be explained. A place exists only once it was
 * played. A tournament keeps its draw: a product excluded or deleted meanwhile gives its
 * opponent a walkover; one added later takes part after a new start.
 */
import type { Product, Ranking } from '../db/types.ts'
import { isGuestId } from '../shared/ids.ts'
import { isFavorite } from './verdict.ts'

/** Who stands on one side of a match: a product, nobody (bye), or not known yet. */
export type Slot = string | null | undefined

export interface Match {
  a: Slot
  b: Slot
  winner: Slot
  loser: Slot
}

export interface Tournament {
  /** The products taking part: drawn, and still there. */
  field: string[]
  /** The rounds of the tree, the final last. */
  rounds: Match[][]
  /** The match for third place; null in a tree without semi-finals. */
  third: Match | null
  /** The duels that can be played now, in the order they come. */
  open: Match[]
  done: number
  total: number
  finished: boolean
  /** Each product's place, as far as it was played. Who leaves in the same round shares it. */
  places: Map<string, number>
}

/** A ranking stored before tournaments (until 0.28) has no draw: it does not count any more. */
export const isTournament = (r: unknown): r is Ranking => !!r && Array.isArray((r as Ranking).seeds) && Array.isArray((r as Ranking).results)

/** The tournament to go on with: the stored one, or a fresh draw while nothing was played. */
export function begin(r: unknown, eligible: string[]): Ranking {
  if (isTournament(r) && r.results.length) return r
  return { seeds: eligible, results: [], ...(isTournament(r) && r.past ? { past: r.past } : {}) }
}

/** How many replaced tournaments stay: enough to look back, and the record stays small. */
export const KEPT = 5

/** A new tournament in place of `r`; a finished one is kept, an unfinished one discarded. */
export function restart(r: Ranking, eligible: string[], alive: ReadonlySet<string>, today: string): Ranking {
  const ended = tournament(r, alive).finished
  const past = [...(ended ? [{ until: today, seeds: r.seeds, results: r.results, out: r.seeds.filter((id) => !alive.has(id)) }] : []), ...(r.past ?? [])].slice(
    0,
    KEPT,
  )
  return { seeds: eligible, results: [], ...(past.length ? { past } : {}) }
}

/** The tournament after `winner` beat `loser`. */
export const decide = (r: Ranking, winner: string, loser: string): Ranking => ({ ...r, results: [...r.results, [winner, loser]] })

/** The tournament with its last duel taken back. */
export const undo = (r: Ranking): Ranking => ({ ...r, results: r.results.slice(0, -1) })

/** Positions of the seeds in a tree of `size` (a power of two): the first ones meet last. */
function draw(size: number): number[] {
  let order = [1]
  while (order.length < size) {
    const sum = order.length * 2 + 1
    order = order.flatMap((s) => [s, sum - s])
  }
  return order
}

/** The tree as it stands; `alive` are the products still in the comparison and not excluded. */
export function tournament(r: Ranking, alive: ReadonlySet<string>): Tournament {
  const match = (a: Slot, b: Slot): Match => {
    if (a === null && b !== undefined) return { a, b, winner: b, loser: null }
    if (b === null && a !== undefined) return { a, b, winner: a, loser: null }
    // The latest answer for this pair counts.
    const found = a && b ? r.results.findLast(([w, l]) => (w === a && l === b) || (w === b && l === a)) : undefined
    return { a, b, winner: found?.[0], loser: found?.[1] }
  }
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, r.seeds.length)))
  let slots: Slot[] = draw(size).map((seed) => {
    const id = r.seeds[seed - 1]
    return id !== undefined && alive.has(id) ? id : null
  })
  const rounds: Match[][] = []
  while (slots.length > 1) {
    const round: Match[] = []
    for (let i = 0; i < slots.length; i += 2) round.push(match(slots[i], slots[i + 1]))
    rounds.push(round)
    slots = round.map((x) => x.winner)
  }
  const semis = rounds[rounds.length - 2]
  const third = semis ? match(semis[0].loser, semis[1].loser) : null
  const final = rounds[rounds.length - 1][0]

  // Round by round, then third place, the final last – as at a World Cup.
  const all = [...rounds.slice(0, -1).flat(), ...(third ? [third] : []), final]
  const duels = all.filter((x) => x.a !== null && x.b !== null)
  const open = duels.filter((x) => x.a && x.b && !x.winner)
  const done = duels.filter((x) => x.winner).length

  const places = new Map<string, number>()
  // Out before the semi-finals: everyone leaving in a round shares the place behind those left.
  rounds.slice(0, -2).forEach((round, i) => {
    for (const x of round) if (x.loser) places.set(x.loser, 2 ** (rounds.length - 1 - i) + 1)
  })
  if (third?.winner) places.set(third.winner, 3)
  if (third?.loser) places.set(third.loser, 4)
  if (final.winner) places.set(final.winner, 1)
  if (final.loser) places.set(final.loser, 2)

  return { field: r.seeds.filter((id) => alive.has(id)), rounds, third, open, done, total: duels.length, finished: !!final.winner && !open.length, places }
}

/** A product's duels in a tournament, in the order of the rounds: how it got to its place. */
export function path(t: Tournament, id: string): { opponent: string; won: boolean; round: number | 'third' }[] {
  const out: { opponent: string; won: boolean; round: number | 'third' }[] = []
  const add = (x: Match, round: number | 'third') => {
    if (!x.winner || !x.loser || (x.winner !== id && x.loser !== id)) return
    out.push({ opponent: x.winner === id ? x.loser : x.winner, won: x.winner === id, round })
  }
  t.rounds.forEach((round, i) => round.forEach((x) => add(x, i)))
  if (t.third) add(t.third, 'third')
  return out
}

export interface Standing {
  id: string
  /** The average of the places in the tournaments it took part in. */
  average: number
  /** In how many of the tournaments it took part. */
  played: number
  /** The joint place; equal results share it. */
  place: number
}

/**
 * Everyone's finished tournaments joined: by the average place; who took part in more of them
 * comes before. Equal results share a place – nothing but the duels decides.
 */
export function joint(finished: Tournament[], fallback: string[]): Standing[] {
  const rows = fallback.flatMap((id, i) => {
    const places = finished.flatMap((t) => t.places.get(id) ?? [])
    return places.length ? [{ id, i, played: places.length, average: places.reduce((a, b) => a + b, 0) / places.length }] : []
  })
  rows.sort((a, b) => b.played - a.played || a.average - b.average || a.i - b.i)
  const out: Standing[] = []
  rows.forEach(({ id, average, played }, i) => {
    const before = out[i - 1]
    out.push({ id, average, played, place: before && before.played === played && before.average === average ? before.place : i + 1 })
  })
  return out
}

/**
 * What goes into the duels – the narrow choice, so a decision comes fast: products someone
 * starred, and products everyone who gave verdicts in this comparison likes (with two people:
 * both). Nothing excluded. The same for everyone, in the order given, which does not tell why a
 * product is in. A guest's verdicts change nothing here: one asked for their opinion must not push
 * the others' products out, or find out by trying what they said (server/guests.ts).
 */
export function lineUp(products: Product[]): Product[] {
  const voters = new Set(products.flatMap((p) => Object.keys(p.votes ?? {})).filter((id) => !isGuestId(id)))
  const likedByAll = (p: Product) => voters.size > 0 && [...voters].every((id) => p.votes?.[id] === 'like')
  return products.filter((p) => p.candidate !== 'excluded' && (isFavorite(p) || likedByAll(p)))
}

/** The line-up as one person's draw seeds it: one's own stars first, then the others', then the liked ones. */
export function startOrder(products: Product[], userId: string): string[] {
  const weight = (p: Product) => (isFavorite(p, userId) ? 0 : isFavorite(p) ? 1 : 2)
  return lineUp(products)
    .map((p, i) => ({ id: p.id, w: weight(p), i }))
    .sort((a, b) => a.w - b.w || a.i - b.i)
    .map((x) => x.id)
}

/** The products a tournament can still be played with. */
export const aliveIds = (products: Product[]) => new Set(products.filter((p) => p.candidate !== 'excluded').map((p) => p.id))

/** Everyone's tournaments in a comparison, as they stand. */
export function everyone(rankings: Record<string, Ranking> | undefined, products: Product[]): [string, Tournament][] {
  const alive = aliveIds(products)
  return Object.entries(rankings ?? {})
    .filter(([, r]) => isTournament(r) && r.results.length)
    .map(([id, r]): [string, Tournament] => [id, tournament(r, alive)])
}

/** Each product's place for the table, from the finished tournaments. Empty before the first one. */
export function places(rankings: Record<string, Ranking> | undefined, products: Product[]): Map<string, number> {
  const finished = everyone(rankings, products)
    .map(([, t]) => t)
    .filter((t) => t.finished)
  return new Map(
    joint(
      finished,
      products.map((p) => p.id),
    ).map((x) => [x.id, x.place]),
  )
}
