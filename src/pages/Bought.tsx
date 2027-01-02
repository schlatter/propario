import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { db } from '../db/db'
import { downloadBlob, fileStamp, safeFileName } from '../db/backup'
import type { Product, Project } from '../db/types'
import { displayName } from '../domain/display'
import { canGoBack, withoutEarlyDates } from '../domain/purchase'
import { daysSince, decimalOf } from '../domain/values'
import { boughtForAi, boughtTable } from '../export/bought'
import { homeboxCsv } from '../export/homebox'
import type { ExportFormat } from '../hooks'
import { useI18n } from '../i18n'
import { productImage } from '../images'
import { AskAi } from '../ui/AskAi'
import { ExportChoice } from '../ui/ExportChoice'
import { Glyph } from '../ui/Glyph'
import { InfoTip } from '../ui/InfoTip'
import { Menu } from '../ui/Menu'
import { Thumb } from '../ui/Thumb'
import { PageHeading } from '../ui/PageHeading'

/** A list of purchases is no comparison to import again: spreadsheets only. */
const FORMATS: ExportFormat[] = ['xlsx', 'ods', 'csv']

/**
 * Everything bought or ordered, across the comparisons this person may see: what, when, for how
 * much, where, and until when it can go back or is covered. One row each, so a phone shows a
 * dozen. Retired things leave the list unless asked for; in their comparisons they stay as a
 * reference. Nothing new is stored for this page.
 */
export function BoughtPage() {
  const { m } = useI18n()
  // A comparison's bar links here with its own name as the search, after the # so that no server sees it.
  const { hash } = useLocation()
  const [query, setQuery] = useState('')
  useEffect(() => setQuery(new URLSearchParams(hash.slice(1)).get('q') ?? ''), [hash])
  const [retired, setRetired] = useState(false)
  const data = useLiveQuery(async () => {
    const [products, projects] = await Promise.all([
      db.products.toArray().then((all) => all.filter((p) => p.purchase.status !== 'none')),
      db.projects.toArray(),
    ])
    const byId = new Map(projects.map((p) => [p.id, p]))
    return products.flatMap((product) => {
      const project = byId.get(product.projectId)
      return project ? [{ product: { ...product, purchase: withoutEarlyDates(product.purchase) }, project }] : []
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
  const homebox = data.filter(({ product: p }) => p.purchase.status === 'purchased')

  const exportHomebox = () =>
    downloadBlob(new Blob([homeboxCsv(homebox, m, location.origin)], { type: 'text/csv;charset=utf-8' }), `propario-homebox-${fileStamp()}.csv`)
  // The table as it is shown: searched, with or without the retired ones.
  const exportTable = async (format: ExportFormat) => {
    const { rowsToWorkbook, workbookToBlob } = await import('../export/xlsx')
    const wb = rowsToWorkbook(boughtTable(items, m), m.bought.title)
    downloadBlob(workbookToBlob(wb, format as 'xlsx' | 'ods' | 'csv', decimalOf(m.locale)), `propario-${safeFileName(m.bought.title)}-${fileStamp()}.${format}`)
  }

  return (
    <main style={{ maxWidth: 1100 }}>
      <div className="page-head">
        <PageHeading title={m.bought.title} />
        <span className="count">{items.length}</span>
        <InfoTip text={m.bought.info} />
        <span className="spacer" />
        {data.length > 0 && (
          <Menu label={m.common.more} trigger={<Glyph name="more" />}>
            {(close) => (
              <>
                <ExportChoice close={close} formats={FORMATS} run={exportTable} />
                <button
                  title={m.bought.homeboxHint}
                  disabled={!homebox.length}
                  onClick={() => {
                    close()
                    exportHomebox()
                  }}
                >
                  <Glyph name="download" /> {m.bought.homebox}
                </button>
              </>
            )}
          </Menu>
        )}
      </div>

      {data.length === 0 ? (
        <p className="empty">{m.bought.empty}</p>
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
            <div className="list-wrap">
              <table className="list-table bought-table">
                <thead>
                  <tr>
                    <th className="col-name">{m.field.product}</th>
                    <th>{m.field.purchaseDate}</th>
                    <th className="num">{m.field.price}</th>
                    <th>{m.field.purchaseRetailer}</th>
                    <th>{m.field.returnUntil}</th>
                    <th>{m.field.warrantyUntil}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map(({ product, project }) => (
                    <BoughtRow key={product.id} product={product} project={project} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {data.length > 0 && <AskAi hint={m.bought.askHint} handover={(question) => boughtForAi(items, m, question)} />}
    </main>
  )
}

function BoughtRow({ product: p, project }: { product: Product; project: Project }) {
  const { m, fmt } = useI18n()
  const navigate = useNavigate()
  const href = `/p/${project.id}?product=${p.id}`
  const name = displayName(p, m)
  /** Still running: today or later. */
  const runs = (day?: string) => !!day && (daysSince(day) ?? 1) <= 0
  const day = (d?: string) => (d ? fmt.date(d) : m.common.none)
  const state = p.purchase.retiredOn ? m.purchase.retired : p.purchase.status === 'ordered' ? m.purchase.ordered : ''
  const warranty = p.purchase.warrantyUntil
  return (
    <tr className={p.purchase.retiredOn ? 'is-retired' : p.purchase.status === 'ordered' ? 'is-ordered' : undefined}>
      <td className="col-name">
        <div className="list-cell">
          <Thumb src={productImage(p)} alt={name} onClick={() => navigate(href)} label={`${m.project.details}: ${name}`} />
          <span className="list-main">
            <Link to={href} className="list-name">
              {name}
            </Link>
            <span className="muted small">
              {state && (
                <span className="bought-tag" title={p.purchase.retiredOn ? `${m.purchase.retired} ${fmt.date(p.purchase.retiredOn)}` : undefined}>
                  {state}
                </span>
              )}
              <Link to={`/p/${project.id}`}>{project.name}</Link>
            </span>
          </span>
        </div>
      </td>
      <td title={p.purchase.receivedOn ? `${m.field.receivedOn} ${fmt.date(p.purchase.receivedOn)}` : undefined}>{day(p.purchase.date)}</td>
      <td className="num">{p.purchase.price !== null ? fmt.money(p.purchase.price) : m.common.none}</td>
      <td>{p.purchase.retailer || m.common.none}</td>
      <td>
        {canGoBack(p) ? (
          <span className="card-return">
            <span className="warn-dot" aria-hidden="true" />
            {fmt.date(p.purchase.returnUntil!)}
          </span>
        ) : (
          <span className="muted">{day(p.purchase.returnUntil)}</span>
        )}
      </td>
      <td className={warranty && !runs(warranty) ? 'muted' : undefined}>{day(warranty)}</td>
    </tr>
  )
}
