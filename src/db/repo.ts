/**
 * Everything the interface changes goes through here. Each function reads the current state
 * from the cache, describes the change (create / patch / delete, see src/shared/records.ts) and
 * commits it (src/sync.ts): shown at once, taken back if the server does not accept it.
 */
import { isTournament } from '../domain/duel'
import { db, newId, nowIso, type AppDB } from './db'
import { makeProduct, makeProject, makeProperty, makeRequirement } from './factories'
import type { Offer, Product, Project, PropertyDef, Requirement, Review, Vote } from './types'
import { sanitize, withoutGuests, type Change } from '../shared/records.ts'
import { commit, pull, rolesOf, setLocalRole, waits } from '../sync'
import { rehostImages } from '../images'
import { todayIso } from '../domain/values'
import { priceFromOffers } from '../domain/offers'
import { isBudget } from '../domain/requirements'
import { makeLegoFields } from '../domain/lego'
import { planRules, type RuleDraft } from '../domain/start'
import { asReference } from '../domain/owned'
import { asMoved } from '../domain/move'
import { favoritePatch } from '../domain/verdict'
import { DIMENSION_UNIT, planFacts } from '../domain/page-import'
import { activeDecimal, activeMessages } from '../i18n/active'
import type { ProductFacts } from '../shared/product-facts.ts'

/** All records belonging to one project. Used for duplicate, export and import. */
export interface ProjectBundle {
  project: Project
  properties: PropertyDef[]
  products: Product[]
  requirements: Requirement[]
}

const patch = (kind: Change['kind'], r: { id: string; projectId?: string }, fields: Record<string, unknown>): Change => ({
  op: 'patch',
  kind,
  id: r.id,
  projectId: kind === 'projects' ? r.id : r.projectId!,
  patch: { ...fields, updatedAt: nowIso() },
})

export async function createProject(data: Partial<Project>): Promise<Project> {
  const project = makeProject(data)
  await commit([{ op: 'create', kind: 'projects', record: project }])
  await setLocalRole(project.id, 'owner')
  return project
}

export async function updateProject(id: string, fields: Partial<Project>) {
  await commit([patch('projects', { id }, fields)])
}

export async function loadBundle(projectId: string, database: AppDB = db): Promise<ProjectBundle | null> {
  const project = await database.projects.get(projectId)
  if (!project) return null
  const [properties, products, requirements] = await Promise.all([
    database.properties.where('projectId').equals(projectId).sortBy('order'),
    database.products.where('projectId').equals(projectId).sortBy('order'),
    database.requirements.where('projectId').equals(projectId).sortBy('order'),
  ])
  return { project, properties, products, requirements }
}

/**
 * The bundle with only the given products, for exporting a selection. The decision and the price
 * reference are kept only when their product is among them; rankings tolerate missing products.
 */
export function onlyProducts(b: ProjectBundle, ids: ReadonlySet<string>): ProjectBundle {
  const keep = (id: string | null | undefined) => (id && ids.has(id) ? id : null)
  return {
    ...b,
    project: { ...b.project, decisionProductId: keep(b.project.decisionProductId), priceReference: keep(b.project.priceReference) ?? '' },
    products: b.products.filter((p) => ids.has(p.id)),
  }
}

/**
 * Gives every record of a bundle a fresh id and rewires all internal references
 * (property values, conditions, manual checks, decision).
 */
export function remapBundle(b: ProjectBundle, projectPatch: Partial<Project> = {}, { keepFoundOn = false } = {}): ProjectBundle {
  // Nobody asked a guest about the copy (server/guests.ts); the server would not take their entries either.
  b = { ...b, project: withoutGuests(b.project), products: b.products.map(withoutGuests) }
  const now = nowIso()
  const projectId = newId()
  const propMap = new Map(b.properties.map((p) => [p.id, newId()]))
  const reqMap = new Map(b.requirements.map((r) => [r.id, newId()]))
  const prodMap = new Map(b.products.map((p) => [p.id, newId()]))

  const part = (x: string) => (x === 'price' ? x : propMap.get(x))
  const properties = b.properties.map((p) => {
    const [a, c] = [part(p.formula?.a ?? ''), part(p.formula?.b ?? '')]
    return { ...p, formula: p.formula && a && c ? { ...p.formula, a, b: c } : null, id: propMap.get(p.id)!, projectId, updatedAt: now }
  })
  const requirements = b.requirements.map((r) => {
    let condition = r.condition
    if (condition?.target.kind === 'property') {
      const mapped = propMap.get(condition.target.propertyId)
      condition = mapped ? { ...condition, target: { kind: 'property', propertyId: mapped } } : null
    }
    return { ...r, id: reqMap.get(r.id)!, projectId, condition, updatedAt: now }
  })
  const products = b.products.map((p) => {
    const values: Product['values'] = {}
    for (const [k, v] of Object.entries(p.values ?? {})) {
      const mapped = propMap.get(k)
      if (mapped) values[mapped] = v
    }
    const checks: Product['checks'] = {}
    for (const [k, v] of Object.entries(p.checks ?? {})) {
      // The budget is no stored requirement: its results keep their fixed names.
      const mapped = reqMap.get(k) ?? (isBudget({ id: k }) ? k : undefined)
      if (mapped) checks[mapped] = v
    }
    return { ...p, id: prodMap.get(p.id)!, projectId, values, checks, createdAt: keepFoundOn ? p.createdAt : now, updatedAt: now }
  })
  const project: Project = {
    ...b.project,
    ...projectPatch,
    id: projectId,
    decisionProductId: b.project.decisionProductId ? (prodMap.get(b.project.decisionProductId) ?? null) : null,
    priceReference: b.project.priceReference ? (prodMap.get(b.project.priceReference) ?? '') : b.project.priceReference,
    // A product missing from the bundle keeps its old id: domain/duel treats it like a deleted one.
    rankings: b.project.rankings
      ? Object.fromEntries(
          Object.entries(b.project.rankings)
            .filter(([, r]) => isTournament(r))
            .map(([who, r]) => {
              const own = (id: string) => prodMap.get(id) ?? id
              const duels = (list: [string, string][]) => list.map(([w, l]): [string, string] => [own(w), own(l)])
              const past = r.past?.map((t) => ({ until: t.until, seeds: t.seeds.map(own), results: duels(t.results), out: t.out.map(own) }))
              return [who, { seeds: r.seeds.map(own), results: duels(r.results), ...(past ? { past } : {}) }]
            }),
        )
      : b.project.rankings,
    createdAt: now,
    updatedAt: now,
  }
  return { project, properties, products, requirements }
}

/**
 * Creates a whole comparison (import, restore, duplicate), or none: when something fails on the
 * way, what is there of it is deleted again. Images are copied into it first; returns how many of
 * them could not be.
 */
export async function insertBundle(b: ProjectBundle): Promise<number> {
  try {
    // The comparison must exist on the server before images can be stored in it.
    await commit([{ op: 'create', kind: 'projects', record: sanitize('projects', b.project) }])
    await setLocalRole(b.project.id, 'owner')
    const { products, lost } = await rehostImages(b.products, b.project.id, 30_000)
    await commit([
      ...b.properties.map((record): Change => ({ op: 'create', kind: 'properties', record: sanitize('properties', record) })),
      ...products.map((record): Change => ({ op: 'create', kind: 'products', record: sanitize('products', record) })),
      ...b.requirements.map((record): Change => ({ op: 'create', kind: 'requirements', record: sanitize('requirements', record) })),
    ])
    return lost
  } catch (e) {
    await deleteProject(b.project.id).catch(() => {})
    throw e
  }
}

export async function duplicateProject(projectId: string, name: string): Promise<string | null> {
  const bundle = await loadBundle(projectId)
  if (!bundle) return null
  const copy = remapBundle(bundle, { name })
  await insertBundle(copy)
  return copy.project.id
}

/**
 * A new comparison set up like an old one, for the next purchase of the same kind: its fields,
 * requirements, budget and category, but none of its products, notes, goal or decisions.
 */
export async function startLike(projectId: string, name: string): Promise<string | null> {
  const bundle = await loadBundle(projectId)
  if (!bundle) return null
  // Cleared before the copy: remapBundle rewires decision, reference and rankings from the source.
  // Nothing is bought there yet: the first purchase should not vanish from the table by itself.
  const tableView = { ...bundle.project.tableView, hideBought: false }
  const project = { ...bundle.project, tableView, decisionProductId: null, priceReference: '', rankings: {} }
  const copy = remapBundle({ ...bundle, project, products: [] }, { name, status: 'research', description: '', notes: '', imageUrl: '' })
  await insertBundle(copy)
  return copy.project.id
}

/** Only the owner may delete a comparison; the server enforces it. */
export const deleteProject = (projectId: string) => deleteProjects([projectId])

/** Deletes them in one step, so all or none (from 500 on in several, src/sync.ts). */
export async function deleteProjects(ids: string[]) {
  await commit(ids.map((id): Change => ({ op: 'delete', kind: 'projects', id, projectId: id })))
}

async function nextOrder(table: 'products' | 'properties' | 'requirements', projectId: string) {
  const rows = await db[table].where('projectId').equals(projectId).toArray()
  return rows.reduce((m, r) => Math.max(m, r.order), -1) + 1
}

/** In their order, as every page has them: of two fields that fit a rule equally, both take the same. */
const fieldsOf = (projectId: string) => db.properties.where('projectId').equals(projectId).sortBy('order')

// ---------- products ----------

export async function addProduct(projectId: string, data: Partial<Product> = {}): Promise<Product> {
  // Whoever adds a product found it, unless someone else is named.
  const me = (await db.meta.get('me'))?.value as { name?: string } | undefined
  const product = makeProduct(projectId, { foundBy: me?.name ?? '', ...data, order: await nextOrder('products', projectId) })
  await commit([{ op: 'create', kind: 'products', record: product }])
  return product
}

/**
 * Applies a table merge (src/import/merge.ts) in one go: creates the new fields, adds the new
 * products, patches the updated ones and adds the requirements the table brings, whose checks
 * find the new fields. Values keyed by a new field's key go to that field. `leaveOut`: fields the
 * person unticked, which no requirement may bring back (src/domain/start.ts `planRules`). Returns the added products as saved.
 */
export async function mergeProducts(
  projectId: string,
  fields: { key: string; name: string; type: PropertyDef['type']; unit: string; options: string[] }[],
  adds: Product[],
  updates: { product: Product; patch: Partial<Product> }[],
  requirements: NewRequirement[] = [],
  leaveOut?: Set<string>,
): Promise<Product[]> {
  const me = (await db.meta.get('me'))?.value as { name?: string } | undefined
  const there = await fieldsOf(projectId)
  let fieldOrder = there.reduce((n, p) => Math.max(n, p.order), -1) + 1
  let order = await nextOrder('products', projectId)
  const created = fields.map(({ key, ...f }) => [key, makeProperty(projectId, { ...f, order: fieldOrder++ })] as const)
  const ids = new Map(created.map(([key, prop]) => [key, prop.id]))
  const remap = (values: Product['values'] | undefined) =>
    Object.fromEntries(Object.entries(values ?? {}).flatMap(([k, v]) => (k.startsWith('new:') ? (ids.has(k) ? [[ids.get(k)!, v]] : []) : [[k, v]])))
  const today = todayIso()
  const added = adds.map((p) => {
    const { id: _id, projectId: _p, createdAt: _c, updatedAt: _u, order: _o, ...rest } = p
    return makeProduct(projectId, {
      ...rest,
      foundBy: rest.foundBy || me?.name || '',
      priceDate: rest.price !== null ? today : '',
      values: remap(p.values),
      order: order++,
    })
  })
  await commit([
    ...created.map(([, record]) => ({ op: 'create', kind: 'properties', record }) as Change),
    ...added.map((record) => ({ op: 'create', kind: 'products', record }) as Change),
    ...updates.map(({ product, patch: fields }) => {
      const next: Partial<Product> = { ...fields }
      if ('values' in next) next.values = remap(next.values)
      if ('price' in next && next.price !== product.price) next.priceDate = next.price === null ? '' : today
      return patch('products', product, next)
    }),
    ...(await requirementChanges(projectId, requirements, [...there, ...created.map(([, record]) => record)], leaveOut)),
  ])
  return added
}

function productPatch(product: Product, fields: Partial<Product>): Change {
  // A price someone sets is a price seen today; the date says how current it is.
  if ('price' in fields && !('priceDate' in fields) && fields.price !== product.price)
    fields = { ...fields, priceDate: fields.price === null ? '' : todayIso() }
  return patch('products', product, fields)
}

export async function updateProduct(product: Product, fields: Partial<Product>) {
  await commit([productPatch(product, fields)])
}

/** A requirement's result set by hand, one step on: automatic → met → not met → automatic again. */
export async function stepCheck(product: Product, reqId: string) {
  const manual = product.checks[reqId]
  // Left out, the old result would stay: only null removes an entry (`applyPatch`).
  const next = !manual ? 'pass' : manual === 'pass' ? 'fail' : null
  await commit([patch('products', product, { checks: { [reqId]: next } })])
}

/**
 * List fields (offers, reviews) are stored as a whole. Edits of them run one after another and
 * each starts from the current record, so quick edits of several entries do not undo each other.
 */
let listQueue: Promise<unknown> = Promise.resolve()
function inQueue<T>(work: () => Promise<T>): Promise<T> {
  const run = waits(listQueue.then(work))
  listQueue = run.catch(() => {})
  return run
}
function changeList(product: Product, change: (current: Product) => Partial<Product>): Promise<void> {
  return inQueue(async () => {
    const current = (await db.products.get(product.id)) ?? product
    await updateProduct(current, change(current))
  })
}

/**
 * Fills a product's empty fields from what its shop page says (src/domain/page-import.ts) and
 * creates width/height/depth/weight fields the comparison lacks. Runs in the same queue as the
 * list edits, so several products loading at once create each field only once.
 * Returns what was filled: product field keys and field names.
 */
export function takeFacts(product: Product, facts: ProductFacts, opts: { refreshPrice?: boolean; newOptions?: boolean } = {}): Promise<string[]> {
  return inQueue(async () => {
    let p = (await db.products.get(product.id)) ?? product
    let properties = await db.properties.where('projectId').equals(p.projectId).sortBy('order')
    let plan = planFacts(p, facts, properties, opts)
    if (Object.keys(plan.options).length) {
      // A field's choices are saved as a whole list: start from the newest one, as another device may have added to it.
      await pull().catch(() => {})
      p = (await db.products.get(product.id)) ?? p
      properties = await db.properties.where('projectId').equals(p.projectId).sortBy('order')
      plan = planFacts(p, facts, properties, opts)
    }
    const values = { ...(plan.patch.values ?? {}) }
    const names = activeMessages().pageImport
    for (const c of plan.create) {
      const prop = await addProperty(p.projectId, { name: names[c.dimension], type: 'number', unit: DIMENSION_UNIT[c.dimension] })
      values[prop.id] = c.value
      plan.filled.push(prop.name)
    }
    const fields = { ...plan.patch, ...(Object.keys(values).length ? { values } : {}) }
    // A new choice and the value that needs it are saved together, or neither is.
    const choices = properties.filter((x) => plan.options[x.id]).map((x) => patch('properties', x, { options: [...x.options, plan.options[x.id]] }))
    if (Object.keys(fields).length) await commit([...choices, productPatch(p, fields)])
    return plan.filled
  })
}

/** Adds the LEGO fields the comparison lacks (src/domain/lego.ts), in the same queue, so each comes once. */
export function addLegoFields(projectId: string): Promise<void> {
  return inQueue(async () => {
    const properties = await db.properties.where('projectId').equals(projectId).toArray()
    const order = await nextOrder('properties', projectId)
    const made = makeLegoFields(projectId, properties, activeMessages().lego.field)
    if (made.length) await commit(made.map((p, i): Change => ({ op: 'create', kind: 'properties', record: { ...p, order: order + i } })))
  })
}

/** Changes a product's offers; the cheapest one becomes its price (see src/domain/offers.ts). */
export function changeOffers(product: Product, fn: (offers: Offer[]) => Offer[]) {
  return changeList(product, (p) => {
    const offers = fn(p.offers ?? [])
    return { offers, ...priceFromOffers(offers) }
  })
}

export function changeReviews(product: Product, fn: (reviews: Review[]) => Review[]) {
  return changeList(product, (p) => ({ reviews: fn(p.reviews ?? []) }))
}

/** The purchase is stored as a whole too: each edit of a field in it starts from the current one. */
export function changePurchase(product: Product, fn: (purchase: Product['purchase']) => Product['purchase']) {
  return changeList(product, (p) => ({ purchase: fn(p.purchase) }))
}

/** Changes one custom value only, so two people editing different fields of a product do not collide. */
export async function setProductValue(product: Product, propertyId: string, value: Product['values'][string]) {
  await commit([patch('products', product, { values: { [propertyId]: value === '' ? null : value } })])
}

/**
 * Adds things you already have – bought in other comparisons – to this one as references
 * (src/domain/owned.ts). Their pictures are copied into this comparison first.
 */
export async function addOwned(projectId: string, sources: Product[]): Promise<Product[]> {
  const targetFields = await db.properties.where('projectId').equals(projectId).toArray()
  const me = (await db.meta.get('me'))?.value as { name?: string } | undefined
  let order = await nextOrder('products', projectId)
  const made: Product[] = []
  for (const src of sources) {
    const fields = await db.properties.where('projectId').equals(src.projectId).toArray()
    made.push(makeProduct(projectId, { foundBy: me?.name ?? '', ...asReference(src, fields, targetFields), order: order++ }))
  }
  const { products } = await rehostImages(made, projectId)
  await commit(products.map((record): Change => ({ op: 'create', kind: 'products', record: sanitize('products', record) })))
  return products
}

/** A move that would lose pictures does not happen. */
export class MoveError extends Error {}

/**
 * Moves products into another comparison (src/domain/move.ts): created there first, with their
 * pictures copied over, and only then deleted here – a move that fails halfway leaves a copy,
 * never nothing. The server checks that the person may change both comparisons.
 */
export async function moveProducts(sources: Product[], targetId: string): Promise<Product[]> {
  if (!sources.length) return []
  // As stored: what is shown carries calculated values too.
  sources = await Promise.all(sources.map(async (p) => (await db.products.get(p.id)) ?? p))
  const targetFields = await db.properties.where('projectId').equals(targetId).toArray()
  let order = await nextOrder('products', targetId)
  const made: Product[] = []
  for (const src of sources) {
    const fields = await db.properties.where('projectId').equals(src.projectId).toArray()
    made.push(makeProduct(targetId, { ...asMoved(src, fields, targetFields), order: order++ }))
  }
  const { products, lost } = await rehostImages(made, targetId)
  if (lost) throw new MoveError('pictures')
  await commit(products.map((record): Change => ({ op: 'create', kind: 'products', record: sanitize('products', record) })))
  const changes: Change[] = []
  const projects = new Map<string, Project | undefined>()
  for (const src of sources) {
    if (!projects.has(src.projectId)) projects.set(src.projectId, await db.projects.get(src.projectId))
    changes.push({ op: 'delete', kind: 'products', id: src.id, projectId: src.projectId })
  }
  for (const project of projects.values()) {
    const gone = (id: string | null | undefined) => !!id && sources.some((s) => s.id === id)
    if (!project) continue
    const fields: Partial<Project> = {}
    if (gone(project.decisionProductId)) fields.decisionProductId = null
    if (gone(project.priceReference)) fields.priceReference = ''
    if (Object.keys(fields).length) changes.push(patch('projects', project, fields))
  }
  await commit(changes)
  return products
}

export async function duplicateProduct(product: Product): Promise<Product> {
  // As stored: what is shown carries calculated values too.
  const { id: _id, createdAt: _c, updatedAt: _u, order: _o, ...rest } = (await db.products.get(product.id)) ?? product
  return addProduct(product.projectId, { ...rest, purchase: makeProduct(product.projectId).purchase })
}

export async function deleteProduct(product: Product) {
  const project = await db.projects.get(product.projectId)
  const changes: Change[] = [{ op: 'delete', kind: 'products', id: product.id, projectId: product.projectId }]
  if (project?.decisionProductId === product.id) changes.push(patch('projects', project, { decisionProductId: null }))
  await commit(changes)
}

/** Marks (or clears) the final decision and moves the project status forward when appropriate. */
export async function setDecision(project: Project, productId: string | null) {
  const status =
    productId && (project.status === 'research' || project.status === 'comparing')
      ? 'decided'
      : !productId && project.status === 'decided'
        ? 'comparing'
        : project.status
  await updateProject(project.id, { decisionProductId: productId, status })
}

// ---------- properties ----------

export async function addProperty(projectId: string, data: Partial<PropertyDef>): Promise<PropertyDef> {
  const prop = makeProperty(projectId, { ...data, order: await nextOrder('properties', projectId) })
  await commit([{ op: 'create', kind: 'properties', record: prop }])
  return prop
}

export async function updateProperty(prop: PropertyDef, fields: Partial<PropertyDef>) {
  // Only numbers are calculated or calculated with: another type ends its own calculation and those using it.
  const ends = fields.type !== undefined && fields.type !== 'number'
  const using = ends ? (await db.properties.where('projectId').equals(prop.projectId).toArray()).filter((x) => usesPart(x, prop.id)) : []
  await commit([
    patch('properties', prop, ends && prop.formula ? { ...fields, formula: null } : fields),
    ...using.map((x) => patch('properties', x, { formula: null })),
  ])
}

const usesPart = (x: PropertyDef, id: string) => x.formula?.a === id || x.formula?.b === id

/** Removes a property, its values on all products, and the conditions and calculations that refer to it. */
export async function deleteProperty(prop: PropertyDef) {
  const [products, properties, requirements] = await Promise.all([
    db.products.where('projectId').equals(prop.projectId).toArray(),
    db.properties.where('projectId').equals(prop.projectId).toArray(),
    db.requirements.where('projectId').equals(prop.projectId).toArray(),
  ])
  await commit([
    ...products.filter((p) => prop.id in (p.values ?? {})).map((p) => patch('products', p, { values: { [prop.id]: null } })),
    ...properties.filter((x) => usesPart(x, prop.id)).map((x) => patch('properties', x, { formula: null })),
    ...requirements
      .filter((r) => r.condition?.target.kind === 'property' && r.condition.target.propertyId === prop.id)
      .map((r) => patch('requirements', r, { condition: null })),
    { op: 'delete', kind: 'properties', id: prop.id, projectId: prop.projectId },
  ])
}

export async function reorder<T extends { id: string; order: number; projectId: string }>(table: 'properties' | 'requirements' | 'products', items: T[]) {
  await commit(
    items.flatMap((item, i) => (item.order === i ? [] : [{ op: 'patch', kind: table, id: item.id, projectId: item.projectId, patch: { order: i } } as Change])),
  )
}

// ---------- requirements ----------

export async function addRequirement(projectId: string, data: Partial<Requirement>): Promise<Requirement> {
  const req = makeRequirement(projectId, { ...data, order: await nextOrder('requirements', projectId) })
  await commit([{ op: 'create', kind: 'requirements', record: req }])
  return req
}

/** Requirements as typed or read from a table; each gets its automatic check where its rule or words give one. */
export type NewRequirement = RuleDraft & Pick<Requirement, 'priority'> & Partial<Pick<Requirement, 'description' | 'category'>>

/** The changes that add requirements with the fields their checks need, as src/domain/start.ts `planRules` plans them. */
async function requirementChanges(projectId: string, drafts: NewRequirement[], properties: PropertyDef[], leaveOut?: Set<string>): Promise<Change[]> {
  const { conditions, fields } = planRules(drafts, properties, { leaveOut, projectId, decimal: activeDecimal() })
  const fieldOrder = properties.reduce((n, p) => Math.max(n, p.order), -1) + 1
  const order = await nextOrder('requirements', projectId)
  return [
    ...fields.filter((f) => !f.left).map(({ record }, i): Change => ({ op: 'create', kind: 'properties', record: { ...record, order: fieldOrder + i } })),
    ...drafts.map(({ label, priority, description = '', category = '' }, i): Change => ({
      op: 'create',
      kind: 'requirements',
      record: makeRequirement(projectId, { label, priority, description, category, condition: conditions[i], order: order + i }),
    })),
  ]
}

export async function addRequirementsWithRules(projectId: string, drafts: NewRequirement[]): Promise<void> {
  await commit(await requirementChanges(projectId, drafts, await fieldsOf(projectId)))
}

export async function updateRequirement(req: Requirement, fields: Partial<Requirement>) {
  await commit([patch('requirements', req, fields)])
}

export async function deleteRequirement(req: Requirement) {
  const products = await db.products.where('projectId').equals(req.projectId).toArray()
  await commit([
    ...products.filter((p) => req.id in (p.checks ?? {})).map((p) => patch('products', p, { checks: { [req.id]: null } })),
    { op: 'delete', kind: 'requirements', id: req.id, projectId: req.projectId },
  ])
}

/** Unique project name: "Name", "Name (2)", ... */
export async function uniqueProjectName(name: string, database: AppDB = db): Promise<string> {
  const names = new Set((await database.projects.toArray()).map((p) => p.name))
  if (!names.has(name)) return name
  let i = 2
  while (names.has(`${name} (${i})`)) i++
  return `${name} (${i})`
}

/** Whether one only views this comparison: then one judges for oneself and changes nothing shared. */
const viewing = async (projectId: string) => (await rolesOf())[projectId] === 'viewer'

/**
 * One person's verdict (null takes it back); only one's own vote merges. Giving one marks a
 * product not looked at yet as checked, unless one only views the comparison.
 */
export async function setVote(product: Product, userId: string, vote: Vote | null) {
  const fields: Partial<Product> = { votes: { [userId]: vote } as Product['votes'] }
  if (vote && product.candidate === 'open' && !(await viewing(product.projectId))) fields.candidate = 'checked'
  await commit([patch('products', product, fields)])
}

/** One person's star; a viewer sets only that, never the shared status that may come with it. */
export async function setFavorite(product: Product, userId: string, on: boolean) {
  const fields = (await viewing(product.projectId)) ? { favorites: { [userId]: on } } : favoritePatch(product, userId, on)
  await commit([patch('products', product, fields)])
}
