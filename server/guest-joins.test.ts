// @vitest-environment node
/**
 * A guest gets an account, and what they said comes along: all of it or nothing. The registration is the
 * real one; only the passkey's answer is taken as given (e2e/journey.spec.ts has real ones).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hashToken, useKey } from './crypto.ts'
import { openDatabase, type DB } from './db.ts'
import { createGuest, guestOf, listGuests, readGuest, removeGuest, renewGuest, requireGuest, saveGuest } from './guests.ts'
import { applyChanges, listMembers, setMember, sync } from './store.ts'
import { countUsers, createInvite, createUser, inviteValid, listInvites, revokeInvite, type InviteRole } from './users.ts'
import { beginRegistration, finishRegistration, relyingParty } from './webauthn.ts'
import { makeProduct, makeProject } from '../src/db/factories.ts'
import type { Product, Project } from '../src/db/types.ts'
import { everyone, lineUp } from '../src/domain/duel.ts'
import { isGuestId, newId } from '../src/shared/ids.ts'

const answer = vi.hoisted(() => ({ verified: true, credential: '' }))
vi.mock('@simplewebauthn/server', async (original) => ({
  ...(await original<object>()),
  verifyRegistrationResponse: async () => ({
    verified: answer.verified,
    registrationInfo: { credential: { id: answer.credential, publicKey: new Uint8Array([1]), counter: 0 } },
  }),
}))

const rp = relyingParty('http://localhost')
let db: DB
let ada: string
let grace: string
let project: Project
let alba: Product
let brisa: Product
let cosy: Product
let guest: { id: string; token: string }

beforeEach(() => {
  useKey(Buffer.alloc(32, 7).toString('base64'))
  db = openDatabase(':memory:')
  ;[ada, grace] = [newId(), newId()]
  createUser(db, { id: ada, name: 'Ada', isAdmin: true })
  createUser(db, { id: grace, name: 'Grace', isAdmin: false })
  Object.assign(answer, { verified: true, credential: newId() })
  project = makeProject({ name: 'Sideboard', notes: 'our notes' })
  ;[alba, brisa, cosy] = ['Alba', 'Brisa', 'Cosy'].map((model, order) => makeProduct(project.id, { model, order, votes: { [ada]: 'like' } }))
  applyChanges(db, ada, [
    { op: 'create', kind: 'projects', record: project },
    ...[alba, brisa, cosy].map((record) => ({ op: 'create', kind: 'products', record })),
  ])
  guest = createGuest(db, ada, project.id, 'Hedy')
  saveGuest(db, guest.token, { product: alba.id, vote: 'like' })
  saveGuest(db, guest.token, { product: brisa.id, vote: 'dislike' })
  saveGuest(db, guest.token, { duel: { seeds: [alba.id, brisa.id, cosy.id], results: [[alba.id, brisa.id]] } })
})

const invite = (role: InviteRole = 'viewer', guestId = guest.id) => createInvite(db, ada, '', Date.now(), { projectId: project.id, role, guestId }).token
const begin = async (token: string) => (await beginRegistration(db, rp, null, { name: 'Hedy L.', grant: { invite: token } }))?.challengeId
const finish = (challengeId: unknown) => finishRegistration(db, rp, null, challengeId, {} as never)
const join = async (token: string) => finish(await begin(token))

const state = () => {
  const { records } = sync(db, ada, 0)
  const products = records.filter((r) => r.kind === 'products').map((r) => r.data as Product)
  const votes = (p: Product) => products.find((x) => x.id === p.id)!.votes
  return { products, votes, rankings: (records.find((r) => r.kind === 'projects')!.data as Project).rankings }
}
/** Nobody joined: the guest is there with link, verdicts and duel. */
const untouched = () => {
  expect(countUsers(db)).toBe(2)
  expect(listMembers(db, ada, project.id)).toHaveLength(1)
  const { votes, duel } = readGuest(db, guestOf(db, guest.token)!)
  expect(votes).toEqual({ [alba.id]: 'like', [brisa.id]: 'dislike' })
  expect(duel?.results).toEqual([[alba.id, brisa.id]])
}

describe('a guest who joins', () => {
  it('has their verdicts and duel under the new account, once, and the guest is gone', async () => {
    const other = createGuest(db, ada, project.id, 'Joan')
    saveGuest(db, other.token, { product: alba.id, vote: 'neutral' })
    const seen = sync(db, ada, 0).seq
    const token = invite('editor')
    const done = (await join(token))!
    const hedy = done.userId
    expect(done.joined).toMatchObject({ projectId: project.id, guestId: guest.id })
    expect(isGuestId(hedy)).toBe(false)

    const { votes, rankings, products } = state()
    expect(votes(alba)).toEqual({ [ada]: 'like', [hedy]: 'like', [other.id]: 'neutral' })
    expect(votes(brisa)).toEqual({ [ada]: 'like', [hedy]: 'dislike' })
    expect(rankings).toEqual({ [hedy]: { seeds: [alba.id, brisa.id, cosy.id], results: [[alba.id, brisa.id]] } })
    expect(everyone(rankings, products).map(([id]) => id)).toEqual([hedy])
    expect(listMembers(db, ada, project.id)).toContainEqual({ userId: hedy, name: 'Hedy L.', role: 'editor' })
    expect(JSON.stringify(sync(db, ada, 0))).not.toContain(guest.id)
    expect(sync(db, ada, 0).guests).toEqual([{ id: other.id, name: 'Joan' }])

    // The link is refused, also for a save on its way, and the invitation is used up.
    expect(guestOf(db, guest.token)).toBeNull()
    expect(() => saveGuest(db, guest.token, { product: cosy.id, vote: 'like' })).toThrow('not found')
    expect(await begin(token)).toBeUndefined()
    // Pages open elsewhere learn it with their next sync, and the new account sees all of it.
    expect(
      sync(db, ada, seen)
        .records.map((r) => r.data.id)
        .sort(),
    ).toEqual([project.id, alba.id, brisa.id, cosy.id].sort())
    expect(sync(db, hedy, 0).records).toEqual(sync(db, ada, 0).records)
  })

  it('counts for the line-up from then on: what they did not like or judge drops out', async () => {
    const models = () => lineUp(state().products).map((p) => p.model)
    expect(models().sort()).toEqual(['Alba', 'Brisa', 'Cosy'])
    await join(invite())
    expect(models()).toEqual(['Alba'])
  })

  it('changes nothing in the line-up while they have judged nothing', async () => {
    removeGuest(db, ada, project.id, guest.id)
    const ids = () =>
      lineUp(state().products)
        .map((p) => p.id)
        .sort()
    const before = ids()
    await join(invite('viewer', createGuest(db, ada, project.id, 'Joan').id))
    expect(ids()).toEqual(before)
    expect(before).toHaveLength(3)
  })

  it('goes on judging and duelling as themselves', async () => {
    const hedy = (await join(invite()))!.userId
    applyChanges(db, hedy, [{ op: 'patch', kind: 'products', id: brisa.id, projectId: project.id, patch: { votes: { [hedy]: null } } }])
    expect(state().votes(brisa)).toEqual({ [ada]: 'like' })
  })

  it('brings only what they said in this comparison', async () => {
    const second = makeProject({ name: 'Lamp' })
    const lamp = makeProduct(second.id, { model: 'Lumen' })
    applyChanges(db, ada, [
      { op: 'create', kind: 'projects', record: second },
      { op: 'create', kind: 'products', record: lamp },
    ])
    const there = createGuest(db, ada, second.id, 'Hedy')
    saveGuest(db, there.token, { product: lamp.id, vote: 'like' })
    const hedy = (await join(invite()))!.userId
    expect(sync(db, hedy, 0).projects).toEqual([{ id: project.id, role: 'viewer' }])
    expect(readGuest(db, guestOf(db, there.token)!).votes).toEqual({ [lamp.id]: 'like' })
  })

  it('can also join when the guest link has ended, or brings nothing', async () => {
    db.prepare('UPDATE guests SET hash = NULL, expires_at = 1').run()
    const hedy = (await join(invite()))!.userId
    expect(state().votes(alba)).toHaveProperty(hedy)
    const silent = createGuest(db, ada, project.id, 'Joan')
    answer.credential = newId()
    expect((await join(invite('viewer', silent.id)))!.joined?.projectId).toBe(project.id)
    expect(listGuests(db, ada, project.id)).toEqual([])
  })
})

describe('it moves completely or not at all', () => {
  it('a passkey that is not confirmed, or is somebody else’s, changes nothing, and the invitation still works', async () => {
    const token = invite()
    answer.verified = false
    expect(await join(token)).toBeNull()
    untouched()
    answer.verified = true
    db.prepare("INSERT INTO passkeys (id, user_id, public_key, counter, created_at) VALUES (?, ?, 'x', 0, 1)").run(answer.credential, grace)
    expect(await join(token)).toBeNull()
    untouched()
    expect(inviteValid(db, token)).toBe(true)
    answer.credential = newId()
    expect(await join(token)).not.toBeNull()
  })

  it('a failure in the middle takes everything back', async () => {
    const token = invite()
    const id = await begin(token)
    // The last product cannot be read: the account is made and the first verdicts are moved by then.
    const row = db.prepare("SELECT data FROM records WHERE kind = 'products' AND id = ?").get(cosy.id) as { data: string }
    const set = (data: string) => db.prepare("UPDATE records SET data = ? WHERE kind = 'products' AND id = ?").run(data, cosy.id)
    set('v1.broken')
    await expect(finish(id)).rejects.toThrow()
    set(row.data)
    untouched()
    expect(inviteValid(db, token)).toBe(true)
  })

  it('what the guest saves while the passkey is being made comes along', async () => {
    const id = await begin(invite())
    saveGuest(db, guest.token, { product: cosy.id, vote: 'neutral' })
    const hedy = (await finish(id))!.userId
    expect(state().votes(cosy)).toEqual({ [ada]: 'like', [hedy]: 'neutral' })
  })

  it.each([
    ['the guest was removed', () => removeGuest(db, ada, project.id, guest.id)],
    ['the comparison was deleted', () => applyChanges(db, ada, [{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }])],
    ['the invitation was revoked', () => revokeInvite(db, listInvites(db, ada)[0].id)],
  ])('no account when, meanwhile, %s', async (_what, happens) => {
    const token = invite()
    const id = await begin(token)
    happens()
    expect(await finish(id)).toBeNull()
    expect(countUsers(db)).toBe(2)
    expect(inviteValid(db, token)).toBe(false)
  })

  it('works once: two at the same time, a second try, and a second invitation for the same guest', async () => {
    const [token, second] = [invite(), invite('editor')]
    const [a, b, c] = [await begin(token), await begin(token), await begin(second)]
    const hedy = (await finish(a))!.userId
    answer.credential = newId()
    for (const id of [b, c]) expect(await finish(id)).toBeNull()
    for (const t of [token, second]) expect(await begin(t)).toBeUndefined()
    expect(countUsers(db)).toBe(3)
    expect(Object.keys(state().votes(alba))).toEqual([ada, hedy])
  })
})

describe('who may invite a guest to join', () => {
  it('only the owner, and only a guest of that comparison', () => {
    const own = makeProject({ name: 'Own' })
    applyChanges(db, grace, [{ op: 'create', kind: 'projects', record: own }])
    expect(() => requireGuest(db, ada, project.id, guest.id)).not.toThrow()
    expect(() => requireGuest(db, grace, project.id, guest.id)).toThrow('not found')
    expect(() => requireGuest(db, grace, own.id, guest.id)).toThrow('not found')
    expect(() => requireGuest(db, ada, project.id, newId())).toThrow('not found')
    setMember(db, ada, project.id, grace, 'editor')
    expect(() => requireGuest(db, grace, project.id, guest.id)).toThrow('only the owner')
  })

  it('a guest link alone, also a new one, never leads to an account', async () => {
    invite()
    for (const token of [guest.token, renewGuest(db, ada, project.id, guest.id).token]) expect(await begin(token)).toBeUndefined()
    // Nor does the invitation open the guest's page.
    expect(guestOf(db, invite())).toBeNull()
  })

  it('another administrator sees the invitation, but not which guest it is for', () => {
    invite()
    expect(listInvites(db, ada)).toMatchObject([{ projectId: project.id, guestId: guest.id }])
    expect(listInvites(db, grace)).toMatchObject([{ projectId: project.id, guestId: null }])
  })

  it('nothing in the invitation names the guest or keeps the token', () => {
    const token = invite()
    const row = JSON.stringify(db.prepare('SELECT * FROM invites').all())
    expect(row).toContain(hashToken(token))
    expect(row).not.toContain(token)
    expect(row).not.toContain('Hedy')
  })
})
