import { useEffect, useState } from 'react'
import { db } from '../db/db'
import type { BackupFile, Project } from '../db/types'
import { useI18n } from '../i18n'

/**
 * Which comparisons of a backup to add. Ticked at first are those that are no longer there; the
 * others wait folded. The file keeps their ids; one brought back earlier has a new one, so the
 * same name counts as there, too. A file with one comparison needs no list.
 */
export function RestoreChoice({ file, busy, onAdd }: { file: BackupFile; busy: boolean; onAdd: (chosen: ReadonlySet<string>) => void }) {
  const { m } = useI18n()
  // Looked up once: the copies that arrive while adding change nothing in the list.
  const [known, setKnown] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    void db.projects.toArray().then((all) => setKnown(new Set(all.flatMap((p) => [p.id, p.name.trim()]))))
  }, [])
  const [own, setOwn] = useState<ReadonlySet<string> | null>(null)
  if (!known) return null
  const list = file.projects.length > 1
  const isThere = (p: Project) => known.has(p.id) || known.has(p.name.trim())
  const gone = file.projects.filter((p) => !isThere(p))
  const there = file.projects.filter(isThere)
  const chosen = own ?? new Set((list ? gone : file.projects).map((p) => p.id))
  const box = (p: Project) => (
    <label key={p.id} className="check owned-item">
      <input
        type="checkbox"
        checked={chosen.has(p.id)}
        onChange={(e) => {
          const next = new Set(chosen)
          if (e.target.checked) next.add(p.id)
          else next.delete(p.id)
          setOwn(next)
        }}
      />
      <span className="owned-text">
        <b>{p.name}</b>
        <span className="muted small">{m.home.productCount(file.products.filter((x) => x.projectId === p.id).length)}</span>
      </span>
    </label>
  )
  return (
    <>
      {list && (
        <fieldset className="restore-list" disabled={busy}>
          <legend className="sr-only">{m.backup.choose}</legend>
          {gone.map(box)}
          {there.length > 0 && (
            <details open={!gone.length || undefined}>
              <summary>{m.backup.stillThere(there.length)}</summary>
              {there.map(box)}
            </details>
          )}
        </fieldset>
      )}
      <button className="btn primary" disabled={busy || !chosen.size} onClick={() => onAdd(chosen)}>
        {m.backup.merge(chosen.size)}
      </button>
      <span className="muted small">{m.backup.mergeHint}</span>
    </>
  )
}
