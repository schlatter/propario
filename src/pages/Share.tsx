/**
 * Where "Share → Propario" (manifest `share_target`) and the "Add to Propario" bookmark land: the
 * product goes into a comparison of your choice – no second entry when it is already there – and
 * its details open. A shared link is read by the server in the background; a page sent by the
 * bookmark was already read by your browser, so only its pictures are still copied.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { db } from '../db/db'
import { addProduct } from '../db/repo'
import type { Product } from '../db/types'
import { filledLabels, productName } from '../domain/display'
import { hasLink, sharedLink, withoutTracking } from '../domain/links'
import { readSharedPage, sharedNames } from '../domain/shared-page'
import { hostOf } from '../domain/values'
import { useI18n } from '../i18n'
import { takeSharedPage } from '../images'
import { rolesOf } from '../sync'
import { useToast } from '../ui/Dialog'
import { BookmarkSetup } from './project/PageStep'
import { addFromLink } from './project/QuickAdd'
import { PageHeading } from '../ui/PageHeading'

export function SharePage() {
  const { m, fmt } = useI18n()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { hash } = useLocation()
  const page = useMemo(() => readSharedPage(hash), [hash])
  const [renewing, setRenewing] = useState(false)
  const link = page ? withoutTracking(page.url) : sharedLink({ url: params.get('url'), text: params.get('text'), title: params.get('title') })
  const shared = sharedNames(params.get('title'), params.get('text'))
  const title = page ? page.facts.name : (shared.title ?? shared.text)
  const price = page?.facts.price
  // Comparisons one may add to, the most recently worked on first; archived ones last.
  const projects = useLiveQuery(async () => {
    const roles = await rolesOf()
    const all = await db.projects.orderBy('updatedAt').reverse().toArray()
    return all.filter((p) => roles[p.id] && roles[p.id] !== 'viewer').sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived'))
  }, [])

  // The page of products already there. Any site can open this address, so completing one still takes a tap.
  const waiting = useLiveQuery(async () => {
    if (!page || !link || !projects) return []
    const names = new Map(projects.map((p) => [p.id, p.name]))
    const all = (await db.products.toArray()).filter((p) => names.has(p.projectId) && hasLink(p, link))
    return all.map((product) => ({ product, project: names.get(product.projectId)! }))
  }, [page, link, projects])

  // A comparison that has the product is offered above, to complete it.
  const others = projects?.filter((p) => !waiting?.some((w) => w.product.projectId === p.id))

  const tell = (filled: string[]) => toast(filled.length ? m.pageImport.filled(filledLabels(filled, m)) : m.pageImport.nothing)
  const complete = (product: Product) => {
    if (page) void takeSharedPage(product, page.facts).then(tell)
    navigate(`/p/${product.projectId}?product=${product.id}`, { replace: true })
  }

  const addTo = async (projectId: string) => {
    if (!link) return
    const products = await db.products.where('projectId').equals(projectId).toArray()
    const existing = products.find((p) => hasLink(p, link))
    if (existing) {
      // A page your browser read also completes an entry the server could not.
      if (!page) toast(m.shareTarget.already)
      return complete(existing)
    }
    let id: string
    if (page) {
      const created = await addProduct(projectId, { url: link, retailer: hostOf(link) })
      void takeSharedPage(created, page.facts).then(tell)
      id = created.id
    } else id = await addFromLink(projectId, link, m, toast, { opens: true, shared })
    navigate(`/p/${projectId}?product=${id}`, { replace: true })
  }

  if (!link)
    return (
      <main>
        <PageHeading title={m.shareTarget.title} />
        <p className="muted">{hash.startsWith('#page=') ? m.shareTarget.unreadable : m.shareTarget.noLink}</p>
        <Link className="btn" to="/">
          {m.shareTarget.back}
        </Link>
      </main>
    )

  return (
    <main>
      <PageHeading title={m.shareTarget.title} />
      <p className="share-what">
        {title && <b>{title}</b>}
        <span className="muted">{[hostOf(link), price !== undefined && fmt.money(price)].filter(Boolean).join(' · ')}</span>
      </p>
      {page?.outdated && (
        <div className="share-renew">
          <p className="muted small">{m.shareTarget.outdated}</p>
          <button type="button" className="link-btn" onClick={() => setRenewing(true)}>
            {m.pageStep.setup}
          </button>
          <BookmarkSetup href={page.url} open={renewing} onClose={() => setRenewing(false)} renew />
        </div>
      )}
      {!!waiting?.length && (
        <>
          <h2 className="share-choose">{m.shareTarget.fill}</h2>
          <ul className="share-list">
            {waiting.map(({ product, project }) => (
              <li key={product.id}>
                <button type="button" className="share-pick" onClick={() => complete(product)}>
                  <span className="share-name">{productName(product, hostOf(link))}</span>
                  <span className="muted small">{project}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!(waiting?.length && !others?.length) && <h2 className="share-choose">{waiting?.length ? m.shareTarget.orChoose : m.shareTarget.choose}</h2>}
      {!projects || !others ? null : projects.length === 0 ? (
        <p className="muted">{m.shareTarget.none}</p>
      ) : (
        <ul className="share-list">
          {others.map((p) => (
            <li key={p.id}>
              <button type="button" className="share-pick" onClick={() => addTo(p.id)}>
                <span className="share-name">{p.name}</span>
                <span className="muted small">{[p.category, m.status[p.status], fmt.relative(p.updatedAt)].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Link className="btn ghost" to="/">
        {m.common.cancel}
      </Link>
    </main>
  )
}
