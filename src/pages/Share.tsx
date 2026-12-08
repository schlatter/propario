/**
 * Where "Share → Propario" (manifest `share_target`) and the "Add to Propario" bookmark land: the
 * product goes into a comparison of your choice – no second entry when it is already there – and
 * its details open. A shared link is read by the server in the background; a page sent by the
 * bookmark was already read by your browser, so only its pictures are still copied.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { db } from '../db/db'
import { addProduct } from '../db/repo'
import { filledLabels } from '../domain/display'
import { sameLink, sharedLink, withoutTracking } from '../domain/links'
import { readSharedPage, sharedName } from '../domain/shared-page'
import { hostOf } from '../domain/values'
import { useI18n } from '../i18n'
import { ImageError, loadProductImage, takeSharedPage } from '../images'
import { rolesOf } from '../sync'
import { useToast } from '../ui/Dialog'

export function SharePage() {
  const { m, fmt } = useI18n()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { hash } = useLocation()
  const page = useMemo(() => readSharedPage(hash), [hash])
  const link = page ? withoutTracking(page.url) : sharedLink({ url: params.get('url'), text: params.get('text'), title: params.get('title') })
  const title = page ? page.facts.name : sharedName(params.get('title'))
  const price = page?.facts.price
  // Comparisons one may add to, the most recently worked on first; archived ones last.
  const projects = useLiveQuery(async () => {
    const roles = await rolesOf()
    const all = await db.projects.orderBy('updatedAt').reverse().toArray()
    return all.filter((p) => roles[p.id] && roles[p.id] !== 'viewer').sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived'))
  }, [])

  const tell = (filled: string[] | undefined) => filled?.length && toast(m.pageImport.filled(filledLabels(filled, m)))

  const addTo = async (projectId: string) => {
    if (!link) return
    const products = await db.products.where('projectId').equals(projectId).toArray()
    const existing = products.find((p) => sameLink(p.url, link))
    if (existing) {
      toast(m.shareTarget.already)
      // A page your browser read also completes an entry the server could not.
      if (page) void takeSharedPage(existing, page.facts).then(tell)
      return navigate(`/p/${projectId}?product=${existing.id}`, { replace: true })
    }
    const created = await addProduct(projectId, { url: link, retailer: hostOf(link) })
    if (page) void takeSharedPage(created, page.facts).then(tell)
    else
      void loadProductImage(created, undefined, undefined, title)
        .then((r) => tell(r.filled))
        .catch((e) => tell(e instanceof ImageError ? e.filled : undefined))
    navigate(`/p/${projectId}?product=${created.id}`, { replace: true })
  }

  if (!link)
    return (
      <main>
        <h1>{m.shareTarget.title}</h1>
        <p className="muted">{hash.startsWith('#page=') ? m.shareTarget.unreadable : m.shareTarget.noLink}</p>
        <Link className="btn" to="/">
          {m.shareTarget.back}
        </Link>
      </main>
    )

  return (
    <main>
      <h1>{m.shareTarget.title}</h1>
      <p className="share-what">
        {title && <b>{title}</b>}
        <span className="muted">{[hostOf(link), price !== undefined && fmt.money(price)].filter(Boolean).join(' · ')}</span>
      </p>
      <h2 className="share-choose">{m.shareTarget.choose}</h2>
      {projects === undefined ? null : projects.length === 0 ? (
        <p className="muted">{m.shareTarget.none}</p>
      ) : (
        <ul className="share-list">
          {projects.map((p) => (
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
