import { inUse } from '../domain/purchase'
import { isFavorite } from '../domain/verdict'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '../db/db'
import { createProject, deleteProject, duplicateProject, startLike, updateProject, uniqueProjectName } from '../db/repo'
import { PROJECT_STATUSES, type Product, type Project, type ProjectStatus } from '../db/types'
import { exportComparison } from '../hooks'
import { ExportChoice } from '../ui/ExportChoice'
import { useI18n } from '../i18n'
import { useMe } from '../session'
import { productImage } from '../images'
import { Modal, useConfirm, useToast } from '../ui/Dialog'
import { Glyph } from '../ui/Glyph'
import { Field } from '../ui/inputs'
import { Stage } from '../ui/Marks'
import { Menu } from '../ui/Menu'
import { rolesOf } from '../sync'
import { isNew, productName } from '../domain/display'
import { openReturns } from '../domain/purchase'
import { COMPARISON_ORDERS, orderComparisons, type ComparisonOrder } from '../domain/comparison-order'
import { useStored } from '../ui/useStored'
import { PageHeading } from '../ui/PageHeading'

const VIEWS = ['cards', 'table'] as const

/**
 * "New comparison like this": the next purchase of the same kind starts with the fields,
 * requirements and budget already set, and opens on its start card for the name and the goal.
 */
export function useStartLike() {
  const { m } = useI18n()
  const navigate = useNavigate()
  return async (project: Project) => {
    const name = await uniqueProjectName(m.home.newTitle)
    const id = await startLike(project.id, name)
    if (id) navigate(`/p/${id}`, { state: { firstName: name } })
  }
}

export function HomePage() {
  const { m, locale } = useI18n()
  const projects = useLiveQuery(() => db.projects.orderBy('updatedAt').reverse().toArray(), [])
  const products = useLiveQuery(() => db.products.toArray(), [])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState<ProjectStatus | ''>('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [order, setOrder] = useStored<ComparisonOrder>('propario.homeOrder', COMPARISON_ORDERS, 'changed')
  const [view, setView] = useStored('propario.homeView', VIEWS, 'cards')
  /** The comparison whose name and category are being edited. */
  const [editing, setEditing] = useState<Project | null>(null)
  const navigate = useNavigate()
  /** A new comparison opens at once; its start card asks for the name and what it is about. */
  const startNew = async () => {
    const created = await createProject({ name: await uniqueProjectName(m.home.newTitle) })
    // Its first name goes along: left without anything in it, the comparison is removed again.
    navigate(`/p/${created.id}`, { state: { firstName: created.name } })
  }

  const byProject = useMemo(() => {
    const map = new Map<string, Product[]>()
    for (const p of products ?? []) {
      const list = map.get(p.projectId) ?? []
      list.push(p)
      map.set(p.projectId, list)
    }
    return map
  }, [products])

  const categories = useMemo(() => [...new Set((projects ?? []).map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [projects])

  const q = query.trim().toLowerCase()
  const filtered = (projects ?? [])
    .filter((p) => (status ? p.status === status : p.status !== 'archived'))
    .filter((p) => !category || p.category === category)
    .map((p) => {
      const items = byProject.get(p.id) ?? []
      if (!q) return { p, items, hits: 0 }
      const inProject = `${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)
      const hits = items.filter((i) => `${i.brand} ${i.model} ${i.retailer} ${i.comments}`.toLowerCase().includes(q)).length
      return inProject || hits ? { p, items, hits } : null
    })
    .filter((x): x is { p: Project; items: Product[]; hits: number } => x !== null)
  const visible = orderComparisons(filtered, order, locale)

  const activeFilters = (category ? 1 : 0) + (status ? 1 : 0)

  if (!projects) return <main aria-busy="true" />

  return (
    <main>
      <div className="page-head">
        <PageHeading title={m.home.title} />
        <span className="count">{projects.filter((p) => p.status !== 'archived').length}</span>
        <span className="spacer" />
        {/* Without comparisons the empty state below offers it, next to importing a table. */}
        {projects.length > 0 && (
          <button className="btn primary" onClick={() => void startNew()}>
            <Glyph name="plus" /> {m.home.newComparison}
          </button>
        )}
      </div>

      {projects.length === 0 ? (
        <div className="empty">
          <h2>{m.home.emptyTitle}</h2>
          <p>{m.home.emptyText}</p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
            <button className="btn primary" onClick={() => void startNew()}>
              <Glyph name="plus" /> {m.home.newComparison}
            </button>
            <Link className="btn" to="/import">
              {m.home.importExcel}
            </Link>
          </div>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <label className="search">
              <Glyph name="search" />
              <span className="sr-only">{m.common.search}</span>
              <input className="input" type="search" placeholder={m.home.searchPlaceholder} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {/* On a phone category and status fold behind the filter button, as in the products. */}
            <button
              type="button"
              className="btn sm filter-toggle"
              aria-expanded={filtersOpen}
              aria-controls="home-filters"
              aria-label={activeFilters ? m.filter.toggleActive(activeFilters) : m.filter.toggle}
              title={m.filter.toggle}
              onClick={() => setFiltersOpen(!filtersOpen)}
            >
              <Glyph name="filter" />
              {activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}
            </button>
            <div id="home-filters" className={`row filter-chips${filtersOpen ? ' open' : ''}`}>
              <label>
                <span className="sr-only">{m.home.category}</span>
                <select className="select" value={category} onChange={(e) => setCategory(e.target.value)} style={{ width: 'auto' }}>
                  <option value="">{m.home.allCategories}</option>
                  {categories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              {/* "All" leaves the archive out; "Archived" shows it. */}
              <div className="seg" role="group" aria-label={m.field.status}>
                <button aria-pressed={status === ''} onClick={() => setStatus('')}>
                  {m.common.all}
                </button>
                {PROJECT_STATUSES.map((s) => (
                  <button key={s} aria-pressed={status === s} onClick={() => setStatus(status === s ? '' : s)}>
                    {m.status[s]}
                  </button>
                ))}
              </div>
            </div>
            <span className="spacer" />
            <Menu label={`${m.home.sort}: ${m.home.sorts[order]}`} trigger={<Glyph name="sort" />} className="btn sm icon-only">
              {(close) =>
                COMPARISON_ORDERS.map((o) => (
                  <button
                    key={o}
                    className="choice"
                    aria-pressed={order === o}
                    onClick={() => {
                      close()
                      setOrder(o)
                    }}
                  >
                    {m.home.sorts[o]}
                    {order === o && <Glyph name="check" />}
                  </button>
                ))
              }
            </Menu>
            <button
              type="button"
              className="btn sm icon-only"
              aria-pressed={view === 'table'}
              aria-label={m.home.tableView}
              title={m.home.tableView}
              onClick={() => setView(view === 'table' ? 'cards' : 'table')}
            >
              <Glyph name="table" />
            </button>
          </div>

          {visible.length === 0 ? (
            <div className="empty">{m.home.noResults}</div>
          ) : view === 'table' ? (
            <div className="list-wrap">
              <table className="list-table home-table">
                <thead>
                  <tr>
                    <th className="col-name">{m.field.name}</th>
                    <th>{m.field.status}</th>
                    <th className="num">{m.home.products}</th>
                    <th>{m.home.pick}</th>
                    <th>{m.field.category}</th>
                    <th>{m.home.changed}</th>
                    <th>
                      <span className="sr-only">{m.common.actions}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ p, items, hits }) => (
                    <ProjectRow key={p.id} project={p} items={items} hits={hits} onEdit={() => setEditing(p)} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="cards">
              {visible.map(({ p, items, hits }) => (
                <ProjectCard key={p.id} project={p} items={items} hits={hits} onEdit={() => setEditing(p)} />
              ))}
            </div>
          )}
        </>
      )}

      {editing && <ProjectDialog open project={editing} categories={categories} onClose={() => setEditing(null)} />}
    </main>
  )
}

function pickOf(project: Project, items: Product[], meId: string) {
  const decision = project.decisionProductId ? items.find((i) => i.id === project.decisionProductId) : undefined
  const favorite = items.filter((i) => isFavorite(i, meId)).sort((a, b) => (a.favoriteRank ?? 999) - (b.favoriteRank ?? 999))[0]
  // Bought ones still in use: the decision first when it is one of them, then the newest purchase.
  const bought = items
    .filter(inUse)
    .sort((a, b) => Number(b.id === decision?.id) - Number(a.id === decision?.id) || (b.purchase.date || '').localeCompare(a.purchase.date || ''))
  return { decision, favorite, bought }
}

/** What a card and a row show of a comparison: its picture, what was chosen or bought, what needs a look. */
function useSummary(project: Project, items: Product[]) {
  const me = useMe()
  const { decision, favorite, bought } = pickOf(project, items, me.id)
  const pick = bought[0] ?? decision ?? favorite
  return {
    pick,
    bought,
    decision,
    purchased: bought.length > 0 || (!!decision && project.status === 'purchased'),
    image: productImage(pick) || productImage(favorite) || items.map(productImage).find(Boolean),
    returns: openReturns(items),
    // Found in the last days and still in the running: one tap opens the table filtered to them.
    fresh: items.filter((p) => p.candidate !== 'excluded' && isNew(p.createdAt)).length,
  }
}

/** Matches, what is new and a return still open: small marks under the name. */
function Marks({ project, hits, fresh, returnUntil }: { project: Project; hits: number; fresh: number; returnUntil?: string }) {
  const { m, fmt } = useI18n()
  return (
    <>
      {hits > 0 && <span className="card-hits">{m.home.matchesIn(hits)}</span>}
      {fresh > 0 && (
        <Link className="card-new" to={`/p/${project.id}?chips=new`}>
          {m.home.newCount(fresh)}
        </Link>
      )}
      {returnUntil && (
        <span className="card-return">
          <span className="warn-dot" aria-hidden="true" />
          {m.home.returnUntil(fmt.date(returnUntil))}
        </span>
      )}
    </>
  )
}

/** The chosen or bought product, with how many more were bought. */
function Pick({ summary }: { summary: ReturnType<typeof useSummary> }) {
  const { m } = useI18n()
  const { pick, bought, decision, purchased } = summary
  if (!pick) return <span className="muted">{m.project.noDecision}</span>
  return (
    <>
      <span className={`label${purchased ? ' purchased' : ''}`}>{purchased ? m.status.purchased : decision ? m.home.chosen : m.home.favorite}</span>
      <b title={bought.map((p) => productName(p, m.product.unnamed)).join(', ') || productName(pick, m.product.unnamed)}>
        {productName(pick, m.product.unnamed)}
      </b>
      {bought.length > 1 && (
        // Short, so the name keeps its room; the words for screen readers.
        <span className="muted small" title={m.home.moreBought(bought.length - 1)}>
          <span aria-hidden="true">+{bought.length - 1}</span>
          <span className="sr-only">{m.home.moreBought(bought.length - 1)}</span>
        </span>
      )}
    </>
  )
}

/** A compact card: when it was changed is in the table view and in the order, not here. */
function ProjectCard({ project, items, hits, onEdit }: { project: Project; items: Product[]; hits: number; onEdit: () => void }) {
  const { m } = useI18n()
  const summary = useSummary(project, items)
  const archived = project.status === 'archived'

  return (
    <article className={`card${archived ? ' archived' : ''}`}>
      <div className="card-media">
        {summary.image ? (
          <img src={summary.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <span className="monogram" aria-hidden="true">
            {project.name.slice(0, 2)}
          </span>
        )}
        <span className="count-badge">
          {items.length}
          <small>{m.home.productCount(items.length).replace(/^\d+\s*/, '')}</small>
        </span>
      </div>
      <div className="card-body">
        <Link to={`/p/${project.id}`} className="card-title">
          {project.name}
        </Link>
        <div className="card-stage">
          <Stage status={project.status} />
          {project.category && <span className="card-meta">· {project.category}</span>}
        </div>
        <Marks project={project} hits={hits} fresh={summary.fresh} returnUntil={summary.returns[0]?.until} />
        <div className="card-pick">
          <Pick summary={summary} />
        </div>
      </div>
      <div className="card-menu">
        <ProjectMenu project={project} onEdit={onEdit} />
      </div>
    </article>
  )
}

/** The same comparison as one row of the table view. */
function ProjectRow({ project, items, hits, onEdit }: { project: Project; items: Product[]; hits: number; onEdit: () => void }) {
  const { fmt } = useI18n()
  const summary = useSummary(project, items)
  return (
    <tr className={project.status === 'archived' ? 'archived' : undefined}>
      <td className="col-name">
        <div className="list-cell">
          <span className="home-thumb" aria-hidden="true">
            {summary.image ? <img src={summary.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : project.name.slice(0, 2)}
          </span>
          <span className="list-main">
            <Link to={`/p/${project.id}`} className="list-name">
              {project.name}
            </Link>
            <span className="home-marks small">
              <Marks project={project} hits={hits} fresh={summary.fresh} returnUntil={summary.returns[0]?.until} />
            </span>
          </span>
        </div>
      </td>
      <td>
        <Stage status={project.status} />
      </td>
      <td className="num">{items.length}</td>
      <td className="home-pick">
        <span className="card-pick">
          <Pick summary={summary} />
        </span>
      </td>
      <td className="muted">{project.category}</td>
      <td className="muted" title={fmt.dateTime(project.updatedAt)}>
        {fmt.relative(project.updatedAt)}
      </td>
      <td className="col-menu">
        <ProjectMenu project={project} onEdit={onEdit} />
      </td>
    </tr>
  )
}

/** A comparison's ⋯: on its card and in its row. */
function ProjectMenu({ project, onEdit }: { project: Project; onEdit: () => void }) {
  const { m } = useI18n()
  const confirm = useConfirm()
  const toast = useToast()
  const navigate = useNavigate()
  const like = useStartLike()
  const archived = project.status === 'archived'
  const role = useLiveQuery(async () => (await rolesOf())[project.id], [project.id])
  const canEdit = role !== 'viewer'
  return (
    // Floating: a card clips what leaves it (its picture has round corners), a table scrolls.
    <Menu label={`${m.common.actions}: ${project.name}`} trigger={<Glyph name="more" />} floating>
      {(close) => (
        <>
          <button onClick={() => navigate(`/p/${project.id}`)}>
            <Glyph name="open" /> {m.common.open}
          </button>
          {canEdit && (
            <button
              onClick={() => {
                close()
                onEdit()
              }}
            >
              <Glyph name="edit" /> {m.common.edit}
            </button>
          )}
          <button
            onClick={async () => {
              close()
              const name = await uniqueProjectName(`${project.name} (${m.common.copySuffix})`)
              await duplicateProject(project.id, name)
              toast(name)
            }}
          >
            <Glyph name="copy" /> {m.common.duplicate}
          </button>
          <button
            title={m.common.startLikeHint}
            onClick={() => {
              close()
              void like(project)
            }}
          >
            <Glyph name="plus" /> {m.common.startLike}
          </button>
          {canEdit && (
            <button
              onClick={async () => {
                close()
                await updateProject(project.id, { status: archived ? (project.decisionProductId ? 'decided' : 'comparing') : 'archived' })
              }}
            >
              <Glyph name={archived ? 'unarchive' : 'archive'} /> {archived ? m.common.unarchive : m.common.archive}
            </button>
          )}
          <ExportChoice close={close} run={(f) => exportComparison(project.id, f, m)} />
          {role === 'owner' && <hr />}
          {role === 'owner' && (
            <button
              className="danger"
              onClick={async () => {
                close()
                const ok = await confirm({ title: m.home.deleteTitle(project.name), text: m.home.deleteText, confirmLabel: m.common.delete, danger: true })
                if (ok) await deleteProject(project.id)
              }}
            >
              <Glyph name="trash" /> {m.common.delete}
            </button>
          )}
        </>
      )}
    </Menu>
  )
}

export function ProjectDialog({ open, project, categories, onClose }: { open: boolean; project: Project; categories: string[]; onClose: () => void }) {
  const { m } = useI18n()
  return (
    <Modal open={open} onClose={onClose} labelledBy="project-dialog-title">
      <ProjectForm key={project.id} project={project} categories={categories} onClose={onClose} m={m} />
    </Modal>
  )
}

function ProjectForm({ project, categories, onClose, m }: { project: Project; categories: string[]; onClose: () => void; m: ReturnType<typeof useI18n>['m'] }) {
  const [name, setName] = useState(project.name)
  const [category, setCategory] = useState(project.category)
  return (
    <form
      className="dialog"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!name.trim()) return
        await updateProject(project.id, { name: name.trim(), category: category.trim() })
        onClose()
      }}
    >
      <h2 id="project-dialog-title">{m.home.renameTitle}</h2>
      <Field label={m.field.name}>
        <input className="input" autoFocus required value={name} placeholder={m.home.namePlaceholder} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label={m.field.category}>
        <input className="input" list="category-list" value={category} placeholder={m.home.categoryPlaceholder} onChange={(e) => setCategory(e.target.value)} />
        <datalist id="category-list">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </Field>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {m.common.cancel}
        </button>
        <button type="submit" className="btn primary">
          {m.common.save}
        </button>
      </div>
    </form>
  )
}
