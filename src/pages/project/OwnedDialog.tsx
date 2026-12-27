import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../../db/db'
import { addOwned } from '../../db/repo'
import { displayName } from '../../domain/display'
import { useI18n } from '../../i18n'
import { productImage } from '../../images'
import { Modal, useToast } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import type { ProjectData } from './useProjectData'

/**
 * "What you have": things bought in other comparisons, to add here as references – the old one
 * next to the candidates for its successor. Each is copied once (src/domain/owned.ts).
 */
export function OwnedDialog({ data, open, onClose }: { data: ProjectData; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} labelledBy="owned-title">
      {open && <OwnedForm data={data} onClose={onClose} />}
    </Modal>
  )
}

function OwnedForm({ data, onClose }: { data: ProjectData; onClose: () => void }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const here = data.project.id
  const already = new Set(data.products.map((p) => p.ownedFrom).filter(Boolean))
  const items = useLiveQuery(async () => {
    const [products, projects] = await Promise.all([
      db.products.toArray().then((all) => all.filter((p) => p.projectId !== here && p.purchase.status === 'purchased')),
      db.projects.toArray(),
    ])
    const names = new Map(projects.map((p) => [p.id, p.name]))
    return products
      .filter((p) => names.has(p.projectId))
      .map((product) => ({ product, comparison: names.get(product.projectId)! }))
      .sort((a, b) => (b.product.purchase.date || '').localeCompare(a.product.purchase.date || ''))
  }, [here])

  const q = query.trim().toLowerCase()
  const shown = (items ?? []).filter(
    ({ product, comparison }) => !already.has(product.id) && (!q || `${displayName(product, m)} ${comparison}`.toLowerCase().includes(q)),
  )

  const add = async () => {
    setBusy(true)
    try {
      const picked = shown.filter(({ product }) => chosen.has(product.id)).map(({ product }) => product)
      await addOwned(here, picked)
      toast(m.owned.added(picked.length))
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog owned-dialog">
      <h2 id="owned-title">{m.owned.title}</h2>
      <p className="muted small">{m.owned.hint}</p>
      {items && items.length === 0 ? (
        <p>{m.owned.none}</p>
      ) : (
        <>
          <label className="search">
            <Glyph name="search" />
            <span className="sr-only">{m.common.search}</span>
            <input className="input" type="search" placeholder={m.bought.search} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {items && shown.length === 0 && <p className="muted small">{m.project.noMatch}</p>}
          <fieldset className="owned-list">
            <legend className="sr-only">{m.owned.title}</legend>
            {shown.map(({ product: p, comparison }) => {
              const src = productImage(p)
              return (
                <label key={p.id} className="check owned-item">
                  <input
                    type="checkbox"
                    checked={chosen.has(p.id)}
                    onChange={(e) => {
                      const next = new Set(chosen)
                      if (e.target.checked) next.add(p.id)
                      else next.delete(p.id)
                      setChosen(next)
                    }}
                  />
                  {src ? <img src={src} alt="" className="owned-pic" /> : <span className="owned-pic" aria-hidden="true" />}
                  <span className="owned-text">
                    <b>{displayName(p, m)}</b>
                    <span className="muted small">
                      {[comparison, p.purchase.date && fmt.date(p.purchase.date), p.purchase.retiredOn && m.purchase.retired].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </label>
              )
            })}
          </fieldset>
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {m.common.cancel}
        </button>
        <button type="button" className="btn primary" disabled={busy || chosen.size === 0} onClick={() => void add()}>
          <Glyph name="plus" /> {m.owned.add(chosen.size)}
        </button>
      </div>
    </div>
  )
}
