/**
 * Keeps the browser cache in step with the server.
 *
 * - `commit(changes)`: shows changes at once and sends them to the server. If the server refuses
 *   them or cannot be reached, they are taken back and the caller gets the error – nothing stays
 *   that is not saved. While a change is on its way, `onSaving` says so, so the interface can show
 *   it. (A phone's connection often needs seconds after waking up; the interface must not wait.)
 * - `pull()`: asks for everything that changed since the last change number this browser saw,
 *   plus the full list of comparisons it may see (with the role). Runs on start, every few
 *   seconds while the page is visible, when the window gets focus and after each commit.
 */
import type { Table } from 'dexie'
import { api, ApiError, leaving } from './api'
import { db, type AppDB } from './db/db'
import { applyPatch, DEEP, KINDS, PERSONAL, projectIdOf, type AnyRecord, type Change, type Kind } from './shared/records.ts'
import { nowIso } from './shared/ids.ts'
import { report } from './diagnostics'
import { debugLog } from './debug'

export type Role = 'owner' | 'editor' | 'viewer'

export interface Guest {
  id: string
  name: string
}

export interface SyncResult {
  /** The server's build, e.g. 0.2.0+4d837a1 (null in development). */
  version?: string | null
  seq: number
  full: boolean
  projects: { id: string; role: Role }[]
  records: { kind: Kind; data: AnyRecord }[]
  deleted: { kind: Kind; id: string; projectId: string }[]
  /** Everyone asked as a guest in these comparisons (server/guests.ts); absent in the demo. */
  guests?: Guest[]
}

/** How changes reach the server; tests replace it with an in-process one. */
export interface Transport {
  push(changes: Change[]): Promise<void>
  pull(since: number): Promise<SyncResult>
}

export const httpTransport: Transport = {
  async push(changes) {
    // Large imports go in slices so a single request stays small.
    for (let i = 0; i < changes.length; i += 500) {
      const { seq } = await api<{ seq?: unknown }>('/api/changes', { body: { changes: changes.slice(i, i + 500) } })
      if (typeof seq !== 'number') throw new ApiError(502, 'no-answer') // such as a proxy's sign-in page: nothing was saved
    }
  },
  pull: (since) => api<SyncResult>(`/api/sync?since=${since}`),
}

let transport: Transport = httpTransport
export function useTransport(t: Transport) {
  transport = t
}

const recordTables = (d: AppDB) => [d.projects, d.products, d.properties, d.requirements]
const table = (database: AppDB, kind: Kind) => database[kind] as unknown as Table<AnyRecord, string>

/** Applies accepted changes to the cache, the same way the server did. */
export async function applyLocal(changes: Change[], database: AppDB = db) {
  await database.transaction('rw', [database.projects, database.products, database.properties, database.requirements, database.meta], async () => {
    const touched = new Set<string>()
    for (const c of changes) {
      if (c.op === 'create') {
        await table(database, c.kind).put(c.record)
        if (c.kind !== 'projects') touched.add((c.record as { projectId: string }).projectId)
      } else if (c.op === 'patch') {
        const current = await table(database, c.kind).get(c.id)
        if (current) await table(database, c.kind).put(applyPatch(current, c.patch))
        if (c.kind !== 'projects') touched.add(c.projectId)
      } else if (c.kind === 'projects') {
        await removeProjectLocally(database, c.id)
      } else {
        await table(database, c.kind).delete(c.id)
        touched.add(c.projectId)
      }
    }
    const at = nowIso()
    for (const id of touched) await database.projects.update(id, { updatedAt: at })
  })
}

async function removeProjectLocally(database: AppDB, projectId: string) {
  for (const kind of ['products', 'properties', 'requirements'] as const) await database[kind].where('projectId').equals(projectId).delete()
  await database.projects.delete(projectId)
  const roles = { ...(((await database.meta.get('roles'))?.value as Record<string, Role> | undefined) ?? {}) }
  delete roles[projectId]
  await database.meta.put({ key: 'roles', value: roles })
}

// ---------- changes on their way ----------

let saving = 0
const savingListeners = new Set<(n: number) => void>()
/** Calls `fn` with the number of changes still on their way; returns a function that stops it. */
export function onSaving(fn: (n: number) => void): () => void {
  savingListeners.add(fn)
  fn(saving)
  return () => void savingListeners.delete(fn)
}
/** Counts changes on their way; a guest's, saved in src/pages/Guest.tsx, too. */
export const setSaving = (delta: number) => {
  saving += delta
  for (const fn of savingListeners) fn(saving)
}

// ---------- guests' names ----------

/** Who was asked as a guest, from the last sync: kept while the page is open, never stored. */
let guests: Guest[] = []
const guestListeners = new Set<() => void>()
export const guestsNow = () => guests
export function onGuests(fn: () => void): () => void {
  guestListeners.add(fn)
  return () => void guestListeners.delete(fn)
}
function setGuests(next: Guest[]) {
  // The same list keeps its identity: every verdict on screen is drawn again for a new one.
  if (JSON.stringify(next) === JSON.stringify(guests)) return
  guests = next
  for (const fn of guestListeners) fn()
}

// ---------- whose entries came ----------

const entryListeners = new Set<(ids: string[]) => void>()
/** Calls `fn` with everyone whose verdict, star or duel a sync brought; src/users.ts looks up who is new. */
export const onEntriesOf = (fn: (ids: string[]) => void) => void entryListeners.add(fn)
const entriesIn = (records: SyncResult['records']) => [
  ...new Set(records.flatMap(({ data }) => PERSONAL.flatMap((key) => Object.keys((data as unknown as Record<string, object | undefined>)[key] ?? {})))),
]

type Snapshot = { kind: Kind; id: string; record: AnyRecord | undefined }[]

/** The records `changes` will touch, as they are now – to take the changes back. */
async function snapshot(changes: Change[], database: AppDB): Promise<Snapshot> {
  const keys = new Map<string, { kind: Kind; id: string }>()
  for (const c of changes) {
    const id = c.op === 'create' ? c.record.id : c.id
    keys.set(`${c.kind}:${id}`, { kind: c.kind, id })
    // applyLocal also marks the comparison as changed.
    const projectId = c.op === 'create' ? (c.kind === 'projects' ? c.record.id : (c.record as { projectId: string }).projectId) : c.projectId
    keys.set(`projects:${projectId}`, { kind: 'projects', id: projectId })
  }
  return Promise.all([...keys.values()].map(async (k) => ({ ...k, record: await table(database, k.kind).get(k.id) })))
}

/** Changes sent and not yet answered, in order; answered ones stay while an earlier one waits. */
const inFlight: { database: AppDB; changes: Change[]; before: Snapshot; saved: boolean }[] = []

/**
 * Takes one failed change back and keeps those made after it. Their snapshots still held it: it
 * leaves those too, or a second failure would bring it back, looking saved.
 */
function without(failed: (typeof inFlight)[number]): Snapshot {
  const now = failed.before.map((s) => ({ ...s }))
  for (const later of inFlight.slice(inFlight.indexOf(failed) + 1)) {
    if (later.database !== failed.database) continue // another account's cache
    for (const s of now) {
      const old = later.before.find((x) => x.kind === s.kind && x.id === s.id)
      if (old) old.record = s.record
      for (const c of later.changes) {
        if (c.kind !== s.kind || (c.op === 'create' ? c.record.id : c.id) !== s.id) continue
        if (c.op === 'create') s.record = c.record
        else if (c.op === 'delete') s.record = undefined
        else if (s.record) s.record = applyPatch(s.record, c.patch)
      }
    }
  }
  return now
}

const drop = (done: (typeof inFlight)[number]) => {
  const at = inFlight.indexOf(done)
  if (at >= 0) inFlight.splice(at, 1)
}

/** Takes a failed change back; in one transaction, so no other change is shown halfway through. */
async function restore(failed: (typeof inFlight)[number]) {
  const { database } = failed
  await database.transaction('rw', recordTables(database), async () => {
    await database.projects.count() // only a request waits its turn: a save shown before this one is now in `inFlight`
    const before = without(failed)
    drop(failed)
    for (const s of before) {
      if (s.record) await table(database, s.kind).put(s.record)
      else await table(database, s.kind).delete(s.id)
    }
  })
}

const idOf = (c: Change) => (c.op === 'create' ? c.record.id : c.id)
const isEntries = (v: unknown): v is object => !!v && typeof v === 'object' && !Array.isArray(v)
/** Whether two patches set the same: a field, or the same entry of one that is merged (`applyPatch`). */
const sameField = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  Object.keys(a).some((key) => {
    if (key === 'updatedAt' || !(key in b)) return false
    const [x, y] = [a[key], b[key]]
    return !DEEP.has(key) || !isEntries(x) || !isEntries(y) || Object.keys(x).some((entry) => entry in y)
  })
/** Whether `a` creates or deletes the comparison `b` belongs to. */
const frames = (a: Change, b: Change) =>
  a.op !== 'patch' &&
  a.kind === 'projects' &&
  idOf(a) === (b.op === 'create' ? projectIdOf(b.kind, b.record as { id: string; projectId?: string }) : b.projectId)
/** Whether the order of two changes matters. */
const meet = (a: Change, b: Change) =>
  frames(a, b) || frames(b, a) || (a.kind === b.kind && idOf(a) === idOf(b) && (a.op !== 'patch' || b.op !== 'patch' || sameField(a.patch, b.patch)))

/** Changes not yet saved or given up; those that meet one of them wait for it, `sent` until then false. */
const unsettled = new Set<{ changes: Change[]; settled: Promise<void>; sent: boolean }>()
/** Counts work that will `commit` once it is its turn (src/db/repo.ts) as not yet sent, until it ends. */
export function waits<T>(work: Promise<T>): Promise<T> {
  const done = () => void unsettled.delete(mine)
  const mine = { changes: [], settled: work.then(done, done), sent: false }
  unsettled.add(mine)
  return work
}
/** Whether something shown has not left this browser yet: gone if the page closes now. */
export const unsent = () => [...unsettled].some((u) => !u.sent)
/**
 * Before signing out: waits until everything changed, also meanwhile, is saved or given up, but never longer
 * than `limit`, so a save that hangs keeps nobody signed in. False when the session ended or
 * somebody else signed in meanwhile: then there is nobody left to sign out.
 */
export async function allSettled(limit = 30_000): Promise<boolean> {
  const database = db
  let late = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const end = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      late = true
      resolve()
    }, limit)
  })
  while (unsettled.size && !late) await Promise.race([Promise.all([...unsettled].map((u) => u.settled)), end])
  clearTimeout(timer)
  return database === db
}

/**
 * Shows changes at once, sends them, and takes them back if they could not be saved. Two that meet
 * are sent one after the other: requests can overtake each other, and the server keeps the last.
 */
export async function commit(changes: Change[]): Promise<void> {
  if (!changes.length) return
  const earlier = [...unsettled].filter((u) => u.changes.some((a) => changes.some((b) => meet(a, b)))).map((u) => u.settled)
  let settle = () => {}
  const mine = { changes, settled: new Promise<void>((resolve) => (settle = resolve)), sent: false }
  unsettled.add(mine)
  try {
    await save(changes, async () => {
      await Promise.all(earlier)
      mine.sent = true
    })
  } finally {
    unsettled.delete(mine)
    settle()
  }
}

/** `turn` resolves when the changes may be sent. */
async function save(changes: Change[], turn: () => Promise<void>): Promise<void> {
  const database = db
  const send = async () => {
    await turn()
    // Signed out or switched account while waiting: never sent in somebody else's name.
    if (database !== db) throw new ApiError(0, 'offline')
    await transport.push(changes)
  }
  // Deleting a whole comparison waits for the server: it is rare and cannot be put back here.
  if (changes.some((c) => c.op === 'delete' && c.kind === 'projects')) {
    await send()
    localWrites++
    await applyLocal(changes, database)
    schedulePull(300)
    return
  }
  const started = performance.now()
  const mine = { database, changes, before: [] as Snapshot, saved: false }
  // Both before anything is read: `localWrites` marks a pull on its way, `unanswered` one that starts from here on.
  localWrites++
  unanswered++
  try {
    // One transaction: a pull or another change lands before the snapshot or after the change, never between.
    await database.transaction('rw', [...recordTables(database), database.meta], async () => {
      mine.before = await snapshot(changes, database)
      await applyLocal(changes, database)
      inFlight.push(mine)
    })
  } catch (e) {
    drop(mine)
    unanswered-- // a failed local write must not leave it raised for good
    throw e
  }
  setSaving(1)
  // A save that takes this long tells, in the server log, that the connection is the problem.
  const slow = setTimeout(() => report('slow', `saving ${changes.length} change(s) for 15 s`), 15_000)
  try {
    await send()
    mine.saved = true
  } catch (e) {
    debugLog('save', `${changes.length} change(s) not saved, taken back: ${(e as Error).message}`)
    // Signed out or switched account meanwhile: that cache is gone anyway.
    if (database === db) await restore(mine)
    throw e
  } finally {
    if (!mine.saved) drop(mine)
    while (inFlight[0]?.saved) inFlight.shift()
    unanswered--
    clearTimeout(slow)
    setSaving(-1)
  }
  debugLog('save', `${changes.length} change(s) saved in ${Math.round(performance.now() - started)} ms`)
  schedulePull(300)
}

let pulling: Promise<void> | null = null
/**
 * Counts changes made here, and those still waiting for the server's answer. A pull that was on
 * its way while one was made, or that started before the server had one, carries the server's
 * state from before it: applied, it would take back what was just shown (a comparison made a
 * moment ago would vanish until the next pull). Such an answer is dropped and asked again.
 */
let localWrites = 0
let unanswered = 0

export function pull(): Promise<void> {
  pulling ??= doPull().finally(() => {
    pulling = null
  })
  return pulling
}

async function doPull() {
  const database = db
  const since = ((await database.meta.get('seq'))?.value as number | undefined) ?? 0
  const writes = localWrites
  const waiting = unanswered
  const r = await transport.pull(since)
  if (writes !== localWrites || waiting > 0) {
    debugLog('sync', 'answer dropped: changed here meanwhile')
    schedulePull(300)
    return
  }
  if (r.full || r.records.length || r.deleted.length)
    debugLog('sync', `${r.full ? 'full' : 'changes'}: ${r.records.length} records, ${r.deleted.length} removed, seq ${r.seq}`)
  if (database !== db) return // signed out or switched account meanwhile
  await database.transaction('rw', [database.projects, database.products, database.properties, database.requirements, database.meta], async () => {
    const allowed = new Set(r.projects.map((p) => p.id))
    if (r.full) for (const kind of KINDS) await database[kind].clear()
    else {
      for (const p of await database.projects.toArray())
        if (!allowed.has(p.id)) {
          debugLog('sync', `comparison ${p.id.slice(0, 8)} no longer on the server: removed here`)
          await removeProjectLocally(database, p.id)
        }
      for (const d of r.deleted) await table(database, d.kind).delete(d.id)
    }
    for (const kind of KINDS) {
      const rows = r.records.filter((x) => x.kind === kind).map((x) => x.data)
      if (rows.length) await table(database, kind).bulkPut(rows)
    }
    await database.meta.put({ key: 'roles', value: Object.fromEntries(r.projects.map((p) => [p.id, p.role])) })
    await database.meta.put({ key: 'seq', value: r.seq })
    if (r.version) await database.meta.put({ key: 'serverVersion', value: r.version })
  })
  setGuests(r.guests ?? [])
  const ids = entriesIn(r.records)
  if (ids.length) for (const fn of entryListeners) fn(ids)
}

/** One pull soon; apart from the regular ones, which must go on after it. */
let soon: ReturnType<typeof setTimeout> | undefined
function schedulePull(ms: number) {
  clearTimeout(soon)
  soon = setTimeout(() => void pull().catch(() => {}), ms)
}

/** Starts background syncing; returns a function that stops it. */
export function startSync(intervalMs = 8000): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const tick = () => {
    if (stopped) return
    if (document.visibilityState === 'visible') void pull().catch(() => {})
    timer = setTimeout(tick, intervalMs)
  }
  const onFocus = () => void pull().catch(() => {})
  // Closed while a change still waits for its turn: the browser asks first (phones may not).
  const onLeave = (e: BeforeUnloadEvent) => !leaving && unsent() && e.preventDefault()
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onFocus)
  window.addEventListener('beforeunload', onLeave)
  tick()
  return () => {
    stopped = true
    clearTimeout(timer)
    clearTimeout(soon)
    setGuests([]) // signed out: the next person may not know them
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onFocus)
    window.removeEventListener('beforeunload', onLeave)
  }
}

/** The signed-in person's role per comparison (from the last sync). */
export async function rolesOf(database: AppDB = db): Promise<Record<string, Role>> {
  return ((await database.meta.get('roles'))?.value as Record<string, Role> | undefined) ?? {}
}

/** New comparisons are the creator's; record the role right away so the interface fits. */
export async function setLocalRole(projectId: string, role: Role, database: AppDB = db) {
  const roles = await rolesOf(database)
  await database.meta.put({ key: 'roles', value: { ...roles, [projectId]: role } })
}
