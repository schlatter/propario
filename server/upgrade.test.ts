// @vitest-environment node
/** An update must never cost anybody their data: a filled database of every older version still opens. */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { seal, sealBytes, useKey } from './crypto.ts'
import { openDatabase, schemaVersion, type DB } from './db.ts'
import { migrations } from './migrations.ts'
import { keyProblem, readImage, sync } from './store.ts'
import { makeProduct, makeProject } from '../src/db/factories.ts'
import { newId } from '../src/shared/ids.ts'

const KEY = Buffer.alloc(32, 7).toString('base64')
const OTHER = Buffer.alloc(32, 9).toString('base64')
const dir = mkdtempSync(join(tmpdir(), 'propario-upgrade-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
afterEach(() => useKey(null))

/** A database as version `schema` left it: Ada's comparison with a product and a picture, seen by Grace. */
function filled(file: string, schema: number) {
  useKey(KEY)
  const db = new DatabaseSync(file)
  for (const migration of migrations.slice(0, schema)) db.exec(migration)
  db.exec(`PRAGMA user_version = ${schema}`)
  const [ada, grace, image] = [newId(), newId(), newId()]
  const project = makeProject({ name: 'Cabinet' })
  const product = makeProduct(project.id, { model: 'Arvika', image: `/api/images/${image}` })
  const user = db.prepare('INSERT INTO users (id, name, recovery_hash, created_at) VALUES (?, ?, ?, 1)')
  user.run(ada, 'Ada', 'hash of Ada')
  user.run(grace, 'Grace', 'hash of Grace')
  db.prepare('INSERT INTO passkeys (id, user_id, public_key, counter, created_at) VALUES (?, ?, ?, 0, 1)').run('key of Ada', ada, Buffer.from('public'))
  db.prepare('INSERT INTO projects (id, owner_id) VALUES (?, ?)').run(project.id, ada)
  db.prepare("INSERT INTO members (project_id, user_id, role) VALUES (?, ?, 'viewer')").run(project.id, grace)
  db.prepare('INSERT INTO invites (id, hash, created_by, created_at, expires_at) VALUES (?, ?, ?, 1, 2)').run('invite', 'hash of it', ada)
  const record = db.prepare('INSERT INTO records (kind, id, project_id, seq, data) VALUES (?, ?, ?, 1, ?)')
  record.run('projects', project.id, project.id, seal(`record:projects:${project.id}`, JSON.stringify(project)))
  record.run('products', product.id, project.id, seal(`record:products:${product.id}`, JSON.stringify(product)))
  db.prepare('INSERT INTO images (id, project_id, type, data, created_at) VALUES (?, ?, ?, ?, 1)').run(
    image,
    project.id,
    'image/png',
    sealBytes(`image:${image}`, Buffer.from('a picture')),
  )
  db.exec('UPDATE counter SET seq = 1')
  db.close()
  /** Everything is there, for both, and readable. */
  return (now: DB) => {
    for (const [who, role] of [
      [ada, 'owner'],
      [grace, 'viewer'],
    ]) {
      const seen = sync(now, who, 0)
      expect(seen.projects).toEqual([{ id: project.id, role }])
      expect(seen.records.map((r) => r.data)).toEqual(expect.arrayContaining([project, product]))
      expect(seen.records).toHaveLength(2)
      expect(readImage(now, who, image)?.bytes.toString()).toBe('a picture')
    }
    const count = (table: string) => (now.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
    expect(['users', 'passkeys', 'invites'].map(count)).toEqual([2, 1, 1])
  }
}

describe('updates and snapshots', () => {
  it.each(migrations.map((_, i) => i + 1))('opens a filled database of schema version %i with everything in it', (schema) => {
    const file = join(dir, `v${schema}.db`)
    const check = filled(file, schema)
    const db = openDatabase(file)
    expect(schemaVersion(db)).toBe(migrations.length)
    check(db)
    db.close()
  })

  it('opens a snapshot again with its key, and only with that one', () => {
    const check = filled(join(dir, 'propario.db'), migrations.length)
    const copy = join(dir, 'snapshot.db')
    execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(import.meta.dirname, 'backup.ts'), copy], {
      env: { ...process.env, DATA_DIR: dir, DATA_KEY: KEY },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const db = openDatabase(copy)
    expect(keyProblem(db, dir, true)).toBeNull()
    check(db)
    useKey(OTHER)
    expect(keyProblem(db, dir, true)).toMatch(/DATA_KEY does not match/)
    expect(() => check(db)).toThrow()
    db.close()
  })
})
