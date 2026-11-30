import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db } from '../../db/db'
import { MoveError, moveProducts } from '../../db/repo'
import type { Product } from '../../db/types'
import { useI18n } from '../../i18n'
import { rolesOf } from '../../sync'
import { Modal, useToast } from '../../ui/Dialog'
import { InfoTip } from '../../ui/InfoTip'

/**
 * Moves products into another comparison one can change (src/domain/move.ts): choosing one moves
 * them. The most recently worked on first, archived ones last, as when sharing a link in.
 */
export function MoveDialog({ products, open, onClose, onMoved }: { products: Product[]; open: boolean; onClose: () => void; onMoved?: () => void }) {
  return (
    <Modal open={open} onClose={onClose} labelledBy="move-title">
      {open && <MoveForm products={products} onClose={onClose} onMoved={onMoved} />}
    </Modal>
  )
}

function MoveForm({ products, onClose, onMoved }: { products: Product[]; onClose: () => void; onMoved?: () => void }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const here = products[0]?.projectId
  const targets = useLiveQuery(async () => {
    const roles = await rolesOf()
    const all = await db.projects.orderBy('updatedAt').reverse().toArray()
    return all
      .filter((p) => p.id !== here && roles[p.id] && roles[p.id] !== 'viewer')
      .sort((a, b) => Number(a.status === 'archived') - Number(b.status === 'archived'))
  }, [here])

  const moveTo = async (id: string, name: string) => {
    setBusy(true)
    try {
      await moveProducts(products, id)
      toast(m.move.moved(products.length, name))
      onMoved?.()
      onClose()
    } catch (e) {
      // Lost pictures stop it before anything changes; a refused save leaves at most a copy.
      toast(e instanceof MoveError ? m.move.pictures : m.move.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog owned-dialog">
      <div className="dialog-head">
        <h2 id="move-title">{m.move.title(products.length)}</h2>
        <InfoTip text={m.move.hint} />
      </div>
      {targets === undefined ? null : targets.length === 0 ? (
        <p>{m.move.none}</p>
      ) : (
        <ul className="share-list move-list">
          {targets.map((p) => (
            <li key={p.id}>
              <button type="button" className="share-pick" disabled={busy} onClick={() => void moveTo(p.id, p.name)}>
                <span className="share-name">{p.name}</span>
                <span className="muted small">{[p.category, m.status[p.status], fmt.relative(p.updatedAt)].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          {m.common.cancel}
        </button>
      </div>
    </div>
  )
}
