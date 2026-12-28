import { describe, expect, it } from 'vitest'
import { aliveIds, begin, decide, joint, KEPT, lineUp, path, places, restart, startOrder, tournament, undo } from '../src/domain/duel'
import { makeProduct } from '../src/db/factories'
import type { Ranking } from '../src/db/types'
import { newGuestId, newId } from '../src/shared/ids'

const letters = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i))

/** Plays every duel with a fixed taste: the better product is the one earlier in `taste`. */
function play(seeds: string[], taste = seeds, alive = new Set(seeds)) {
  let r: Ranking = { seeds, results: [] }
  for (let t = tournament(r, alive); t.open.length; t = tournament(r, alive)) {
    const [a, b] = [t.open[0].a!, t.open[0].b!]
    r = taste.indexOf(a) < taste.indexOf(b) ? decide(r, a, b) : decide(r, b, a)
  }
  return { r, t: tournament(r, alive) }
}

describe('duels as a knockout tournament', () => {
  it('draws so that the first seeds get the byes and meet last', () => {
    const t = tournament({ seeds: letters(7), results: [] }, new Set(letters(7)))
    expect(t.rounds[0].map((x) => [x.a, x.b])).toEqual([
      ['a', null],
      ['d', 'e'],
      ['b', 'g'],
      ['c', 'f'],
    ])
    expect(t.rounds.map((r) => r.length)).toEqual([4, 2, 1])
  })

  it('needs n − 1 duels and one for third place', () => {
    for (const [n, duels] of [
      [2, 1],
      [3, 2],
      [4, 4],
      [7, 7],
      [8, 8],
      [13, 13],
    ]) {
      const { r, t } = play(letters(n))
      expect([n, r.results.length, t.total, t.finished]).toEqual([n, duels, duels, true])
    }
  })

  it('gives first place only for a win in every round: one late win is not enough', () => {
    // The last one drawn beats whoever it meets; everyone else follows the alphabet.
    const { t } = play(letters(8), ['h', ...letters(7)])
    expect(path(t, 'h').map((d) => d.won)).toEqual([true, true, true])
    expect(t.places.get('h')).toBe(1)
  })

  it('places everyone by the round they left in; the same round shares a place', () => {
    const { t } = play(letters(8))
    expect(letters(8).map((id) => t.places.get(id))).toEqual([1, 2, 3, 4, 5, 5, 5, 5])
    expect(path(t, 'c')).toEqual([
      { opponent: 'f', won: true, round: 0 },
      { opponent: 'b', won: false, round: 1 },
      { opponent: 'd', won: true, round: 'third' },
    ])
  })

  it('shows a place only once it was played', () => {
    const alive = new Set(letters(8))
    const r = decide({ seeds: letters(8), results: [] }, 'a', 'h')
    expect([...tournament(r, alive).places]).toEqual([['h', 5]])
  })

  it('takes a duel back', () => {
    const { r } = play(letters(4))
    expect(tournament(undo(r), new Set(letters(4))).finished).toBe(false)
  })

  it('gives a walkover to the opponent of a product that left, keeping the draw', () => {
    const { r } = play(letters(4))
    const t = tournament(r, new Set(['b', 'c', 'd']))
    expect(t.rounds[0][0]).toMatchObject({ a: null, b: 'd', winner: 'd' })
    // d now meets b in the final, which was not played yet.
    expect(t.finished).toBe(false)
    expect(t.open.map((x) => [x.a, x.b])).toEqual([['d', 'b']])
  })

  it('draws anew as long as nothing was played, and not after', () => {
    expect(begin(undefined, ['a', 'b']).seeds).toEqual(['a', 'b'])
    expect(begin({ seeds: ['a'], results: [] }, ['a', 'b']).seeds).toEqual(['a', 'b'])
    expect(begin({ seeds: ['a', 'b'], results: [['a', 'b']] }, ['a', 'b', 'c']).seeds).toEqual(['a', 'b'])
    // A ranking from before tournaments has no draw.
    expect(begin({ order: ['b', 'a'], settled: 1, next: 2 }, ['a', 'b']).results).toEqual([])
  })

  it('keeps a finished tournament when a new one starts, as it stood then', () => {
    const alive = new Set(letters(4))
    const first = play(letters(4)).r
    const next = restart(first, [...letters(4), 'e'], alive, '2026-12-05')
    expect(next).toEqual({ seeds: [...letters(4), 'e'], results: [], past: [{ until: '2026-12-05', seeds: first.seeds, results: first.results, out: [] }] })
    // It stays through the fresh draw and the duels that follow.
    expect(begin(next, ['a', 'b']).past).toEqual(next.past)
    expect(undo(decide(begin(next, ['a', 'b']), 'a', 'b')).past).toEqual(next.past)
    // An unfinished tournament is discarded, the earlier ones are not.
    expect(restart(decide(next, 'd', 'e'), ['a', 'b'], new Set(letters(5)), '2026-12-06')).toEqual({ seeds: ['a', 'b'], results: [], past: next.past })
    // Who was excluded by then is remembered, so the old tree reads the same later.
    const without = play(letters(3), letters(3), new Set(['a', 'b'])).r
    expect(restart(without, ['a', 'b'], new Set(['a', 'b']), '2026-12-07').past![0].out).toEqual(['c'])
    // Only the last few stay, the newest first.
    let r = next
    for (let i = 1; i <= KEPT + 1; i++) r = restart({ ...play(['a', 'b']).r, past: r.past }, ['a', 'b'], alive, `2027-01-0${i}`)
    expect(r.past!.map((x) => x.until)).toEqual(['2027-01-06', '2027-01-05', '2027-01-04', '2027-01-03', '2027-01-02'])
  })

  it('says who took part, so unequal tournaments can be told apart', () => {
    expect(tournament({ seeds: ['a', 'b', 'c'], results: [] }, new Set(['a', 'c'])).field).toEqual(['a', 'c'])
  })

  it('joins finished tournaments by the average place; equal results share a place', () => {
    const ada = play(letters(4)).t
    const grace = play(letters(4), ['b', 'a', 'c', 'd']).t
    expect(joint([ada, grace], letters(4)).map((x) => [x.id, x.average, x.place])).toEqual([
      ['a', 1.5, 1],
      ['b', 1.5, 1],
      ['c', 3, 3],
      ['d', 4, 4],
    ])
  })

  it('duels only the narrow choice: starred by someone, or liked by everyone who judged; nothing excluded', () => {
    const pid = '00000000-0000-4000-8000-000000000000'
    const both = makeProduct(pid, { votes: { ada: 'like', grace: 'like' } })
    const onlyAda = makeProduct(pid, { votes: { ada: 'like', grace: 'neutral' } })
    const graceStar = makeProduct(pid, { favorites: { grace: true }, votes: { ada: 'dislike' } })
    const adaStar = makeProduct(pid, { favorites: { ada: true } })
    const oldStar = makeProduct(pid, { favorite: true })
    const out = makeProduct(pid, { votes: { ada: 'like', grace: 'like' }, candidate: 'excluded' })
    const all = [both, onlyAda, graceStar, adaStar, oldStar, out]
    // Ada's own stars first, then everyone else's (an old shared star too), then what all like.
    expect(startOrder(all, 'ada')).toEqual([adaStar.id, oldStar.id, graceStar.id, both.id])
    // The same products for Grace, her star first.
    expect(new Set(startOrder(all, 'grace'))).toEqual(new Set(startOrder(all, 'ada')))
    expect(startOrder(all, 'grace').slice(0, 2)).toEqual([graceStar.id, oldStar.id])
    // Alone in a comparison, one's own like is everyone's.
    expect(startOrder([makeProduct(pid, { votes: { ada: 'like' } })], 'ada')).toHaveLength(1)
  })

  it('gives the table places from finished tournaments only', () => {
    const pid = '00000000-0000-4000-8000-000000000000'
    const [a, b] = [0, 1].map(() => makeProduct(pid))
    const other = makeProduct(pid)
    const list = [a, b, other]
    expect(aliveIds(list).size).toBe(3)
    expect(places(undefined, list).size).toBe(0)
    expect(places({ ada: { seeds: [a.id, b.id], results: [] } }, list).size).toBe(0)
    expect([...places({ ada: { seeds: [a.id, b.id], results: [[b.id, a.id]] } }, list)]).toEqual([
      [b.id, 1],
      [a.id, 2],
    ])
  })
})

describe('the line-up with guests', () => {
  it('stays as it is whatever a guest says, and does not tell stars from thumbs by its order', () => {
    const [ada, grace, guest] = [newId(), newId(), newGuestId()]
    const all = { [ada]: 'like', [grace]: 'like' } as const
    const products = [
      makeProduct('p', { votes: all }),
      makeProduct('p', { favorites: { [ada]: true }, votes: { [ada]: 'neutral' } }),
      makeProduct('p', { votes: { [ada]: 'like' } }),
    ]
    const ids = (list: typeof products) => lineUp(list).map((p) => p.id)
    const before = ids(products)
    expect(before).toEqual([products[0].id, products[1].id])
    expect(startOrder(products, ada)).toEqual([products[1].id, products[0].id])
    for (const vote of ['like', 'neutral', 'dislike'] as const) {
      const judged = products.map((p, i) => (i === 1 ? p : { ...p, votes: { ...p.votes, [guest]: vote } }))
      expect(ids(judged)).toEqual(before)
      expect(startOrder(judged, ada)).toEqual(startOrder(products, ada))
    }
    // A guest alone brings nothing into the duels.
    expect(lineUp([makeProduct('p', { votes: { [guest]: 'like' } })])).toEqual([])
  })
})
