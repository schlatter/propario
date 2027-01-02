import { api, ApiError } from '../api'
import { isDemo } from '../demo'
import { type AppDB, db, getSettings, nowIso, saveSettings } from './db'
import { normalizeProduct, normalizeProject } from './factories'
import { deleteProject, deleteProjects, insertBundle, loadBundle, onlyProducts, remapBundle, uniqueProjectName, type ProjectBundle } from './repo'
import { isBudget } from '../domain/requirements'
import { SCHEMA_VERSION, type BackupFile } from './types'
import { inlineImages } from '../images'
import { withoutGuests } from '../shared/records.ts'
import { pull, rolesOf } from '../sync'

/**
 * Backups are complete JSON files: everything the person may see, images included (as data
 * URLs), so a backup restores on any Propario instance. What guests said is not in it: the owner can
 * remove a guest, and nobody could take them out of a file.
 */

export async function exportAll(database: AppDB = db): Promise<BackupFile> {
  // All at one moment: a sync in between must not make a field look deleted.
  const [projects, fields, rows, rules, settings] = await database.transaction(
    'r',
    [database.projects, database.properties, database.products, database.requirements, database.meta],
    () =>
      Promise.all([
        database.projects.toArray(),
        database.properties.toArray(),
        database.products.toArray(),
        database.requirements.toArray(),
        getSettings(database),
      ]),
  )
  const { properties, products, requirements } = withoutLeftovers({ properties: fields, products: rows, requirements: rules })
  return {
    app: 'propario',
    kind: 'full',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(),
    projects: projects.map(withoutGuests),
    properties,
    products: await inlineImages(products.map(withoutGuests)),
    requirements,
    settings,
  }
}

type Entries = Pick<ProjectBundle, 'properties' | 'products' | 'requirements'>

/**
 * Without the values, results, automatic checks and calculations that need a field or requirement that
 * is not there, and how many they were. A few are normal: somebody filled in a field while somebody
 * else deleted it. A backup leaves them out, so in a file they mean that a part of it is missing.
 */
function withoutLeftovers({ properties, products, requirements }: Entries): Entries & { left: number } {
  const fields = new Set(properties.map((p) => p.id))
  const rules = new Set(requirements.map((r) => r.id))
  let left = 0
  const only = <T>(map: Record<string, T>, known: (id: string) => boolean) => {
    const all = Object.entries(map ?? {})
    const kept = all.filter(([id]) => known(id))
    left += all.length - kept.length
    return Object.fromEntries(kept)
  }
  return {
    properties: properties.map((p) => {
      if (!p.formula || [p.formula.a, p.formula.b].every((part) => part === 'price' || fields.has(part))) return p
      left++
      return { ...p, formula: null }
    }),
    products: products.map((p) => ({
      ...p,
      values: only(p.values, (id) => fields.has(id)),
      checks: only(p.checks, (id) => rules.has(id) || isBudget({ id })),
    })),
    requirements: requirements.map((r) => {
      if (r.condition?.target.kind !== 'property' || fields.has(r.condition.target.propertyId)) return r
      left++
      return { ...r, condition: null }
    }),
    // Read last: the lists above count.
    left,
  }
}

/** A comparison as a file to import again; `only` limits it to those products (a selection). */
export async function exportProject(projectId: string, database: AppDB = db, only?: ReadonlySet<string>): Promise<BackupFile | null> {
  const all = await loadBundle(projectId, database)
  if (!all) return null
  const b = only ? onlyProducts(all, only) : all
  return {
    app: 'propario',
    kind: 'project',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: nowIso(),
    projects: [withoutGuests(b.project)],
    properties: b.properties,
    products: await inlineImages(b.products.map(withoutGuests)),
    requirements: b.requirements,
  }
}

export type ParseResult = { ok: true; file: BackupFile } | { ok: false; error: 'invalid' | 'newer' }

export function parseBackup(text: string): ParseResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'invalid' }
  }
  const f = data as Partial<BackupFile>
  if (!f || (f.app !== 'propario' && f.app !== 'produktvergleich') || !Array.isArray(f.projects) || !Array.isArray(f.products))
    return { ok: false, error: 'invalid' }
  // A list that is missing makes the file incomplete; anything else than a list is damage.
  if ([f.properties, f.requirements].some((list) => list !== undefined && !Array.isArray(list))) return { ok: false, error: 'invalid' }
  if (typeof f.schemaVersion !== 'number' || f.schemaVersion > SCHEMA_VERSION) return { ok: false, error: 'newer' }
  for (const p of [...f.projects, ...f.products]) if (!p || typeof p.id !== 'string') return { ok: false, error: 'invalid' }
  // The list to choose from shows the names and goes by the ids.
  if (f.projects.some((p) => p.name !== undefined && typeof p.name !== 'string')) return { ok: false, error: 'invalid' }
  if (new Set(f.projects.map((p) => p.id)).size < f.projects.length) return { ok: false, error: 'invalid' }
  return {
    ok: true,
    file: {
      app: 'propario',
      kind: f.kind === 'project' ? 'project' : 'full',
      schemaVersion: f.schemaVersion,
      exportedAt: String(f.exportedAt ?? ''),
      projects: f.projects.map(normalizeProject),
      products: f.products.map(normalizeProduct),
      properties: f.properties ?? [],
      requirements: f.requirements ?? [],
      settings: f.settings,
      ...(f.properties && f.requirements ? {} : { incomplete: true }),
    },
  }
}

function bundlesOf(file: BackupFile): ProjectBundle[] {
  return file.projects.map((project) => ({
    project,
    properties: file.properties.filter((p) => p.projectId === project.id),
    products: file.products.filter((p) => p.projectId === project.id),
    requirements: file.requirements.filter((r) => r.projectId === project.id),
  }))
}

/** Nothing was restored. `leftover`: a part of it could not be deleted again, such as without a connection. */
export class RestoreError extends Error {
  leftover: boolean
  constructor(cause: unknown, leftover: boolean) {
    super('restore failed', { cause })
    this.leftover = leftover
  }
}

export interface Restored {
  added: { id: string; name: string; products: number; requirements: number }[]
  /** Pictures in the file that could not be stored. */
  lostPictures: number
}

/** Adds all of the file's comparisons or, when one fails, none (RestoreError). */
async function addAll(file: BackupFile, nameFor: (name: string) => string | Promise<string>): Promise<Restored> {
  const tried: string[] = []
  const added: Restored['added'] = []
  let lostPictures = 0
  try {
    for (const b of bundlesOf(file)) {
      // What comes back was found when it was found, and is not new.
      const copy = remapBundle(b, { name: await nameFor(b.project.name) }, { keepFoundOn: true })
      tried.push(copy.project.id)
      lostPictures += await insertBundle(copy)
      added.push({ id: copy.project.id, name: copy.project.name, products: copy.products.length, requirements: copy.requirements.length })
    }
  } catch (e) {
    let leftover = false
    for (const id of tried)
      await deleteProject(id).catch((x: { status?: number; code?: string }) => {
        // 'http-404' is not from our server but, for example, from a proxy (src/api.ts).
        if (x.status !== 404 || x.code === 'http-404') leftover = true // 404: it is not there, as it should be
      })
    throw new RestoreError(e, leftover)
  }
  return { added, lostPictures }
}

const ownIds = async () => Object.entries(await rolesOf()).flatMap(([id, role]) => (role === 'owner' ? [id] : []))

/**
 * Adds the backup's comparisons, then deletes the `old` ones (`whatIsReplaced`). The old ones go only
 * once all of the file is there, every picture and entry included, and nothing in it belongs to a
 * field or requirement it lacks; `oldKept` says that they may still be there. A backup also holds what
 * others share with this person: as long as it is there, it stays theirs and gets no copy.
 */
export async function restoreReplace(file: BackupFile, old: string[]): Promise<Restored & { oldKept: boolean }> {
  const roles = await rolesOf()
  const mine = file.projects.filter((p) => !roles[p.id] || roles[p.id] === 'owner')
  const restored = await addAll({ ...file, projects: mine }, (name) => name)
  const known = new Set(file.projects.map((p) => p.id))
  // An empty file replaces nothing.
  const complete =
    restored.added.length > 0 &&
    !file.incomplete &&
    !restored.lostPictures &&
    [...file.products, ...file.properties, ...file.requirements].every((r) => known.has(r.projectId)) &&
    bundlesOf({ ...file, projects: mine }).every((b) => !withoutLeftovers(b).left)
  const gone =
    complete &&
    (await deleteProjects(old).then(
      () => true,
      () => false,
    ))
  return { ...restored, oldKept: !gone && old.length > 0 }
}

/**
 * What a replacement deletes, asked of the server right before: this person's comparisons, and the
 * names of those that others have access to, guests included, which ends with it.
 */
export async function whatIsReplaced(): Promise<{ ids: string[]; shared: string[] }> {
  await pull() // one made or shared on another device a moment ago counts, too
  const ids = await ownIds()
  if (isDemo()) return { ids, shared: [] }
  const others = await Promise.all(
    ids.map(async (id) => {
      const [members, guests] = await Promise.all([api<object[]>(`/api/projects/${id}/members`), api<object[]>(`/api/projects/${id}/guests`)])
      // Not an answer of ours, such as a proxy's page: better no replacement than an empty warning.
      if (!Array.isArray(members) || !Array.isArray(guests)) throw new ApiError(502, 'no-answer')
      return members.length - 1 + guests.length // the owner is a member, too
    }),
  )
  const projects = await db.projects.bulkGet(ids.filter((_, i) => others[i] > 0))
  return { ids, shared: projects.flatMap((p) => (p ? [p.name] : [])) }
}

/** Adds the backup's comparisons, or only the chosen ones, as new copies next to existing data, pictures included. */
export function restoreMerge(file: BackupFile, only?: ReadonlySet<string>): Promise<Restored> {
  return addAll(only ? { ...file, projects: file.projects.filter((p) => only.has(p.id)) } : file, (name) => uniqueProjectName(name))
}

export async function markBackupDone() {
  await saveSettings({ lastBackupAt: nowIso() })
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadJson(data: unknown, fileName: string) {
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), fileName)
}

export function fileStamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`
}

export function safeFileName(s: string) {
  return (
    s
      .replace(/[^\p{L}\p{N}._ -]+/gu, '')
      .trim()
      .replace(/\s+/g, '_') || 'export'
  )
}
