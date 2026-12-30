/**
 * Taste below the requirements (src/domain/taste.ts): per field, what the liked products share
 * and the disliked ones do not – together, and for each person, with the fields people see
 * differently marked in amber. A lean can become a wish with its automatic check; until then it
 * checks nothing.
 */
import { useMemo, useState } from 'react'
import { addRequirement } from '../../db/repo'
import type { ConditionTarget } from '../../db/types'
import { opText } from '../../domain/requirements'
import { leanText, rowName, taste, wishFrom, type Lean, type TasteRow } from '../../domain/taste'
import { formatValue } from '../../domain/display'
import { useI18n } from '../../i18n'
import { useMe } from '../../session'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { useToast } from '../../ui/Dialog'
import { useUsers } from '../../users'
import type { ProjectData } from './useProjectData'

const targetKey = (t: ConditionTarget) => (t.kind === 'property' ? t.propertyId : t.kind)

export function TasteSection({ data, canEdit }: { data: ProjectData; canEdit: boolean }) {
  const { m, fmt } = useI18n()
  const me = useMe()
  const users = useUsers()
  const toast = useToast()
  /** The row whose wish is being added: a second tap meanwhile adds nothing. */
  const [adding, setAdding] = useState<string | null>(null)
  const t = useMemo(() => taste(data.products, data.properties, me.id), [data.products, data.properties, me.id])
  if (!t.rows.length) return null
  const several = t.people.length > 1
  const name = (id: string) => (id === me.id ? m.taste.you : (users.get(id) ?? '?'))
  /** Fields whose value a requirement already checks: their lean is not offered as a wish again. */
  const checked = new Set(data.checkable.flatMap((r) => (r.condition && r.condition.op !== 'filled' ? [targetKey(r.condition.target)] : [])))

  const addWish = async (row: TasteRow) => {
    const w = row.together && wishFrom(row.together, row.prop)
    if (!w || adding) return
    const field = rowName(row, m)
    const shown = (v: string | number | boolean) => (row.prop ? formatValue(row.prop, v, m, fmt) : typeof v === 'number' ? fmt.money(v) : String(v))
    const label =
      w.op === 'isTrue' || w.op === 'isFalse'
        ? `${field}: ${shown(w.op === 'isTrue')}`
        : w.op === 'eq'
          ? `${field}: ${shown(w.value!)}`
          : `${field} ${opText(w.op, m)} ${shown(w.value!)}`
    setAdding(row.key)
    try {
      await addRequirement(data.project.id, { label, priority: 'wish', condition: { target: row.target, op: w.op, value: w.value } })
      // On a phone the new requirement is out of sight above: say it.
      toast(m.taste.added(label))
    } finally {
      setAdding(null)
    }
  }

  return (
    <section className="stack" style={{ gap: 8 }} aria-labelledby="taste-title">
      <div className="title-row">
        <h2 id="taste-title">{m.taste.title}</h2>
        <InfoTip text={m.taste.hint} />
      </div>
      <div className="taste-wrap">
        <table className="taste-table">
          <thead>
            <tr>
              <th scope="col">{m.requirements.ruleTarget}</th>
              {/* The wish is made from the lead column, so its button stands right beside it. */}
              <th scope="col">{several ? m.taste.together : name(t.people[0])}</th>
              {canEdit && (
                <th scope="col">
                  <span className="sr-only">{m.common.actions}</span>
                </th>
              )}
              {several &&
                t.people.map((id) => (
                  <th key={id} scope="col">
                    {name(id)}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((row) => (
              <tr key={row.key} className={row.differs ? 'taste-differs' : undefined}>
                <th scope="row">
                  {rowName(row, m)}
                  {row.differs && <span className="taste-tag">{m.taste.differs}</span>}
                </th>
                <td>
                  <LeanCell lean={row.together} row={row} />
                </td>
                {canEdit && (
                  <td className="taste-action">
                    {/* Not for the price (the budget is its place), nor where people differ: that is talked about first. */}
                    {row.together && row.key !== 'price' && !row.differs && !checked.has(row.key) && wishFrom(row.together, row.prop) && (
                      <button
                        type="button"
                        className="btn sm"
                        title={m.taste.asWish}
                        aria-label={`${m.taste.asWish}: ${rowName(row, m)}`}
                        disabled={adding !== null}
                        onClick={() => void addWish(row)}
                      >
                        <Glyph name="plus" />
                        <span className="hide-narrow">{m.taste.asWish}</span>
                      </button>
                    )}
                  </td>
                )}
                {several &&
                  t.people.map((id) => (
                    <td key={id}>
                      <LeanCell lean={row.people.get(id) ?? null} row={row} />
                    </td>
                  ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** One lean as 👍 and 👎 with what each side has; a dash where it says nothing. */
function LeanCell({ lean, row }: { lean: Lean | null; row: TasteRow }) {
  const { m, fmt } = useI18n()
  if (!lean) return <span className="muted">–</span>
  const x = leanText(lean, row.prop, m, fmt)
  return (
    <span className="taste-lean">
      {x.liked && (
        <span className="taste-like">
          <Glyph name="thumbUp" />
          <span className="sr-only">{m.taste.liked}</span> {x.liked}
          {x.likedOf && (
            <span className="taste-of" title={m.taste.ofLiked}>
              {x.likedOf}
            </span>
          )}
        </span>
      )}
      {x.disliked && (
        <span className="taste-dislike">
          <Glyph name="thumbDown" />
          <span className="sr-only">{m.taste.disliked}</span> {x.disliked}
          {x.dislikedOf && (
            <span className="taste-of" title={m.taste.ofDisliked}>
              {x.dislikedOf}
            </span>
          )}
        </span>
      )}
    </span>
  )
}
