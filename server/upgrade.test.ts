// @vitest-environment node
/** An update must never cost anybody their data: a filled database of every older version still opens. */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { openBytes, seal, useKey } from './crypto.ts'
import { openDatabase, schemaVersion, type DB } from './db.ts'
import { migrations } from './migrations.ts'
import { keyProblem, sync } from './store.ts'
import { getAi, setAi, type AiConfig } from './ai.ts'
import { getSettings } from './users.ts'
import { makeProject, makeProperty, makeRequirement } from '../src/db/factories.ts'
import { newId } from '../src/shared/ids.ts'

const KEY = Buffer.alloc(32, 7).toString('base64')
const OTHER = Buffer.alloc(32, 9).toString('base64')
const AI = { provider: 'anthropic', model: 'a model', key: 'an invented key' } as AiConfig
const dir = mkdtempSync(join(tmpdir(), 'propario-upgrade-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
afterEach(() => useKey(null))

/** Written by version 0.2.0 with KEY: what it encrypted and the shape its product had stay readable. */
const OLD = {
  project: '00000000-0000-4000-8000-000000000001',
  product: '00000000-0000-4000-8000-0000000000a1',
  image: '00000000-0000-4000-8000-0000000000b1',
  data: 'v1.EEg5_2n8aIv6CtyGoPAhz0dtNJDyXc_rz-jW_lSnRwrvyyGLxQP5tgKgNXItrIO1_g50XaJvzOP4gar_QNBMHRzRe3hnIHWQm2Eox6qb5wGYZlhEP8YVkQqcpywISKflGwASKJnsExq504nIuT0EiRoaLUsd45z-9EVAhVKZPT6huE22Vc76NIZgCxgHo40L9wHhd-DuydAYJPxZgSjv-epvGvPd6JKQxGa8rH19o2AKphutAaMnLDj7ibb-I2Hz7za0ZLrjPtgLpqf_0J3-AJSsOlHT5U9EExqScMHcr4Rtw1av0Eu-j-lPtY-odVpKlKNaE2bvHHlOW_EfE-XxMw0_zYd0d5c3hXwcnmtbQTNhs6TZWT3K90qIx2luXBjC3tlK37-Rt1zb0M3aM_jfD2sEVg0WwFTxydQ-oBSzzgQCayAxivf5rJp10shgXCSE79Ebo790-SpTLc9qEJKgrPBnABeAgEuGYXoxEFsDgNc1tt3O180I0YuROZyzlG1V35R9wwkxwos4C2rcyHHkJVpaVyUs5uSyLlA8D4h0GP-tgefbNm4rIFAsEz2Yhcvvppc-6w0Yis-3oCx8v6M-T-c5OHeBSPfuM3q260LpoRkBdDyCKWta0ibXynO24Q0-Pp9qpiJiPwm_3mujI0Y4DB74HLRjwsgzTmYFhMVAvcOOaF03Ms-JMbCS208L5OT2gW4B401139yxVmF-SnQB0x-9G4WduYI0tRSxcEBDEqz37hFVFrIKJk6gR6KgeJoTQs5gMhAylvmegI0T-VeaxZoIzh5c0FEO_nN2fOwAIiEAkecBcod6xAxnlP3ZKVsSl33hZA1_RqnlQ6sn7kA4OjW-pwWmdmQHsKvT06zMdZGmE0P9_uUz_QfD9GByq-NJzvP_d9Y',
  picture: 'UFYx2QbNzDKy142yR4NWCgY8wtU/ilVE3ZSySoBcQSC2exyJMGr1yg==',
}

const TABLES = ['users', 'passkeys', 'sessions', 'invites', 'projects', 'members', 'records', 'images', 'tombstones', 'counter']
const rows = (db: DB) =>
  TABLES.map((table) =>
    db
      .prepare(`SELECT * FROM ${table} ORDER BY rowid`)
      .all()
      .map((row) => ({ ...row })),
  )

/** A database as version `schema` left it: Ada's comparison with one of everything, seen by Grace. */
function filled(file: string, schema: number) {
  useKey(KEY)
  const db = new DatabaseSync(file)
  for (const migration of migrations.slice(0, schema)) db.exec(migration)
  db.exec(`PRAGMA user_version = ${schema}`)
  const [ada, grace] = [newId(), newId()]
  const project = { ...makeProject({ name: 'Cabinet' }), id: OLD.project }
  const width = makeProperty(project.id, { name: 'Width' })
  const must = makeRequirement(project.id, { label: 'Fits the wall' })
  const add = (table: string, row: Record<string, string | number | Buffer>) =>
    db.prepare(`INSERT INTO ${table} (${Object.keys(row).join()}) VALUES (${Object.keys(row).map(() => '?')})`).run(...Object.values(row))
  add('users', { id: ada, name: 'Ada', is_admin: 1, recovery_hash: 'hash of Ada', settings: seal(`settings:${ada}`, '{"people":["Ada"]}'), created_at: 1 })
  add('users', { id: grace, name: 'Grace', recovery_hash: 'hash of Grace', created_at: 1 })
  add('passkeys', { id: 'key of Ada', user_id: ada, public_key: Buffer.from('public'), counter: 3, transports: 'internal', created_at: 1, last_used_at: 2 })
  add('sessions', { hash: 'hash of a session', user_id: ada, created_at: 1, seen_at: 2 })
  add('projects', { id: project.id, owner_id: ada })
  add('members', { project_id: project.id, user_id: grace, role: 'viewer' })
  add('invites', { id: 'invite', hash: 'hash of it', created_by: ada, label: 'for Alan', created_at: 1, expires_at: 9 })
  add('invites', { id: 'used', hash: 'hash of a used one', created_by: ada, created_at: 1, expires_at: 9, used_at: 2 })
  const record = (kind: string, r: { id: string }) =>
    add('records', { kind, id: r.id, project_id: project.id, seq: 1, data: seal(`record:${kind}:${r.id}`, JSON.stringify(r)) })
  record('projects', project)
  record('properties', width)
  record('requirements', must)
  add('records', { kind: 'products', id: OLD.product, project_id: project.id, seq: 1, data: OLD.data })
  add('images', { id: OLD.image, project_id: project.id, type: 'image/png', data: Buffer.from(OLD.picture, 'base64'), created_at: 1 })
  add('tombstones', { seq: 3, kind: 'products', id: newId(), project_id: project.id, deleted_at: 1 })
  db.exec('UPDATE counter SET seq = 3, pruned = 2')
  if (schema >= 2) setAi(db, ada, AI)
  if (schema >= 3) db.prepare("UPDATE invites SET project_id = ?, role = 'editor'").run(project.id)
  const before = rows(db)
  db.close()
  /** Every row is as it was, and what is encrypted is readable, for both. */
  return (now: DB) => {
    expect(rows(now)).toMatchObject(before)
    expect(getSettings(now, ada)).toMatchObject({ people: ['Ada'] })
    expect(getAi(now, ada)).toEqual(schema >= 2 ? AI : null)
    for (const [who, role] of [
      [ada, 'owner'],
      [grace, 'viewer'],
    ]) {
      const seen = sync(now, who, 0)
      expect(seen.projects).toEqual([{ id: project.id, role }])
      const records = seen.records.map((r) => r.data)
      expect(records).toHaveLength(4)
      expect(records).toEqual(expect.arrayContaining([project, width, must]))
      expect(records.find((r) => r.id === OLD.product)).toMatchObject({ model: 'Arvika', image: `/api/images/${OLD.image}`, checks: {}, links: [] })
    }
    const { data } = now.prepare('SELECT data FROM images WHERE id = ?').get(OLD.image) as { data: Uint8Array }
    expect(openBytes(`image:${OLD.image}`, Buffer.from(data)).toString()).toBe('a picture')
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
