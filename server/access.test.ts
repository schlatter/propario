// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DB } from './db.ts'
import { sealBytes, useKey } from './crypto.ts'
import { MAX_IMAGE_SIDE } from './image-size.ts'
import { accessibleProjects, applyChanges, collectGarbage, listMembers, projectRole, readImage, requireOwner, saveImage, setMember, sync } from './store.ts'
import { createGuest, guestOf, GUEST_MS, listGuests, readGuest, readGuestImage, removeGuest, renewGuest, saveGuest } from './guests.ts'
import { createInvite, createUser, deleteUser, insertPasskey, inviteValid, listPasskeys, purgeExpired, removePasskey } from './users.ts'
import { joinShared } from './webauthn.ts'
import { hashToken } from './crypto.ts'
import { makeProduct, makeProject, makeProperty } from '../src/db/factories.ts'
import { newId } from '../src/shared/ids.ts'
import { sharedPart, type Change } from '../src/shared/records.ts'
import type { Product, Project } from '../src/db/types.ts'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

let db: DB
let ada: string
let grace: string
let mallory: string

function seedProject(owner: string, name = 'Küchenschrank') {
  const project = makeProject({ name })
  const product = makeProduct(project.id, { brand: 'Hemnes', model: 'Vitrine', notes: 'secret note' })
  applyChanges(db, owner, [
    { op: 'create', kind: 'projects', record: project },
    { op: 'create', kind: 'products', record: product },
  ])
  return { project, product }
}

beforeEach(() => {
  useKey(Buffer.alloc(32, 7).toString('base64'))
  db = openDatabase(':memory:')
  ada = newId()
  grace = newId()
  mallory = newId()
  createUser(db, { id: ada, name: 'Ada', isAdmin: true })
  createUser(db, { id: grace, name: 'Grace', isAdmin: false })
  createUser(db, { id: mallory, name: 'Mallory', isAdmin: false })
})

describe('an invitation that takes a comparison along', () => {
  const redeem = (token: string) => {
    const id = newId()
    createUser(db, { id, name: 'Hedy', isAdmin: false })
    return { id, projectId: joinShared(db, hashToken(token), id)?.projectId ?? null }
  }

  it('gives the new account that comparison with its role, and nothing else', () => {
    const { project } = seedProject(ada)
    seedProject(ada, 'Other')
    const { token } = createInvite(db, ada, 'Hedy', Date.now(), { projectId: project.id, role: 'viewer' })
    const hedy = redeem(token)
    expect(hedy.projectId).toBe(project.id)
    expect(accessibleProjects(db, hedy.id)).toEqual([{ id: project.id, role: 'viewer' }])
    expect(sync(db, hedy.id, 0).records).toHaveLength(2)
  })

  it('gives nothing when the inviter does not own the comparison', () => {
    const { project } = seedProject(grace)
    const { token } = createInvite(db, ada, 'Hedy', Date.now(), { projectId: project.id, role: 'editor' })
    const hedy = redeem(token)
    expect(hedy.projectId).toBeNull()
    expect(accessibleProjects(db, hedy.id)).toEqual([])
  })

  it('only the owner may create one ("not found" for strangers)', () => {
    const { project } = seedProject(ada)
    expect(() => requireOwner(db, project.id, mallory)).toThrow('not found')
    setMember(db, ada, project.id, grace, 'editor')
    expect(() => requireOwner(db, project.id, grace)).toThrow('only the owner')
  })

  it('goes with the comparison when that is deleted', () => {
    const { project } = seedProject(ada)
    const { token } = createInvite(db, ada, 'Hedy', Date.now(), { projectId: project.id, role: 'viewer' })
    applyChanges(db, ada, [{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }])
    expect(inviteValid(db, token)).toBe(false)
  })
})

describe('private by default', () => {
  it('a new comparison belongs to its creator and nobody else sees it', () => {
    const { project } = seedProject(ada)
    expect(projectRole(db, project.id, ada)).toBe('owner')
    expect(projectRole(db, project.id, grace)).toBeNull()
    expect(sync(db, grace, 0).records).toEqual([])
    expect(sync(db, grace, 0).projects).toEqual([])
    expect(
      sync(db, ada, 0)
        .records.map((r) => r.kind)
        .sort(),
    ).toEqual(['products', 'projects'])
  })

  it('strangers can neither read, patch, add to, delete nor list members of it ("not found")', () => {
    const { project, product } = seedProject(ada)
    const attempts: Change[][] = [
      [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 1 } }],
      [{ op: 'create', kind: 'products', record: makeProduct(project.id) }],
      [{ op: 'delete', kind: 'products', id: product.id, projectId: project.id }],
      [{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }],
      [{ op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: { name: 'mine' } }],
    ]
    for (const changes of attempts) expect(() => applyChanges(db, mallory, changes)).toThrow('not found')
    expect(() => listMembers(db, mallory, project.id)).toThrow('not found')
    expect(() => setMember(db, mallory, project.id, mallory, 'editor')).toThrow('not found')
  })

  it('a record cannot be moved into a foreign project by naming another projectId', () => {
    const { product } = seedProject(ada)
    const own = seedProject(mallory, 'Mine')
    expect(() => applyChanges(db, mallory, [{ op: 'patch', kind: 'products', id: product.id, projectId: own.project.id, patch: { price: 1 } }])).toThrow(
      'not found',
    )
    expect(() => applyChanges(db, mallory, [{ op: 'create', kind: 'products', record: { ...product, projectId: own.project.id } }])).toThrow('record exists')
  })

  it('an existing project id cannot be claimed by creating it again', () => {
    const { project } = seedProject(ada)
    expect(() => applyChanges(db, mallory, [{ op: 'create', kind: 'projects', record: project }])).toThrow('project exists')
    expect(projectRole(db, project.id, mallory)).toBeNull()
  })
})

describe('shared on purpose', () => {
  it('a viewer reads but cannot change the contents', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'viewer')
    expect(projectRole(db, project.id, grace)).toBe('viewer')
    expect(sync(db, grace, 0).records.find((r) => r.kind === 'products')?.data).toMatchObject({ notes: 'secret note' })
    expect(() => applyChanges(db, grace, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 1 } }])).toThrow('read only')
    expect(() => saveImage(db, grace, project.id, PNG)).toThrow('read only')
  })

  it('a viewer judges for themselves: own verdict, star and ranking, nothing else', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'viewer')
    const change = (kind: 'products' | 'projects', id: string, patch: Record<string, unknown>) =>
      applyChanges(db, grace, [{ op: 'patch', kind, id, projectId: project.id, patch }])
    const at = '2001-01-01T00:00:00.000Z'
    change('products', product.id, { votes: { [grace]: 'like' }, updatedAt: at })
    change('products', product.id, { favorites: { [grace]: true }, updatedAt: at })
    change('projects', project.id, { rankings: { [grace]: { order: [product.id], settled: 1, next: 1 } }, updatedAt: at })
    const data = (kind: string) => sync(db, ada, 0).records.find((r) => r.kind === kind)!.data as unknown as Record<string, unknown>
    expect(data('products')).toMatchObject({ votes: { [grace]: 'like' }, favorites: { [grace]: true }, notes: 'secret note' })
    expect(data('projects')).toMatchObject({ rankings: { [grace]: { order: [product.id], settled: 1, next: 1 } } })
    // The time of the change is the server's, not one the viewer names.
    expect(data('products').updatedAt).not.toBe(at)
    // Only their own entry, and never together with anything shared.
    expect(() => change('products', product.id, { votes: { [ada]: 'dislike' } })).toThrow('own vote only')
    expect(() => change('products', product.id, { votes: { [grace]: 'like' }, candidate: 'checked' })).toThrow('read only')
    expect(() => change('projects', project.id, { rankings: { [grace]: { order: [], settled: 0, next: 0 } }, name: 'Mine now' })).toThrow('read only')
    expect(() => applyChanges(db, grace, [{ op: 'delete', kind: 'products', id: product.id, projectId: project.id }])).toThrow('read only')
    // Nothing that would wipe everyone's entries, and no patch that judges nothing.
    for (const [kind, id, patch] of [
      ['products', product.id, { votes: null }],
      ['products', product.id, { votes: [] }],
      ['products', product.id, { favorites: false }],
      ['products', product.id, { favorites: 0 }],
      ['projects', project.id, { rankings: null }],
      ['projects', project.id, { rankings: '' }],
    ] as const)
      expect(() => change(kind, id, patch)).toThrow(/must be an object/)
    expect(() => change('products', product.id, {})).toThrow('read only')
    expect(() => change('products', product.id, { updatedAt: at })).toThrow('read only')
    expect(data('products')).toMatchObject({ votes: { [grace]: 'like' }, favorites: { [grace]: true } })
    expect(data('projects')).toMatchObject({ rankings: { [grace]: { order: [product.id] } } })
    // A stranger still gets nothing, not even a verdict.
    expect(() =>
      applyChanges(db, mallory, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { votes: { [mallory]: 'like' } } }]),
    ).toThrow('not found')
  })

  it('a new record in a shared comparison brings no votes, stars or rankings in the name of others', () => {
    const { project, product } = seedProject(ada)
    const judged = () => ({
      ...makeProduct(project.id, { model: 'Copy' }),
      votes: { [ada]: 'dislike' as const, [grace]: 'like' as const },
      favorites: { [ada]: true, [grace]: true },
    })
    const add = (who: string) => {
      const record = judged()
      applyChanges(db, who, [{ op: 'create', kind: 'products', record }])
      return sync(db, ada, 0).records.find((r) => r.data.id === record.id)!.data
    }
    // Restored or duplicated: nobody else is in it yet, so everything is kept.
    expect(add(ada)).toMatchObject({ votes: { [ada]: 'dislike', [grace]: 'like' }, favorites: { [ada]: true, [grace]: true } })
    setMember(db, ada, project.id, grace, 'editor')
    const { votes, favorites } = add(grace) as Product
    expect({ votes, favorites }).toEqual({ votes: { [grace]: 'like' }, favorites: { [grace]: true } })
    const own = add(ada) as Product
    expect({ votes: own.votes, favorites: own.favorites }).toEqual({ votes: { [ada]: 'dislike' }, favorites: { [ada]: true } })
    // Nor by deleting a product and adding it again under the same id.
    applyChanges(db, grace, [
      { op: 'delete', kind: 'products', id: product.id, projectId: project.id },
      { op: 'create', kind: 'products', record: { ...judged(), id: product.id } },
    ])
    expect((sync(db, ada, 0).records.find((r) => r.data.id === product.id)!.data as { votes: object }).votes).toEqual({ [grace]: 'like' })
  })

  it('a star from before stars were personal, set in a shared comparison, is only that of who set it', () => {
    const { project, product } = seedProject(ada)
    const stored = (id: string) => sync(db, ada, 0).records.find((r) => r.data.id === id)!.data as Product
    const patch = (who: string, id: string, fields: Record<string, unknown>) =>
      applyChanges(db, who, [{ op: 'patch', kind: 'products', id, projectId: project.id, patch: fields }])
    const old = makeProduct(project.id, { model: 'Starred before sharing', candidate: 'favorite' })
    applyChanges(db, ada, [{ op: 'create', kind: 'products', record: old }])
    setMember(db, ada, project.id, grace, 'editor')
    for (const claim of [{ favorite: true }, { candidate: 'favorite' as const }]) {
      const record = makeProduct(project.id, { ...claim, favorites: { [ada]: true } })
      applyChanges(db, grace, [{ op: 'create', kind: 'products', record }])
      expect(stored(record.id)).toMatchObject({ favorite: false, favorites: { [grace]: true } })
      expect(stored(record.id).favorites).not.toHaveProperty(ada)
      expect(stored(record.id).candidate).not.toBe('favorite')
      patch(grace, product.id, claim)
      expect(stored(product.id)).toMatchObject({ favorite: false, favorites: { [grace]: true } })
      expect(stored(product.id).candidate).not.toBe('favorite')
    }
    // One that was there before stays everyone's when the status changes (statusPatch).
    patch(grace, old.id, { candidate: 'checked', favorite: true })
    expect(stored(old.id)).toMatchObject({ candidate: 'checked', favorite: true, favorites: {} })
  })

  it("a viewer's own ranking, however long, never blocks what the others change", () => {
    const { project } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'viewer')
    const ids = Array.from({ length: 1000 }, newId)
    const duels = ids.map((id, i) => [id, ids[(i + 1) % ids.length]])
    const patch = (who: string, fields: Record<string, unknown>) =>
      applyChanges(db, who, [{ op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: fields }])
    const past = Array.from({ length: 3 }, () => ({ until: '2026-12-01', seeds: ids, results: duels, out: ids }))
    patch(grace, { rankings: { [grace]: { seeds: ids, results: duels, past: past.slice(0, 2) } } })
    patch(ada, { notes: 'a'.repeat(40_000), description: 'a'.repeat(40_000) })
    patch(ada, { rankings: { [ada]: { seeds: ids, results: duels, past: past.slice(0, 2) } } })
    // Nor the owner's copy or backup of it.
    const record = { ...(sync(db, ada, 0).records.find((r) => r.data.id === project.id)!.data as Project), id: newId() }
    expect(JSON.stringify(record).length).toBeGreaterThan(600_000)
    applyChanges(db, ada, [{ op: 'create', kind: 'projects', record }])
  })

  it('completes a new record that lacks fields, so no page meets a gap', () => {
    const { project } = seedProject(ada)
    const { id, createdAt, updatedAt } = makeProduct(project.id)
    applyChanges(db, ada, [{ op: 'create', kind: 'products', record: { id, projectId: project.id, createdAt, updatedAt } as Product }])
    expect(sync(db, ada, 0).records.find((r) => r.data.id === id)!.data).toMatchObject({ brand: '', purchase: { status: 'none', note: '' }, ratings: [] })
  })

  it('refuses what would break the pages of the others, in new records and in changes', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    const field = newId()
    const patch = (kind: 'projects' | 'products', fields: Record<string, unknown>) =>
      applyChanges(db, grace, [{ op: 'patch', kind, id: kind === 'projects' ? project.id : product.id, projectId: project.id, patch: fields }])
    for (const [kind, fields] of [
      ['projects', { updatedAt: 'x' }],
      ['projects', { createdAt: '' }],
      ['products', { updatedAt: 'yesterday' }],
      ['products', { values: { [field]: { toString: 1 } } }],
      ['products', { values: { [field]: ['a'] } }],
      ['products', { extra: { Colour: { a: 1 } } }],
      ['products', { checks: { [field]: 'maybe' } }],
      ['products', { ratings: [null] }],
      ['products', { ratings: [{ person: { a: 1 }, stars: 3, note: '' }] }],
      ['products', { ratings: [{ person: 'Ada', stars: -1, note: 'x' }] }],
      ['products', { purchase: { status: 'purchased', date: 5 } }],
      ['products', { purchase: { status: 'purchased', retailer: { a: 1 } } }],
      ['products', { purchase: { status: '__proto__' } }],
      ['projects', { status: '__proto__' }],
      ['projects', { tableView: {} }],
      ['projects', { tableView: { hiddenColumns: [], columnWidths: {}, columnOrder: 'a' } }],
    ] as const) {
      expect(() => patch(kind, fields), JSON.stringify(fields)).toThrow(/must be/)
      if (kind === 'products')
        expect(() => applyChanges(db, grace, [{ op: 'create', kind, record: { ...makeProduct(project.id), ...fields } as never }])).toThrow(/must be/)
    }
    // What the app itself sends stays welcome: every kind of value, and null to remove one.
    for (const value of ['text', '', 0, -1.5, true, false, null]) patch('products', { values: { [field]: value } })
    patch('products', {
      ratings: [
        { person: 'Ada', stars: null, note: 'note only' },
        { person: 'Grace', stars: 4 },
      ],
      updatedAt: new Date().toISOString(),
    })
  })

  it('a record cannot grow past its limit change by change, and one that is too large may shrink', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    const patch = (who: string, values: Record<string, unknown>) =>
      applyChanges(db, who, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { values } }])
    const block = () => Object.fromEntries(Array.from({ length: 8 }, () => [newId(), 'a'.repeat(49_000)]))
    const first = block()
    patch(grace, first)
    expect(() => patch(grace, block())).toThrow('record too large')
    // The owner has more room, but a limit as well.
    patch(ada, block())
    expect(() => patch(ada, block())).toThrow('record too large')
    // Too large for Grace now: still editable as long as it gets smaller.
    expect(() => patch(grace, { [newId()]: 'one more' })).toThrow('record too large')
    patch(grace, { [Object.keys(first)[0]]: null })
    // Nor all at once in a new record.
    const large = makeProduct(project.id, { values: { ...block(), ...block() } })
    expect(() => applyChanges(db, grace, [{ op: 'create', kind: 'products', record: large }])).toThrow('record too large')
    applyChanges(db, ada, [{ op: 'create', kind: 'products', record: large }])
  })

  it('an editor who fills a record to the limit locks nobody out', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    setMember(db, ada, project.id, mallory, 'viewer')
    const patch = (who: string, kind: 'projects' | 'products', fields: Record<string, unknown>) =>
      applyChanges(db, who, [{ op: 'patch', kind, id: kind === 'projects' ? project.id : product.id, projectId: project.id, patch: fields }])
    const size = (r: object) => JSON.stringify(sharedPart(r)).length
    for (const [kind, record, key, base] of [
      ['projects', project, 'tableView', project.tableView],
      ['products', product, 'purchase', product.purchase],
    ] as const) {
      const junk = (n: number) => Array.from({ length: Math.ceil(n / 50_000) }, (_, i) => 'a'.repeat(Math.min(50_000, n - i * 50_000)))
      let n = 512 * 1024 - size({ ...record, [key]: { ...base, junk: [] } })
      while (size({ ...record, [key]: { ...base, junk: junk(n) } }) > 512 * 1024) n--
      patch(grace, kind, { [key]: { ...base, junk: junk(n) }, updatedAt: '2026' })
      expect(() => patch(grace, kind, { notes: 'more than before, and too much' })).toThrow('record too large')
    }
    setMember(db, ada, project.id, grace, null)
    patch(ada, 'projects', { decisionProductId: product.id, notes: 'decided' })
    patch(ada, 'products', { price: 1200 })
    patch(mallory, 'products', { votes: { [mallory]: 'like' } })
  })

  it("a deleted account takes its verdicts, stars and rankings out of others' comparisons", () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'viewer')
    const judge = (who: string) =>
      applyChanges(db, who, [
        { op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { votes: { [who]: 'like' }, favorites: { [who]: true } } },
        { op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: { rankings: { [who]: { order: [product.id], settled: 1, next: 1 } } } },
      ])
    judge(ada)
    judge(grace)
    const before = sync(db, ada, 0).seq
    deleteUser(db, grace)
    const after = sync(db, ada, 0)
    const data = (kind: string) => after.records.find((r) => r.kind === kind)!.data as unknown as Record<string, Record<string, unknown>>
    expect(data('products').votes).toEqual({ [ada]: 'like' })
    expect(data('products').favorites).toEqual({ [ada]: true })
    expect(Object.keys(data('projects').rankings)).toEqual([ada])
    // The others' devices learn it with their next sync.
    expect(
      sync(db, ada, before)
        .records.map((r) => r.kind)
        .sort(),
    ).toEqual(['products', 'projects'])
  })

  it('an editor changes contents but cannot delete the comparison or share it on', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    applyChanges(db, grace, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 499 } }])
    expect(() => applyChanges(db, grace, [{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }])).toThrow('only the owner')
    expect(() => setMember(db, grace, project.id, mallory, 'viewer')).toThrow('only the owner')
  })

  it('a newly added member receives the whole comparison even with a recent sync number', () => {
    const { project } = seedProject(ada)
    seedProject(grace, 'Grace own')
    const since = sync(db, grace, 0).seq
    setMember(db, ada, project.id, grace, 'viewer')
    const delta = sync(db, grace, since)
    expect(delta.records.filter((r) => (r.data as { projectId?: string }).projectId === project.id || r.data.id === project.id)).toHaveLength(2)
  })

  it('stopping to share removes access; deleting the owner removes their comparisons', () => {
    const { project } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    setMember(db, ada, project.id, grace, null)
    expect(accessibleProjects(db, grace)).toEqual([])
    setMember(db, ada, project.id, grace, 'viewer')
    deleteUser(db, ada)
    expect(accessibleProjects(db, grace)).toEqual([])
    expect(db.prepare('SELECT count(*) AS n FROM records').get()).toEqual({ n: 0 })
  })
})

it("removes only one's own passkeys, and never the last one", () => {
  const add = (id: string, userId: string) => insertPasskey(db, { id, userId, publicKey: new Uint8Array([1]), counter: 0, transports: [] })
  add('ada-1', ada)
  add('ada-2', ada)
  add('grace-1', grace)
  expect(removePasskey(db, ada, 'grace-1')).toBe(false)
  expect(listPasskeys(db, grace).map((p) => p.id)).toEqual(['grace-1'])
  expect(removePasskey(db, ada, 'ada-1')).toBe(true)
  expect(removePasskey(db, ada, 'ada-2')).toBe(false)
  expect(listPasskeys(db, ada).map((p) => p.id)).toEqual(['ada-2'])
})

describe('images', () => {
  it('are stored only for editors, checked by their bytes and served only to members', () => {
    const { project } = seedProject(ada)
    expect(() => saveImage(db, ada, project.id, Buffer.from('<svg/>'))).toThrow('not a WebP')
    const path = saveImage(db, ada, project.id, PNG)
    const id = path.split('/').pop()!
    expect(readImage(db, ada, id)).toMatchObject({ type: 'image/png' })
    expect(readImage(db, ada, id)!.bytes.equals(PNG)).toBe(true)
    expect(readImage(db, mallory, id)).toBeNull()
    const raw = db.prepare('SELECT data FROM images WHERE id = ?').get(id) as { data: Uint8Array }
    expect(Buffer.from(raw.data).includes(PNG.subarray(8, 24))).toBe(false)
  })

  it('are refused above the limit on a side, and one stored before it is shown to nobody', () => {
    const { project, product } = seedProject(ada)
    const huge = Buffer.from(PNG)
    huge.writeUInt32BE(MAX_IMAGE_SIDE + 1, 16)
    expect(() => saveImage(db, ada, project.id, huge)).toThrow('at most 2048 pixels')
    expect(() => saveImage(db, mallory, project.id, huge)).toThrow('not found')
    expect(db.prepare('SELECT count(*) AS n FROM images').get()).toEqual({ n: 0 })

    const path = saveImage(db, ada, project.id, PNG)
    const id = path.split('/').pop()!
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { image: path } }])
    const pass = guestOf(db, createGuest(db, ada, project.id, 'Hedy').token)!
    expect(readGuestImage(db, pass, id)).not.toBeNull()
    db.prepare('UPDATE images SET data = ? WHERE id = ?').run(sealBytes(`image:${id}`, huge), id)
    expect(readImage(db, ada, id)).toBeNull()
    expect(readGuestImage(db, pass, id)).toBeNull()
  })

  it('unreferenced images are collected after an hour; main and further pictures are kept', () => {
    const { project, product } = seedProject(ada)
    const kept = saveImage(db, ada, project.id, PNG)
    const further = saveImage(db, ada, project.id, PNG)
    saveImage(db, ada, project.id, PNG)
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { image: kept, images: [further] } }])
    expect(collectGarbage(db).images).toBe(0)
    expect(collectGarbage(db, Date.now() + 2 * 3600_000).images).toBe(1)
    expect(readImage(db, ada, kept.split('/').pop()!)).not.toBeNull()
    expect(readImage(db, ada, further.split('/').pop()!)).not.toBeNull()
  })
})

describe('changes and sync', () => {
  it('rejects unknown fields, wrong types, script links and foreign image paths', () => {
    const { project, product } = seedProject(ada)
    const patch = (p: Record<string, unknown>) => () =>
      applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: p }])
    expect(patch({ isAdmin: true })).toThrow('unknown field')
    expect(patch({ price: 'free' })).toThrow('must be')
    expect(patch({ url: 'javascript:alert(1)' })).toThrow('http(s)')
    expect(patch({ image: 'https://evil.example/x.png' })).toThrow('this server')
    expect(patch({ links: ['data:text/html,x'] })).toThrow('http(s)')
  })

  it('is all or nothing', () => {
    const { project, product } = seedProject(ada)
    expect(() =>
      applyChanges(db, ada, [
        { op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 5 } },
        { op: 'patch', kind: 'products', id: newId(), projectId: project.id, patch: { price: 6 } },
      ]),
    ).toThrow()
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'products')?.data).toMatchObject({ price: null })
  })

  it('merges patches per field, and per custom value', () => {
    const { project, product } = seedProject(ada)
    const prop = makeProperty(project.id, { name: 'Tiefe' })
    const other = makeProperty(project.id, { name: 'Breite' })
    setMember(db, ada, project.id, grace, 'editor')
    applyChanges(db, ada, [
      { op: 'create', kind: 'properties', record: prop },
      { op: 'create', kind: 'properties', record: other },
    ])
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { price: 400, values: { [prop.id]: 40 } } }])
    applyChanges(db, grace, [
      { op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { model: 'Vitrine 2', values: { [other.id]: 90 } } },
    ])
    const p = sync(db, ada, 0).records.find((r) => r.kind === 'products')!.data
    expect(p).toMatchObject({ price: 400, model: 'Vitrine 2', values: { [prop.id]: 40, [other.id]: 90 } })
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { values: { [prop.id]: null } } }])
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'products')!.data).toMatchObject({ values: { [other.id]: 90 } })
  })

  it('sends only what changed since a number, deletions included, and touches the comparison', () => {
    const { project, product } = seedProject(ada)
    const since = sync(db, ada, 0).seq
    applyChanges(db, ada, [{ op: 'delete', kind: 'products', id: product.id, projectId: project.id }])
    const delta = sync(db, ada, since)
    expect(delta.full).toBe(false)
    expect(delta.deleted).toEqual([{ kind: 'products', id: product.id, projectId: project.id }])
    expect(delta.records.map((r) => r.kind)).toEqual(['projects'])
  })

  it('sends everything to a browser away for longer than deletions are kept', () => {
    const { project, product } = seedProject(ada)
    const since = sync(db, ada, 0).seq
    applyChanges(db, ada, [{ op: 'delete', kind: 'products', id: product.id, projectId: project.id }])
    expect(collectGarbage(db, Date.now() + 91 * 24 * 3600_000).tombstones).toBe(1)
    expect(sync(db, ada, since).full).toBe(true)
  })

  it('sends everything to a browser ahead of the server, as after restoring its database', () => {
    seedProject(ada)
    const answer = sync(db, ada, sync(db, ada, 0).seq + 1)
    expect(answer.full).toBe(true)
    expect(answer.records).toHaveLength(2)
  })

  it('votes: everyone casts only their own, and votes of two people merge', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    const vote = (who: string, votes: Record<string, string | null>) =>
      applyChanges(db, who, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { votes } }])
    vote(ada, { [ada]: 'like' })
    vote(grace, { [grace]: 'dislike' })
    expect(() => vote(grace, { [ada]: 'dislike' })).toThrow('own vote only')
    // Not even an editor wipes everyone's votes by sending no map at all.
    expect(() => applyChanges(db, grace, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { votes: null } }])).toThrow(
      'votes must be an object',
    )
    expect(() => vote(ada, { [ada]: 'maybe' })).toThrow('like, neutral or dislike')
    vote(ada, { [ada]: 'neutral' })
    vote(ada, { [ada]: 'like' })
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'products')!.data).toMatchObject({ votes: { [ada]: 'like', [grace]: 'dislike' } })
    vote(ada, { [ada]: null })
    expect((sync(db, ada, 0).records.find((r) => r.kind === 'products')!.data as { votes: object }).votes).toEqual({ [grace]: 'dislike' })
  })

  it('stars and rankings: everyone sets only their own, and those of two people merge', () => {
    const { project, product } = seedProject(ada)
    setMember(db, ada, project.id, grace, 'editor')
    const star = (who: string, favorites: Record<string, unknown>) =>
      applyChanges(db, who, [{ op: 'patch', kind: 'products', id: product.id, projectId: project.id, patch: { favorites } }])
    const rank = (who: string, rankings: Record<string, unknown>) =>
      applyChanges(db, who, [{ op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: { rankings } }])
    star(ada, { [ada]: true })
    star(grace, { [grace]: false })
    expect(() => star(grace, { [ada]: false })).toThrow('own favorites only')
    expect(() => star(ada, { [ada]: 'yes' })).toThrow('true or false')
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'products')!.data).toMatchObject({ favorites: { [ada]: true, [grace]: false } })

    const order = { order: [product.id], settled: 0, next: 1 }
    rank(ada, { [ada]: order })
    rank(grace, { [grace]: order })
    expect(() => rank(grace, { [ada]: order })).toThrow('own rankings only')
    expect(() => rank(ada, { [ada]: { order: ['not-an-id'], settled: 0, next: 1 } })).toThrow('duel tournament')
    expect(() => rank(ada, { [ada]: { order: [], settled: -1, next: 0 } })).toThrow('duel tournament')
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'projects')!.data).toMatchObject({ rankings: { [ada]: order, [grace]: order } })

    // A tournament: the draw and the duels as [winner, loser], nothing else.
    const other = crypto.randomUUID()
    const cup = { seeds: [product.id, other], results: [[other, product.id]] }
    rank(ada, { [ada]: cup })
    for (const bad of [
      { seeds: ['x'], results: [] },
      { ...cup, results: [[product.id]] },
      { ...cup, results: [[other, other]] },
      { ...cup, note: 'x' },
    ])
      expect(() => rank(ada, { [ada]: bad })).toThrow('duel tournament')
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'projects')!.data).toMatchObject({ rankings: { [ada]: cup, [grace]: order } })

    // Earlier tournaments stay with their owner's entry: a few, each with its day and nothing else.
    const earlier = { until: '2026-12-05', ...cup, out: [other] }
    const kept = { ...cup, past: [earlier] }
    rank(ada, { [ada]: kept })
    for (const past of [
      [{ ...earlier, until: 'yesterday' }],
      [{ ...earlier, note: 'x' }],
      [{ ...earlier, out: ['x'] }],
      Array.from({ length: 6 }, () => earlier),
      'x',
    ])
      expect(() => rank(ada, { [ada]: { ...cup, past } })).toThrow('duel tournament')
    expect(sync(db, ada, 0).records.find((r) => r.kind === 'projects')!.data).toMatchObject({ rankings: { [ada]: kept } })
  })

  it('keeps record contents encrypted at rest', () => {
    seedProject(ada)
    const rows = db.prepare('SELECT data FROM records').all() as { data: string }[]
    for (const r of rows) {
      expect(r.data.startsWith('v1.')).toBe(true)
      expect(r.data).not.toContain('secret note')
      expect(r.data).not.toContain('Küchenschrank')
    }
  })
})

describe('a guest, asked about one comparison without an account', () => {
  /** Ada's comparison with four products: two liked by her, one she has not judged, one excluded. */
  function asked() {
    const project = makeProject({ name: 'Sideboard', description: 'the goal', notes: 'our notes', budget: 900 })
    const field = makeProperty(project.id, { name: 'Width', type: 'number', unit: 'cm', better: 'lower' })
    const picture = `/api/images/${newId()}`
    const make = (model: string, order: number, extra: Partial<Product> = {}) =>
      makeProduct(project.id, { brand: 'Nordlund', model, price: 500 + order, order, values: { [field.id]: 100 + order }, ...extra })
    const products = [
      make('Liked', 0, {
        votes: { [ada]: 'like' },
        url: 'https://shop.example/liked',
        retailer: 'Shop',
        comments: 'said Ada',
        imageUrl: 'https://shop.example/a.png',
      }),
      make('Starred', 1, { favorites: { [ada]: true }, votes: { [ada]: 'neutral' }, image: picture }),
      make('Open', 2, { values: { [field.id]: 102, [newId()]: 'left over' } }),
      make('Excluded', 3, { candidate: 'excluded', exclusionReason: 'too dark', votes: { [ada]: 'dislike' } }),
    ]
    applyChanges(db, ada, [
      { op: 'create', kind: 'projects', record: project },
      { op: 'create', kind: 'properties', record: field },
      ...products.map((record): Change => ({ op: 'create', kind: 'products', record })),
    ])
    const { id, token } = createGuest(db, ada, project.id, 'Hedy')
    const [liked, starred, open, excluded] = products
    return { project, field, liked, starred, open, excluded, id, token }
  }
  const view = (token: string) => readGuest(db, guestOf(db, token)!)
  const stored = (kind: 'products' | 'projects', id: string) =>
    sync(db, ada, 0).records.find((r) => r.kind === kind && r.data.id === id)!.data as Product & Project
  const everything = () => JSON.stringify(sync(db, ada, 0))

  it('sees exactly the allowed fields', () => {
    const { project, field, liked, starred, open, id, token } = asked()
    const product = (p: Product, pictures: string[] = []) => ({
      id: p.id,
      brand: p.brand,
      model: p.model,
      price: p.price,
      pictures,
      values: { [field.id]: p.values[field.id] },
    })
    expect(view(token)).toEqual({
      id,
      name: 'Hedy',
      expiresAt: expect.any(Number),
      comparison: project.name,
      fields: [{ id: field.id, name: 'Width', type: 'number', unit: 'cm', formula: null }],
      products: [product(liked), product(starred, [starred.image.slice('/api/images/'.length)]), product(open)],
      lineUp: [liked.id, starred.id],
      votes: {},
      duel: null,
    })
  })

  it('gets the line-up in table order, which does not tell who starred what', () => {
    const { liked, starred, open, project, token } = asked()
    // Everyone with a verdict must like it: Ada's neutral one is in by her star, and the first by her thumb.
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: open.id, projectId: project.id, patch: { favorites: { [ada]: true } } }])
    expect(view(token).lineUp).toEqual([liked.id, starred.id, open.id])
  })

  it('is not shown a field of links: an import keeps further shop links there', () => {
    const { project, field, liked, token } = asked()
    const links = makeProperty(project.id, { name: 'Also at', type: 'url' })
    applyChanges(db, ada, [
      { op: 'create', kind: 'properties', record: links },
      { op: 'patch', kind: 'products', id: liked.id, projectId: project.id, patch: { values: { [links.id]: 'https://shop.example/secret' } } },
    ])
    expect(stored('products', liked.id).values[links.id]).toBe('https://shop.example/secret')
    expect(view(token).fields.map((f) => f.id)).toEqual([field.id])
    expect(JSON.stringify(view(token))).not.toContain('secret')
  })

  it('gets products at the same place in one order, whichever was saved last', () => {
    const { project, liked, starred, token } = asked()
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: starred.id, projectId: project.id, patch: { order: 0 } }])
    const ids = [liked.id, starred.id].sort()
    expect(view(token).lineUp).toEqual(ids)
    for (const id of ids) {
      saveGuest(db, token, { product: id, vote: 'like' })
      expect(view(token).lineUp).toEqual(ids)
    }
  })

  it('goes on with the duels that are there: a second window that is behind overwrites none', () => {
    const { project, liked, starred, open, token } = asked()
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: open.id, projectId: project.id, patch: { favorites: { [ada]: true } } }])
    const seeds = view(token).lineUp
    const [a, b, c] = [liked.id, starred.id, open.id]
    const play = (...results: string[][]) => saveGuest(db, token, { duel: { seeds, results } })
    // Two at once, as after an answer that was lost.
    expect(play([b, c], [a, b])).toBe('saved')
    expect(play([c, b])).toBe('changed')
    expect(play([b, c], [b, a])).toBe('changed')
    expect(view(token).duel!.results).toEqual([
      [b, c],
      [a, b],
    ])
    expect(play([b, c], [a, b])).toBe('saved') // the same again
    expect(play([b, c])).toBe('saved') // the last one taken back
    expect(play([b, c], [b, a])).toBe('saved')
    expect(play()).toBe('saved') // started over
    expect(play([c, b])).toBe('saved')
  })

  it('judges and duels under their own id, and the line-up stays as it is', () => {
    const { project, liked, starred, open, id, token } = asked()
    const before = view(token).lineUp
    expect(before).toEqual([liked.id, starred.id])
    for (const p of [liked, starred]) expect(saveGuest(db, token, { product: p.id, vote: 'dislike' })).toBe('saved')
    expect(saveGuest(db, token, { product: open.id, vote: 'like' })).toBe('saved')
    expect(view(token)).toMatchObject({ lineUp: before, votes: { [liked.id]: 'dislike', [starred.id]: 'dislike', [open.id]: 'like' } })
    expect(stored('products', liked.id)).toMatchObject({ votes: { [ada]: 'like', [id]: 'dislike' }, candidate: 'open' })

    const duel = { seeds: before, results: [[starred.id, liked.id]] }
    expect(saveGuest(db, token, { duel })).toBe('saved')
    expect(stored('projects', project.id).rankings).toEqual({ [id]: duel })
    expect(view(token).duel).toEqual(duel)
    // Everyone in the comparison learns the name; a stranger does not.
    expect(sync(db, ada, 0).guests).toEqual([{ id, name: 'Hedy' }])
    expect(sync(db, mallory, 0).guests).toEqual([])
    // Taken back: gone, not kept as empty.
    saveGuest(db, token, { duel: { seeds: before, results: [] } })
    saveGuest(db, token, { product: open.id, vote: null })
    expect(stored('projects', project.id).rankings).toEqual({})
    expect(stored('products', open.id).votes).toEqual({})
  })

  it('starts a duel only with the line-up of this moment, and keeps the draw', () => {
    const { project, liked, starred, open, token } = asked()
    const seeds = [liked.id, starred.id]
    const start = (s: string[], results: string[][] = [[s[0], s[1]]]) => saveGuest(db, token, { duel: { seeds: s, results } })
    expect(start([starred.id, liked.id])).toBe('changed')
    expect(start([liked.id, starred.id, open.id])).toBe('changed')
    expect(start(seeds)).toBe('saved')
    // A product starred later does not change a draw that was played.
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: open.id, projectId: project.id, patch: { favorites: { [ada]: true } } }])
    expect(start([...seeds, open.id])).toBe('changed')
    expect(start(seeds, [])).toBe('saved')
    expect(start(seeds)).toBe('changed')
    expect(start([...seeds, open.id])).toBe('saved')
    // One excluded meanwhile leaves it too.
    applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: liked.id, projectId: project.id, patch: { candidate: 'excluded' } }])
    expect(view(token).products.map((p) => p.id)).toEqual([starred.id, open.id])
    expect(start([...seeds, open.id])).toBe('saved')
  })

  it('writes nothing else: no star, no text, no excluded or foreign product, no odd duel', () => {
    const { excluded, liked, starred, token } = asked()
    const foreign = seedProject(grace).product
    const before = sync(db, ada, 0).seq
    for (const p of [excluded, foreign]) expect(saveGuest(db, token, { product: p.id, vote: 'like' })).toBe('changed')
    const seeds = [liked.id, starred.id]
    const bad: Record<string, unknown>[] = [
      {},
      { product: liked.id },
      { product: liked.id, vote: 'love' },
      { product: liked.id, vote: { like: true } },
      { product: 7, vote: 'like' },
      { product: liked.id, favorite: true },
      { duel: null },
      { duel: [] },
      { duel: { seeds, results: [], past: [] } },
      { duel: { seeds, results: [[liked.id, excluded.id]] } },
      { duel: { seeds: [liked.id, liked.id], results: [] } },
      { duel: { seeds, results: Array.from({ length: 9 }, () => seeds) } },
      { duel: { seeds: ['a', 'b'], results: [['a', 'b']] } },
      { duel: { order: seeds, settled: 0, next: 0 } },
    ]
    for (const body of bad) expect(() => saveGuest(db, token, body), JSON.stringify(body)).toThrow('a verdict on a product, or a duel')
    expect(sync(db, ada, 0).seq).toBe(before)
  })

  it('sees a picture only while a product in the running uses it', () => {
    const { project, starred, token } = asked()
    const [used, other] = [saveImage(db, ada, project.id, PNG), saveImage(db, ada, project.id, PNG)].map((p) => p.slice('/api/images/'.length))
    const patch = (fields: Record<string, unknown>) =>
      applyChanges(db, ada, [{ op: 'patch', kind: 'products', id: starred.id, projectId: project.id, patch: fields }])
    patch({ images: [`/api/images/${used}`] })
    const read = (id: string) => readGuestImage(db, guestOf(db, token)!, id)
    expect(read(used)).toMatchObject({ type: 'image/png', bytes: PNG })
    expect(read(other)).toBeNull()
    patch({ candidate: 'excluded' })
    expect(read(used)).toBeNull()
    // Another comparison's picture, even when a product names it.
    const foreign = seedProject(grace)
    const theirs = saveImage(db, grace, foreign.project.id, PNG)
    patch({ candidate: 'open', images: [theirs] })
    expect(read(theirs.slice('/api/images/'.length))).toBeNull()
  })

  it('is nobody to everything that needs an account', () => {
    const { project, liked, id } = asked()
    expect(accessibleProjects(db, id)).toEqual([])
    expect(projectRole(db, project.id, id)).toBeNull()
    expect(sync(db, id, 0)).toMatchObject({ projects: [], records: [], guests: [] })
    expect(() => applyChanges(db, id, [{ op: 'patch', kind: 'products', id: liked.id, projectId: project.id, patch: { votes: { [id]: 'like' } } }])).toThrow(
      'not found',
    )
    expect(() => setMember(db, ada, project.id, id, 'viewer')).toThrow('not found')
  })

  it('only the owner asks, renews, lists and removes', () => {
    const { project, id } = asked()
    setMember(db, ada, project.id, grace, 'editor')
    for (const [who, problem] of [
      [grace, 'only the owner'],
      [mallory, 'not found'],
      [id, 'not found'],
    ]) {
      expect(() => createGuest(db, who, project.id, 'Eve')).toThrow(problem)
      expect(() => listGuests(db, who, project.id)).toThrow(problem)
      expect(() => renewGuest(db, who, project.id, id)).toThrow(problem)
      expect(() => removeGuest(db, who, project.id, id)).toThrow(problem)
    }
    // Nor through a comparison of one's own.
    const own = seedProject(mallory).project
    expect(() => renewGuest(db, mallory, own.id, id)).toThrow('not found')
    expect(() => removeGuest(db, mallory, own.id, id)).toThrow('not found')
    expect(listGuests(db, ada, project.id)).toMatchObject([{ id, name: 'Hedy', open: true }])
    // Nobody speaks for a guest, not even the owner.
    expect(() =>
      applyChanges(db, ada, [{ op: 'patch', kind: 'projects', id: project.id, projectId: project.id, patch: { rankings: { [id]: null } } }]),
    ).toThrow('own rankings only')
  })

  it('a new link stops the old one at once and keeps the verdicts', () => {
    const { project, liked, id, token } = asked()
    saveGuest(db, token, { product: liked.id, vote: 'like' })
    const next = renewGuest(db, ada, project.id, id).token
    expect(guestOf(db, token)).toBeNull()
    expect(() => saveGuest(db, token, { product: liked.id, vote: null })).toThrow('not found')
    expect(view(next).votes).toEqual({ [liked.id]: 'like' })
  })

  it('a link ends after 14 days: only its token goes', () => {
    const { project, liked, id, token } = asked()
    saveGuest(db, token, { product: liked.id, vote: 'like' })
    const [now, later] = [Date.now(), Date.now() + GUEST_MS + 1000]
    expect(guestOf(db, token, later)).toBeNull()
    expect(() => saveGuest(db, token, { product: liked.id, vote: null }, later)).toThrow('not found')
    purgeExpired(db, now)
    expect(guestOf(db, token)).not.toBeNull()
    purgeExpired(db, later)
    expect(guestOf(db, token, now)).toBeNull()
    expect(listGuests(db, ada, project.id)).toMatchObject([{ id, name: 'Hedy', open: false }])
    expect(stored('products', liked.id).votes).toMatchObject({ [id]: 'like' })
  })

  it('removed: no name, link, verdict or duel is left, and a save on its way is refused', () => {
    const { project, liked, starred, id, token } = asked()
    saveGuest(db, token, { product: liked.id, vote: 'like' })
    saveGuest(db, token, { duel: { seeds: [liked.id, starred.id], results: [[liked.id, starred.id]] } })
    const other = createGuest(db, ada, project.id, 'Joan')
    saveGuest(db, other.token, { product: liked.id, vote: 'neutral' })
    const before = sync(db, ada, 0).seq
    removeGuest(db, ada, project.id, id)
    expect(() => saveGuest(db, token, { product: liked.id, vote: 'like' })).toThrow('not found')
    expect(everything()).not.toContain(id)
    expect(everything()).not.toContain('Hedy')
    expect(stored('products', liked.id).votes).toEqual({ [ada]: 'like', [other.id]: 'neutral' })
    expect(db.prepare('SELECT id FROM guests').all()).toEqual([{ id: other.id }])
    // The members' devices learn it with their next sync.
    expect(
      sync(db, ada, before)
        .records.map((r) => r.data.id)
        .sort(),
    ).toEqual([liked.id, project.id].sort())
  })

  it('a copy takes no guest along: not duplicated, not from a stale page or an old backup', () => {
    const { liked, starred, project, id, token } = asked()
    saveGuest(db, token, { product: liked.id, vote: 'like' })
    saveGuest(db, token, { duel: { seeds: [liked.id, starred.id], results: [[liked.id, starred.id]] } })
    const source = stored('projects', project.id)
    const product = stored('products', liked.id)
    const copy = () => {
      const to = { ...source, id: newId() }
      const p = { ...product, id: newId(), projectId: to.id }
      applyChanges(db, ada, [
        { op: 'create', kind: 'projects', record: to },
        { op: 'create', kind: 'products', record: p },
      ])
      expect(stored('projects', to.id).rankings).toEqual({})
      expect(stored('products', p.id).votes).toEqual({ [ada]: 'like' })
    }
    copy()
    removeGuest(db, ada, project.id, id)
    copy() // when nobody has a list of guests any more
  })

  it('a comparison with a guest counts as shared; deleted, it takes them along', () => {
    const { project, token } = asked()
    const p = makeProduct(project.id, { votes: { [ada]: 'like', [grace]: 'like' } })
    applyChanges(db, ada, [{ op: 'create', kind: 'products', record: p }])
    expect(stored('products', p.id).votes).toEqual({ [ada]: 'like' })
    applyChanges(db, ada, [{ op: 'delete', kind: 'projects', id: project.id, projectId: project.id }])
    expect(guestOf(db, token)).toBeNull()
    expect(db.prepare('SELECT id FROM guests').all()).toEqual([])
  })

  it("the name is sealed, the token only a hash, and an administrator's account removal does not reach a guest", () => {
    const { liked, id, token } = asked()
    saveGuest(db, token, { product: liked.id, vote: 'like' })
    const row = JSON.stringify(db.prepare('SELECT * FROM guests').all())
    expect(row).not.toContain('Hedy')
    expect(row).not.toContain(token)
    deleteUser(db, id)
    expect(view(token).votes).toEqual({ [liked.id]: 'like' })
  })
})
