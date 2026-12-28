import { tx, type DB } from './db.ts'
import { hashToken, newToken, open, openBytes, seal } from './crypto.ts'
import { AccessError, forgetGuest, guestAad, nextSeq, projectRecords, readRecord, requireOwner, touchProject, writeRecord } from './store.ts'
import { isTournament, lineUp } from '../src/domain/duel.ts'
import { VOTES, type Product, type Project, type PropertyDef, type Ranking, type Vote } from '../src/db/types.ts'
import type { GuestView } from '../src/shared/guest-view.ts'
import { newGuestId, nowIso } from '../src/shared/ids.ts'
import { applyPatch, checkFields, IMAGE_PATH } from '../src/shared/records.ts'

/**
 * Guests: somebody asked for their opinion on one comparison, without an account.
 *
 * - One link is one person in one comparison. Its token is the only key: no cookie, no session. It
 *   works for 14 days, however often it is opened; the owner can replace or remove it any time.
 * - A guest is neither in `users` nor in `members`, so everything that needs an account refuses
 *   them as it refuses strangers. All they can do is in this file: read, one picture, save.
 * - They get a fixed list of fields (`GuestView`), built one by one, never a record as it is stored.
 * - They write their own verdicts and their own duel, under their own id, and nothing else.
 * - A guest link never leads to an account. The owner may invite a guest to join, with a link of its
 *   own that works once (`invites.guest_id`); what they said then goes to the new account.
 */

export const GUEST_MS = 14 * 24 * 3600 * 1000

// ---------- the owner's side ----------

export interface Guest {
  id: string
  name: string
  /** When the link ends or ended. */
  expiresAt: number
  open: boolean
}

export function listGuests(db: DB, userId: string, projectId: string, now = Date.now()): Guest[] {
  requireOwner(db, projectId, userId)
  const rows = db.prepare('SELECT id, name, hash, expires_at FROM guests WHERE project_id = ? ORDER BY created_at').all(projectId) as {
    id: string
    name: string
    hash: string | null
    expires_at: number
  }[]
  return rows.map((r) => ({ id: r.id, name: open(guestAad(r.id), r.name), expiresAt: r.expires_at, open: r.hash !== null && r.expires_at > now }))
}

/** Asks one more person; the token is returned once and stored as a hash. */
export function createGuest(db: DB, userId: string, projectId: string, name: string, now = Date.now()): { id: string; token: string } {
  const id = newGuestId()
  const token = newToken()
  tx(db, () => {
    requireOwner(db, projectId, userId)
    db.prepare('INSERT INTO guests (id, project_id, name, hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      projectId,
      seal(guestAad(id), name),
      hashToken(token),
      now,
      now + GUEST_MS,
    )
  })
  return { id, token }
}

/** A new link for the same guest: the old one stops at once, what they said stays. */
export function renewGuest(db: DB, userId: string, projectId: string, guestId: string, now = Date.now()): { token: string } {
  const token = newToken()
  tx(db, () => {
    requireOwner(db, projectId, userId)
    const r = db.prepare('UPDATE guests SET hash = ?, expires_at = ? WHERE id = ? AND project_id = ?').run(hashToken(token), now + GUEST_MS, guestId, projectId)
    if (!r.changes) throw new AccessError('not found')
  })
  return { token }
}

/** Removes a guest with everything of theirs: name, link, verdicts and duel. */
export function removeGuest(db: DB, userId: string, projectId: string, guestId: string): void {
  tx(db, () => {
    requireOwner(db, projectId, userId)
    if (!db.prepare('DELETE FROM guests WHERE id = ? AND project_id = ?').run(guestId, projectId).changes) throw new AccessError('not found')
    forgetGuest(db, projectId, guestId)
  })
}

/** Only the owner invites a guest to join, and only one asked about this comparison. */
export function requireGuest(db: DB, userId: string, projectId: string, guestId: string): void {
  requireOwner(db, projectId, userId)
  if (!db.prepare('SELECT 1 FROM guests WHERE id = ? AND project_id = ?').get(guestId, projectId)) throw new AccessError('not found')
}

/**
 * The guest has an account now: their verdicts and duel go to it, and the guest ends with the link and
 * every invitation meant for them. Runs in the transaction that makes the account, so it is all or nothing.
 */
export function guestJoined(db: DB, projectId: string, guestId: string, userId: string): void {
  if (!db.prepare('DELETE FROM guests WHERE id = ? AND project_id = ?').run(guestId, projectId).changes) throw new AccessError('not found')
  forgetGuest(db, projectId, guestId, userId)
}

// ---------- the guest's side ----------

interface Pass {
  id: string
  projectId: string
  name: string
  expiresAt: number
}

/** Whose link this is; null for an unknown, ended, replaced or removed one – never which of them. */
export function guestOf(db: DB, token: string, now = Date.now()): Pass | null {
  if (!token) return null
  const row = db.prepare('SELECT id, project_id, name, expires_at FROM guests WHERE hash = ? AND expires_at > ?').get(hashToken(token), now) as
    { id: string; project_id: string; name: string; expires_at: number } | undefined
  return row ? { id: row.id, projectId: row.project_id, name: open(guestAad(row.id), row.name), expiresAt: row.expires_at } : null
}

/** Table order, as in the browser: two at the same place go by id, not by which was saved last. */
const inOrder = <T extends { id: string; order: number }>(list: T[]) => list.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
/** The products a guest gets to see at all. */
const candidates = (db: DB, projectId: string) => inOrder(projectRecords<Product>(db, 'products', projectId)).filter((p) => p.candidate !== 'excluded')
const picturesOf = (p: Product) => [p.image, ...(p.images ?? [])].filter((x) => IMAGE_PATH.test(x)).map((x) => x.slice('/api/images/'.length))

/** The tournament under way, if a duel was played. */
function started(project: Project, guestId: string): Ranking | null {
  const r = project.rankings?.[guestId]
  return isTournament(r) && r.results.length ? r : null
}

export function readGuest(db: DB, guest: Pass): GuestView {
  const project = readRecord<Project>(db, 'projects', guest.projectId)?.record
  if (!project) throw new AccessError('not found')
  // A field of links is left out: an import keeps further shop links there.
  const fields = inOrder(projectRecords<PropertyDef>(db, 'properties', guest.projectId)).filter((f) => f.type !== 'url')
  const products = candidates(db, guest.projectId)
  const duel = started(project, guest.id)
  return {
    id: guest.id,
    name: guest.name,
    expiresAt: guest.expiresAt,
    comparison: project.name,
    fields: fields.map((f) => ({ id: f.id, name: f.name, type: f.type, unit: f.unit, formula: f.formula ?? null })),
    products: products.map((p) => ({
      id: p.id,
      brand: p.brand,
      model: p.model,
      price: p.price,
      pictures: picturesOf(p),
      // Only what has a field: a value left over from a deleted one is nobody's to see.
      values: Object.fromEntries(fields.flatMap((f) => (Object.hasOwn(p.values, f.id) ? [[f.id, p.values[f.id]]] : []))),
    })),
    lineUp: lineUp(products).map((p) => p.id),
    votes: Object.fromEntries(products.flatMap((p) => (Object.hasOwn(p.votes ?? {}, guest.id) ? [[p.id, p.votes[guest.id]]] : []))),
    duel: duel && { seeds: duel.seeds, results: duel.results },
  }
}

/** A picture, only while a product the guest sees uses it. */
export function readGuestImage(db: DB, guest: Pass, id: string): { type: string; bytes: Buffer } | null {
  const row = db.prepare('SELECT type, data FROM images WHERE id = ? AND project_id = ?').get(id, guest.projectId) as
    { type: string; data: Uint8Array } | undefined
  if (!row || !candidates(db, guest.projectId).some((p) => picturesOf(p).includes(id))) return null
  return { type: row.type, bytes: openBytes(`image:${id}`, Buffer.from(row.data)) }
}

const isVote = (v: unknown): v is Vote | null => v === null || (VOTES as unknown[]).includes(v)

/**
 * Saves one verdict (`{ product, vote }`) or the duel (`{ duel: { seeds, results } }`, all of it).
 * The link is checked in the same transaction, so nothing is written once it ended, also not by a
 * request that was already on its way. 'changed': the comparison is not what the guest saw any
 * more – that product is out, or the duel would start with another line-up; they load it again.
 */
export function saveGuest(db: DB, token: string, body: Record<string, unknown>, now = Date.now()): 'saved' | 'changed' {
  const voting = 'vote' in body
  if (voting ? typeof body.product !== 'string' || !isVote(body.vote) : !isDuel(body.duel)) throw new Error('a verdict on a product, or a duel')
  return tx(db, () => {
    const guest = guestOf(db, token, now)
    if (!guest) throw new AccessError('not found')
    return voting ? saveVote(db, guest, body.product as string, body.vote as Vote | null) : saveDuel(db, guest, body.duel as Ranking)
  })
}

function saveVote(db: DB, guest: Pass, productId: string, vote: Vote | null): 'saved' | 'changed' {
  const found = readRecord<Product>(db, 'products', productId)
  if (!found || found.projectId !== guest.projectId || found.record.candidate === 'excluded') return 'changed'
  const at = nowIso()
  const seq = nextSeq(db)
  writeRecord(db, 'products', applyPatch(found.record, { votes: { [guest.id]: vote }, updatedAt: at }), guest.projectId, seq)
  touchProject(db, guest.projectId, seq, at)
  return 'saved'
}

/** The drawn products and the duels between them: nothing else, and no past tournaments. */
function isDuel(v: unknown): v is Ranking {
  const r = v as Ranking
  return (
    !!v &&
    typeof v === 'object' &&
    Object.keys(v).every((k) => k === 'seeds' || k === 'results') &&
    checkFields('projects', { rankings: { [newGuestId()]: v } }) === null &&
    isTournament(v) &&
    new Set(r.seeds).size === r.seeds.length &&
    // A tournament has about as many duels as products; more only when some leave on the way.
    r.results.length <= 4 * r.seeds.length &&
    r.results.flat().every((id) => r.seeds.includes(id))
  )
}

const goesOn = (before: [string, string][], after: [string, string][]) => {
  const both = Math.min(before.length, after.length)
  return after.length >= before.length - 1 && before.slice(0, both).join() === after.slice(0, both).join()
}

/**
 * The draw is the server's: a tournament starts with the line-up of this moment and keeps it.
 * Without any duel it is taken back, and the next one starts afresh. What comes in must go on from
 * what is here – more duels, or the last one taken back – so a second window that is behind does
 * not overwrite the duels played in the first. One case stays: a window behind whose list looks like
 * the last duel taken back (or, with only one duel, like a new start) is taken for that.
 */
function saveDuel(db: DB, guest: Pass, duel: Ranking): 'saved' | 'changed' {
  const project = readRecord<Project>(db, 'projects', guest.projectId)?.record
  if (!project) throw new AccessError('not found')
  const before = started(project, guest.id)
  const seeds = before?.seeds ?? lineUp(candidates(db, guest.projectId)).map((p) => p.id)
  const taken = !duel.results.length
  if (!taken && (seeds.length < 2 || seeds.join() !== duel.seeds.join())) return 'changed'
  if (!taken && before && !goesOn(before.results, duel.results)) return 'changed'
  const rankings = { [guest.id]: taken ? null : { seeds, results: duel.results } }
  writeRecord(db, 'projects', applyPatch(project, { rankings, updatedAt: nowIso() }), guest.projectId, nextSeq(db))
  return 'saved'
}
