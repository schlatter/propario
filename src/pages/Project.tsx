import { OwnedDialog } from './project/OwnedDialog'
import { inUse } from '../domain/purchase'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { deleteProject, duplicateProject, uniqueProjectName, updateProject } from '../db/repo'
import type { ProjectStatus, TableView } from '../db/types'
import { productName } from '../domain/display'
import { exportComparison } from '../hooks'
import { useI18n } from '../i18n'
import { CanEdit } from '../ui/canEdit'
import { useConfirm, useToast } from '../ui/Dialog'
import { Glyph } from '../ui/Glyph'
import { CommitInput } from '../ui/inputs'
import { ExportChoice } from '../ui/ExportChoice'
import { Menu } from '../ui/Menu'
import { FieldsTab } from './project/FieldsTab'
import { NotesTab } from './project/NotesTab'
import { ProductDrawer } from './project/ProductDrawer'
import { ProductTable } from './project/ProductTable'
import { comparedIn, forgetCompared } from './project/compared'
import { RequirementsTab } from './project/RequirementsTab'
import { useProjectData } from './project/useProjectData'
import { useLoadImages } from './project/useLoadImages'
import { FindAndAsk } from './project/FindAndAsk'
import { StartCard, useDropIfUntouched, useStartCard } from './project/StartCard'
import { ShareDialog } from './project/ShareDialog'
import { ProjectDialog, useStartLike } from './Home'
import { InTopbar } from '../ui/Topbar'
import { rolesOf } from '../sync'
import { isDemo } from '../demo'
import { useSession } from '../session'
import { startOrder } from '../domain/duel'
import { PageHeading } from '../ui/PageHeading'

/** How many bought products the bar above the table names; the rest is in the list of what was bought. */
const BOUGHT_SHOWN = 3

const STAGES: ProjectStatus[] = ['research', 'comparing', 'decided', 'purchased', 'archived']
type Tab = 'products' | 'requirements' | 'fields' | 'notes'

/** Anew for each comparison: what was selected in one is not in its copy. */
export function ProjectPage() {
  const { id } = useParams()
  return <ProjectView key={id} id={id} />
}

function ProjectView({ id }: { id: string | undefined }) {
  const data = useProjectData(id)
  const { m, fmt } = useI18n()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'products'
  const openProductId = params.get('product')
  /** The table's rows as shown, for stepping through products in the details. */
  /** The rows the table shows (filtered and sorted); null until the table has said. */
  const [order, setOrder] = useState<string[] | null>(null)
  const confirm = useConfirm()
  const toast = useToast()
  const navigate = useNavigate()
  const session = useSession()
  const meId = session.state.status === 'signed-in' ? session.state.user.id : ''
  const [selection, setSelection] = useState(() => new Set(comparedIn(meId, id ?? '')))
  useEffect(() => forgetCompared(meId, id ?? ''), [meId, id])
  /** A viewer's own look of the table, by comparison: kept while switching tabs. */
  const [ownViews, setOwnViews] = useState<Record<string, Partial<TableView>>>({})
  const [ownedOpen, setOwnedOpen] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [editing, setEditing] = useState(false)
  const role = useLiveQuery(async () => (await rolesOf())[id ?? ''], [id])
  const canEdit = role !== 'viewer'
  const images = useLoadImages(data?.products ?? [])
  const like = useStartLike()

  const start = useStartCard(data, canEdit)
  /** Set when this comparison was just made by "New comparison": its first name. */
  const firstName = (useLocation().state as { firstName?: string } | null)?.firstName
  const pristine = useDropIfUntouched(data, firstName)

  if (data === undefined) return <main aria-busy="true" />
  if (data === null)
    return (
      <main>
        <div className="empty">
          <p>{m.common.notFound}</p>
          <Link className="btn" to="/" style={{ marginTop: 12 }}>
            <Glyph name="chevronLeft" /> {m.common.back}
          </Link>
        </div>
      </main>
    )

  const { project, products } = data
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: key === 'product' ? false : true })
  }
  const decision = project.decisionProductId ? products.find((p) => p.id === project.decisionProductId) : undefined
  // Everything bought here and still in use, the newest purchase first: a tripod and its spare, or several Lego sets.
  const bought = products.filter(inUse).sort((a, b) => (b.purchase.date || '').localeCompare(a.purchase.date || ''))
  const stageIndex = STAGES.indexOf(project.status)
  // One main action that follows where one is: swipe while products wait for one's verdict, then
  // duel. Duels need two products someone starred or everyone likes; before that, none is offered.
  // Viewers judge too: their verdicts, stars and rankings are their own (server/store.ts).
  const judge = products.length > 0
  const duelReady = judge && startOrder(products, meId).length >= 2
  const toSwipe = judge && products.some((p) => p.candidate !== 'excluded' && !p.votes?.[meId])
  const main: 'swipe' | 'duel' | null = !judge ? null : duelReady && !toSwipe ? 'duel' : 'swipe'
  const other: 'swipe' | 'duel' | null = main === 'swipe' && duelReady ? 'duel' : main === 'duel' ? 'swipe' : null
  const modeLink = (mode: 'swipe' | 'duel') => (mode === 'swipe' ? `/p/${project.id}/swipe` : `/p/${project.id}/compare?mode=duel`)

  return (
    <CanEdit value={canEdit}>
      <main className="wide project-page">
        <InTopbar>
          <div className="topbar-title">
            <span className="topbar-sep" aria-hidden="true">
              /
            </span>
            <PageHeading className="sr-only" title={project.name} />
            {/* The stage as a coloured dot before the name; its menu names the stages. */}
            {!canEdit ? (
              <span className="stage-trigger static" role="img" aria-label={`${m.project.stage}: ${m.status[project.status]}`} title={m.status[project.status]}>
                <span className="stage-dot" data-status={project.status} aria-hidden="true" />
              </span>
            ) : (
              <Menu
                label={`${m.project.stage}: ${m.status[project.status]}`}
                className="stage-trigger"
                trigger={<span className="stage-dot" data-status={project.status} aria-hidden="true" />}
              >
                {(close) =>
                  STAGES.map((st, i) => (
                    <button
                      key={st}
                      aria-pressed={project.status === st}
                      className={`stage-option${i < stageIndex && project.status !== 'archived' ? ' done' : ''}`}
                      onClick={() => {
                        close()
                        void updateProject(project.id, { status: st })
                      }}
                    >
                      <span className="stage-dot" data-status={st} aria-hidden="true" />
                      {m.status[st]}
                      {project.status === st && <Glyph name="check" />}
                    </button>
                  ))
                }
              </Menu>
            )}
            <CommitInput
              saves={`${project.id}.name`}
              className="title-input"
              aria-label={m.field.name}
              value={project.name}
              size={Math.max(6, project.name.length + 1)}
              onCommit={(v) => v.trim() && updateProject(project.id, { name: v.trim() })}
            />
            {(canEdit || project.category) && (
              <>
                <span className="topbar-dot" aria-hidden="true">
                  ·
                </span>
                <CommitInput
                  saves={`${project.id}.category`}
                  className="cat-input"
                  aria-label={m.field.category}
                  placeholder={m.field.category}
                  value={project.category}
                  size={Math.max(8, project.category.length + 1)}
                  onCommit={(v) => updateProject(project.id, { category: v.trim() })}
                />
              </>
            )}
          </div>
          <div className="topbar-actions">
            {role === 'viewer' && <span className="role-badge">{m.share.readOnly}</span>}
            {main === 'swipe' && (
              <Link className="btn sm primary" to={modeLink('swipe')} title={m.swipe.openHint} aria-label={m.swipe.open}>
                <Glyph name="swipe" /> {m.swipe.open}
              </Link>
            )}
            {main === 'duel' && (
              <Link className="btn sm primary" to={modeLink('duel')} title={m.duel.openHint} aria-label={m.duel.open}>
                <Glyph name="duel" /> {m.duel.open}
              </Link>
            )}
            {role === 'owner' && !isDemo() && (
              <button type="button" className="btn sm" onClick={() => setSharing(true)} title={m.share.title} aria-label={m.share.title}>
                <Glyph name="share" /> <span className="hide-narrow">{m.share.title}</span>
              </button>
            )}
            <Menu label={m.common.more} trigger={<Glyph name="more" />}>
              {(close) => (
                <>
                  {other && (
                    <button
                      title={other === 'swipe' ? m.swipe.openHint : m.duel.openHint}
                      onClick={() => {
                        close()
                        navigate(modeLink(other))
                      }}
                    >
                      <Glyph name={other} /> {other === 'swipe' ? m.swipe.open : m.duel.open}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      onClick={() => {
                        close()
                        setEditing(true)
                      }}
                    >
                      <Glyph name="edit" /> {m.project.editDetails}
                    </button>
                  )}
                  <ExportChoice close={close} run={(f) => exportComparison(project.id, f, m)} />
                  {canEdit && (images.missing > 0 || images.progress) && (
                    <button
                      title={m.image.loadAllHint}
                      disabled={!!images.progress}
                      onClick={() => {
                        close()
                        void images.load()
                      }}
                    >
                      <Glyph name="image" /> {m.image.loadAll(images.missing)}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      onClick={() => {
                        close()
                        navigate(`/p/${project.id}/merge`)
                      }}
                    >
                      <Glyph name="upload" /> {m.merge.title}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      onClick={() => {
                        close()
                        setOwnedOpen(true)
                      }}
                    >
                      <Glyph name="plus" /> {m.owned.menu}
                    </button>
                  )}
                  <hr />
                  <button
                    onClick={async () => {
                      close()
                      const name = await uniqueProjectName(`${project.name} (${m.common.copySuffix})`)
                      const newId = await duplicateProject(project.id, name)
                      toast(name)
                      if (newId) navigate(`/p/${newId}`)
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
                      onClick={() => {
                        close()
                        void updateProject(project.id, { status: project.status === 'archived' ? 'comparing' : 'archived' })
                      }}
                    >
                      <Glyph name={project.status === 'archived' ? 'unarchive' : 'archive'} />{' '}
                      {project.status === 'archived' ? m.common.unarchive : m.common.archive}
                    </button>
                  )}
                  {role === 'owner' && <hr />}
                  {role === 'owner' && (
                    <button
                      className="danger"
                      onClick={async () => {
                        close()
                        const ok = await confirm({
                          title: m.project.deleteTitle(project.name),
                          text: m.home.deleteText,
                          confirmLabel: m.common.delete,
                          danger: true,
                        })
                        if (ok) {
                          await deleteProject(project.id)
                          navigate('/')
                        }
                      }}
                    >
                      <Glyph name="trash" /> {m.common.delete}
                    </button>
                  )}
                </>
              )}
            </Menu>
          </div>
        </InTopbar>

        {bought.length > 0 && (
          <div className="decision-bar purchased">
            <span className="label">
              {m.purchase.purchased}
              {bought.length > BOUGHT_SHOWN && ` (${bought.length})`}
            </span>
            <ul className="bought-list">
              {bought.slice(0, BOUGHT_SHOWN).map((p) => (
                <li key={p.id}>
                  <button className="btn ghost sm decision-name" onClick={() => setParam('product', p.id)}>
                    {productName(p, m.product.unnamed)}
                  </button>
                  <span className="muted small">
                    {[
                      p.purchase.date && m.project.purchasedOn(fmt.date(p.purchase.date)),
                      p.purchase.price !== null && fmt.money(p.purchase.price),
                      p.purchase.retailer,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
            {bought.length > BOUGHT_SHOWN && (
              <Link className="more-bought small" to={`/bought#q=${encodeURIComponent(project.name)}`}>
                {m.project.allBought}
              </Link>
            )}
          </div>
        )}
        {decision && decision.purchase.status !== 'purchased' && (
          <div className="decision-bar">
            <span className="label">{m.project.decision}</span>
            <button className="btn ghost sm decision-name" onClick={() => setParam('product', decision.id)}>
              {productName(decision, m.product.unnamed)}
            </button>
          </div>
        )}

        <div className="tabbar">
          <div className="tabs" role="tablist">
            {/* Fields appear by themselves (from requirements, shop pages, imports) or from Columns;
              their tab shows once there are some, so a new comparison starts with fewer words. */}
            {(['products', 'requirements', 'fields', 'notes'] as Tab[])
              .filter((t) => t !== 'fields' || data.properties.length > 0 || tab === 'fields')
              .map((t) => (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setParam('tab', t === 'products' ? null : t)}>
                  {m.project.tabs[t]}
                  {t === 'products' && (
                    // Filtered: how many are shown of all ("14/66"); otherwise just how many there are.
                    <span className="badge">
                      {tab === 'products' && order && order.length !== products.length ? `${order.length}/${products.length}` : products.length}
                    </span>
                  )}
                  {t === 'requirements' && <span className="badge">{data.requirements.length}</span>}
                  {t === 'fields' && <span className="badge">{data.properties.length}</span>}
                </button>
              ))}
          </div>
        </div>

        {images.progress && (
          <p className="small muted" role="status">
            {m.image.loading(images.progress.done, images.progress.total)}
          </p>
        )}

        <div role="tabpanel">
          {tab === 'products' && start.open && (
            <StartCard data={data} onOpen={(pid) => setParam('product', pid)} onClose={() => (pristine ? navigate('/') : start.close())} />
          )}
          {tab === 'products' && (products.length > 0 || !start.open) && (
            <ProductTable
              data={data}
              selection={selection}
              setSelection={setSelection}
              onOpen={(pid) => setParam('product', pid)}
              canEdit={canEdit}
              onOrder={setOrder}
              onFields={() => setParam('tab', 'fields')}
              starting={start.open}
              ownView={ownViews[project.id]}
              onOwnView={(view) => setOwnViews({ ...ownViews, [project.id]: view })}
            />
          )}
          {tab === 'requirements' && <RequirementsTab data={data} canEdit={canEdit} onOpen={(pid) => setParam('product', pid)} />}
          {tab === 'fields' && <FieldsTab data={data} />}
          {tab === 'notes' && <NotesTab project={project} />}
        </div>

        <ProductDrawer
          data={data}
          productId={openProductId}
          onClose={() => setParam('product', null)}
          order={order?.length ? order : products.map((p) => p.id)}
          onStep={(pid) => {
            // Stepping through products replaces the address: Back still closes the details.
            const next = new URLSearchParams(params)
            next.set('product', pid)
            setParams(next, { replace: true })
          }}
        />
        <OwnedDialog data={data} open={ownedOpen} onClose={() => setOwnedOpen(false)} />
        <FindAndAsk
          data={data}
          canEdit={canEdit}
          adds={canEdit && tab === 'products' && products.length > 0 && !start.open}
          onOpen={(pid) => setParam('product', pid)}
        />
        <ShareDialog projectId={project.id} open={sharing} onClose={() => setSharing(false)} />
        <ProjectDialog open={editing} project={project} categories={[]} onClose={() => setEditing(false)} />
      </main>
    </CanEdit>
  )
}
