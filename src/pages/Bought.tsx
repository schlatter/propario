import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '../db/db'
import { downloadBlob, fileStamp } from '../db/backup'
import type { Product, Project } from '../db/types'
import { displayName } from '../domain/display'
import { daysSince } from '../domain/values'
import { homeboxCsv } from '../export/homebox'
import { useI18n } from '../i18n'
import { productImage } from '../images'
import { Glyph } from '../ui/Glyph'
import { Thumb } from '../ui/Thumb'

/**
 * Everything bought or ordered, across the comparisons this person may see: what, when, for how
 * much, where, and until when it can go back or is covered. Retired things leave the list unless
 * asked for; in their comparisons they stay as a reference. Nothing new is stored for this page.
 */
export function BoughtPage() {
  const { m } = useI18n()
  const [query, setQuery] = useState('')
  const [retired, setRetired] = useState(false)
  const data = useLiveQuery(async () => {
    const [products, projects] = await Promise.all([db.products.filter((p) => p.purchase.status !== 'none').toArray(), db.projects.toArray()])
    const byId = new Map(projects.map((p) => [p.id, p]))
    return products.flatMap((product) => {
      const project = byId.get(product.projectId)
      return project ? [{ product, project }] : []
    })
  })
  if (!data) return <main aria-busy="true" />

  const q = query.trim().toLowerCase()
  const items = data
    .filter(({ product: p }) => retired || !p.purchase.retiredOn)
    .filter(({ product: p, project }) => !q || [displayName(p, m), project.name, p.purchase.retailer, p.purchase.note].some((t) => t.toLowerCase().includes(q)))
    // Ordered ones (on their way) first, then the newest purchase.
    .sort(
      (a, b) =>
        Number(b.product.purchase.status === 'ordered') - Number(a.product.purchase.status === 'ordered') ||
        (b.product.purchase.date || '').localeCompare(a.product.purchase.date || ''),
    )
  const retiredCount = data.filter(({ product: p }) => p.purchase.retiredOn).length
  const exportable = data.filter(({ product: p }) => p.purchase.status === 'purchased')

  const exportHomebox = () =>
    downloadBlob(new Blob([homeboxCsv(exportable, m, location.origin)], { type: 'text/csv;charset=utf-8' }), `propario-homebox-${fileStamp()}.csv`)

  return (
    <main style={{ maxWidth: 980 }}>
      <div className="page-head">
        <h1>{m.bought.title}</h1>
      </div>
      <p className="muted" style={{ marginBottom: 20 }}>
        {m.bought.intro}
      </p>

      {data.length === 0 ? (
        <p className="panel">{m.bought.empty}</p>
      ) : (
        <>
          <div className="toolbar">
            <label className="search">
              <Glyph name="search" />
              <span className="sr-only">{m.common.search}</span>
              <input className="input" type="search" placeholder={m.bought.search} value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {retiredCount > 0 && (
              <button type="button" className="chip toggle" aria-pressed={retired} onClick={() => setRetired(!retired)}>
                {m.bought.showRetired(retiredCount)}
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <p className="muted">{m.project.noMatch}</p>
          ) : (
            <ul className="bought-page">
              {items.map(({ product, project }) => (
                <BoughtItem key={product.id} product={product} project={project} />
              ))}
            </ul>
          )}

          <section className="panel stack">
            <h2>{m.bought.homeboxTitle}</h2>
            <p className="muted small">{m.bought.homeboxText}</p>
            <div>
              <button type="button" className="btn" disabled={!exportable.length} onClick={exportHomebox}>
                <Glyph name="download" /> {m.bought.homeboxButton}
              </button>
            </div>
          </section>
        </>
      )}
    </main>
  )
}

function BoughtItem({ product: p, project }: { product: Product; project: Project }) {
  const { m, fmt } = useI18n()
  const navigate = useNavigate()
  const href = `/p/${project.id}?product=${p.id}`
  const back = p.purchase.returnUntil && (daysSince(p.purchase.returnUntil) ?? 1) <= 0 ? p.purchase.returnUntil : ''
  const state = p.purchase.retiredOn ? m.purchase.retired : p.purchase.status === 'ordered' ? m.purchase.ordered : ''
  return (
    <li className={p.purchase.retiredOn ? 'is-retired' : p.purchase.status === 'ordered' ? 'is-ordered' : undefined}>
      <Thumb src={productImage(p)} alt={displayName(p, m)} onClick={() => navigate(href)} label={`${m.project.details}: ${displayName(p, m)}`} />
      <div className="bought-main">
        <Link to={href} className="bought-name">
          {displayName(p, m)}
        </Link>
        <span className="muted small">
          {state && <span className="bought-tag">{state}</span>}
          <Link to={`/p/${project.id}`}>{project.name}</Link>
        </span>
      </div>
      <div className="bought-facts small">
        <span>
          {[p.purchase.date && fmt.date(p.purchase.date), p.purchase.price !== null && fmt.money(p.purchase.price), p.purchase.retailer]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className="muted">
          {[
            p.purchase.receivedOn && `${m.field.receivedOn} ${fmt.date(p.purchase.receivedOn)}`,
            p.purchase.retiredOn && `${m.purchase.retired} ${fmt.date(p.purchase.retiredOn)}`,
            p.purchase.warrantyUntil && `${m.field.warrantyUntil} ${fmt.date(p.purchase.warrantyUntil)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {back && (
          <span className="card-return">
            <span className="warn-dot" aria-hidden="true" />
            {m.home.returnUntil(fmt.date(back))}
          </span>
        )}
      </div>
    </li>
  )
}
