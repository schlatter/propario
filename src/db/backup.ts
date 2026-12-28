import Dexie from 'dexie'
import { AppDB, db, getSettings, LEGACY_DB_NAME, nowIso, saveSettings } from './db'
import { normalizeProduct, normalizeProject } from './factories'
import { deleteProject, deleteProjects, insertBundle, loadBundle, onlyProducts, remapBundle, uniqueProjectName, type ProjectBundle } from './repo'
import { SCHEMA_VERSION, type BackupFile } from './types'
import { inlineImages } from '../images'
import { withoutGuests } from '../shared/records.ts'
import { rolesOf } from '../sync'

/**
 * Backups are complete JSON files: everything the person may see, images included (as data
 * URLs), so a backup restores on any Propario instance. What guests said is not in it: the owner can
 * remove a guest, and nobody could take them out of a file.
 */

export async function exportAll(database: AppDB = db): Promise<BackupFile> {
  const [projects, properties, products, requirements, settings] = await Promise.all([
    database.projects.toArray(),
    database.properties.toArray(),
    database.products.toArray(),
    database.requirements.toArray(),
    getSettings(database),
  ])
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
  if (typeof f.schemaVersion !== 'number' || f.schemaVersion > SCHEMA_VERSION) return { ok: false, error: 'newer' }
  for (const p of [...f.projects, ...f.products]) if (!p || typeof p.id !== 'string') return { ok: false, error: 'invalid' }
  return {
    ok: true,
    file: {
      app: 'propario',
      kind: f.kind === 'project' ? 'project' : 'full',
      schemaVersion: f.schemaVersion,
      exportedAt: String(f.exportedAt ?? ''),
      projects: f.projects.map(normalizeProject),
      products: f.products.map(normalizeProduct),
      properties: Array.isArray(f.properties) ? f.properties : [],
      requirements: Array.isArray(f.requirements) ? f.requirements : [],
      settings: f.settings,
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
      const copy = remapBundle(b, { name: await nameFor(b.project.name) })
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

/**
 * Adds the backup's comparisons, then deletes those this person owned before. The old ones go only
 * once all of the file is there, every picture and entry included; `oldKept` says that they may
 * still be there.
 */
export async function restoreReplace(file: BackupFile): Promise<Restored & { oldKept: boolean }> {
  const old = Object.entries(await rolesOf()).flatMap(([id, role]) => (role === 'owner' ? [id] : []))
  const restored = await addAll(file, (name) => name)
  const known = new Set(file.projects.map((p) => p.id))
  // An empty file replaces nothing.
  const complete =
    restored.added.length > 0 && !restored.lostPictures && [...file.products, ...file.properties, ...file.requirements].every((r) => known.has(r.projectId))
  const gone =
    complete &&
    (await deleteProjects(old).then(
      () => true,
      () => false,
    ))
  return { ...restored, oldKept: !gone && old.length > 0 }
}

/** Adds the backup's comparisons as new copies next to existing data, pictures included; returns what it added. */
export function restoreMerge(file: BackupFile): Promise<Restored> {
  return addAll(file, (name) => uniqueProjectName(name))
}

/** Comparisons kept only in this browser by version 0.1 (before accounts). */
export async function legacyData(): Promise<BackupFile | null> {
  if (!(await Dexie.exists(LEGACY_DB_NAME))) return null
  const legacy = new AppDB(LEGACY_DB_NAME)
  try {
    const [projects, properties, products, requirements] = await Promise.all([
      legacy.projects.toArray(),
      legacy.properties.toArray(),
      legacy.products.toArray(),
      legacy.requirements.toArray(),
    ])
    if (!projects.length) return null
    return {
      app: 'propario',
      kind: 'full',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: nowIso(),
      projects: projects.map(normalizeProject),
      properties,
      products: products.map(normalizeProduct),
      requirements,
    }
  } finally {
    legacy.close()
  }
}

export async function forgetLegacyData() {
  await Dexie.delete(LEGACY_DB_NAME)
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
