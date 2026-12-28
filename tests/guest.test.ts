import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../src/api'
import { asComparison, loadGuest, saveGuest, withChange, type GuestView } from '../src/guest'
import { newGuestId, newId } from '../src/shared/ids'

const [a, b, width, picture, further] = [newId(), newId(), newId(), newId(), newId()]
const view: GuestView = {
  id: newGuestId(),
  name: 'Hedy',
  expiresAt: 1,
  comparison: 'Sideboard',
  fields: [{ id: width, name: 'Width', type: 'number', unit: 'cm', formula: null }],
  products: [
    { id: a, brand: 'Nordlund', model: 'Alba', price: 499, pictures: [picture, further], values: { [width]: 120 } },
    { id: b, brand: '', model: 'Brisa', price: null, pictures: [], values: {} },
  ],
  lineUp: [a, b],
  votes: { [a]: 'like' },
  duel: null,
}

describe("a guest's view", () => {
  it('becomes a comparison for the same cards and duels as everyone has', () => {
    const { project, products, properties, requirements } = asComparison({ ...view, duel: { seeds: [a, b], results: [[b, a]] } })
    expect(project).toMatchObject({ name: 'Sideboard', rankings: { [view.id]: { seeds: [a, b], results: [[b, a]] } }, decisionProductId: null })
    expect(products).toMatchObject([
      { id: a, order: 0, votes: { [view.id]: 'like' }, image: `/api/images/${picture}`, images: [`/api/images/${further}`], values: { [width]: 120 } },
      { id: b, order: 1, votes: {}, image: '', images: [], price: null },
    ])
    expect(properties).toMatchObject([{ id: width, projectId: project.id, better: '' }])
    expect(requirements).toEqual([])
  })

  it('shows a change at once: a verdict given and taken back, a duel begun and taken back', () => {
    const judged = withChange(view, { product: b, vote: 'dislike' })
    expect(judged.votes).toEqual({ [a]: 'like', [b]: 'dislike' })
    expect(withChange(judged, { product: a, vote: null }).votes).toEqual({ [b]: 'dislike' })
    const duel = { seeds: [a, b], results: [[a, b]] as [string, string][] }
    expect(withChange(view, { duel }).duel).toEqual(duel)
    expect(withChange(view, { duel: { ...duel, results: [] } }).duel).toBeNull()
    expect(view.votes).toEqual({ [a]: 'like' })
  })
})

describe("a guest's requests", () => {
  afterEach(() => vi.unstubAllGlobals())
  const answers = (status: number, body: unknown) => {
    const fetch = vi.fn(async (_path: string, _init: RequestInit) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('carry the token in a header, never in the address, and no cookie', async () => {
    const fetch = answers(200, view)
    await loadGuest('secret')
    const [path, init] = fetch.mock.calls[0]
    expect(path).toBe('/api/guest')
    expect(init).toMatchObject({ headers: { 'propario-guest': 'secret' }, credentials: 'omit', cache: 'no-store' })
  })

  it("count only this server's own answer as saved", async () => {
    answers(200, '<html>Sign in to the network</html>')
    await expect(saveGuest('t', { product: a, vote: 'like' })).rejects.toMatchObject({ code: 'no-answer' })
    await expect(loadGuest('t')).rejects.toBeInstanceOf(ApiError)
    answers(409, { error: 'changed' })
    await expect(saveGuest('t', { product: a, vote: 'like' })).rejects.toMatchObject({ status: 409, code: 'changed' })
  })
})
