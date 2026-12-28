/**
 * What the duels came to, and how: the winner, each product's place with the duels behind it,
 * the places everyone's tournaments give together, and the tree itself, as at a World Cup.
 */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { setDecision } from '../../db/repo'
import { everyone, isTournament, joint, path, tournament, type Match, type Slot, type Tournament } from '../../domain/duel'
import { displayName } from '../../domain/display'
import { useI18n } from '../../i18n'
import type { Messages } from '../../i18n/en'
import { rolesOf } from '../../sync'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { Medal } from '../../ui/Medal'
import { useConfirm } from '../../ui/Dialog'
import { useUsers } from '../../users'
import type { ProjectData } from './useProjectData'

/** A round's name by how many are still in it. */
const stage = (m: Messages, t: Tournament, round: number | 'third') => (round === 'third' ? m.duel.third : m.duel.round(2 ** (t.rounds.length - round)))

export function roundName(m: Messages, t: Tournament, match: Match) {
  const at = t.rounds.findIndex((r) => r.includes(match))
  return stage(m, t, at < 0 ? 'third' : at)
}

interface Mine {
  data: ProjectData
  meId: string
  mine: Tournament
  onRestart?: () => void
}

/** One's own tournament and what everyone's together say. */
export function DuelResults(props: Mine) {
  const { data, meId } = props
  const users = useUsers()
  /** The decision is shared: a viewer duels for themselves but does not make it. */
  const canDecide = useLiveQuery(async () => (await rolesOf())[data.project.id] !== 'viewer', [data.project.id], false)
  const others = everyone(data.project.rankings, data.products)
    .filter(([id]) => id !== meId)
    .map(([id, t]) => ({ id, name: users.get(id) ?? '?', t }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return <Results {...props} others={others} canDecide={canDecide} />
}

/** A guest's own tournament (src/pages/Guest.tsx): nobody else's, no decision, no way into the comparison. */
export const OwnResult = (props: Mine & { restartHint: string }) => <Results {...props} others={[]} canDecide={false} guest />

function Results({
  data,
  meId,
  mine,
  onRestart,
  restartHint,
  others,
  canDecide,
  guest = false,
}: Mine & { restartHint?: string; others: { id: string; name: string; t: Tournament }[]; canDecide: boolean; guest?: boolean }) {
  const { m, fmt } = useI18n()
  const [shown, setShown] = useState(meId)
  const byId = new Map(data.products.map((p) => [p.id, p]))
  const name = (id: string) => {
    const p = byId.get(id)
    return p ? p.model || displayName(p, m) : '?'
  }

  const people = [...(mine.done ? [{ id: meId, name: m.duel.you, t: mine }] : []), ...others]
  if (!people.length) return null
  const view = people.find((x) => x.id === shown) ?? people[0]
  const finished = people.filter((x) => x.t.finished)
  const together = finished.length > 1
  const standings = joint(
    finished.map((x) => x.t),
    data.products.map((p) => p.id),
  )
  const first = standings.filter((x) => x.place === 1)
  /** What can become the decision: the first place, or each of those tied for it. */
  const top = finished.length ? first.slice(0, 3).filter((x) => data.project.decisionProductId !== x.id) : []

  /** How a product got to its place, in the shown person's tournament. */
  const way = (id: string) =>
    path(view.t, id)
      .map((d) => (d.won ? m.duel.beat : m.duel.lost)(name(d.opponent), stage(m, view.t, d.round)))
      .join(' · ')
  const own = [...view.t.places].sort((a, b) => a[1] - b[1])
  const placeIn = (t: Tournament, id: string) => (t.places.has(id) ? `${t.places.get(id)}.` : '–')

  return (
    <section className="ranking" aria-labelledby="ranking-title">
      {mine.finished && <Podium t={mine} name={name} />}
      <div className="row">
        <h2 id="ranking-title">
          {together ? m.duel.jointTitle : m.duel.resultTitle}
          {/* Only someone else has played, such as a guest: whose result it is must be said. */}
          {people.length === 1 && view.id !== meId && ` · ${view.name}`}
        </h2>
        <span className="spacer" />
      </div>
      {canDecide && top.length > 0 && (
        <div className="ranking-decide">
          {top.map((x) => {
            const p = byId.get(x.id)
            return (
              p && (
                <button key={x.id} type="button" className="btn" onClick={() => void setDecision(data.project, p.id)}>
                  <Glyph name="flag" /> {m.duel.makeDecision(name(p.id))}
                </button>
              )
            )
          })}
        </div>
      )}

      {together && (
        <>
          {/* Whoever played without a product the others had: it ranks behind, however well it did. */}
          {finished.map((x) => {
            const missing = [...new Set(finished.flatMap((o) => o.t.field))].filter((id) => !x.t.field.includes(id))
            if (!missing.length) return null
            const names = [...missing.slice(0, 3).map(name), ...(missing.length > 3 ? [`+${missing.length - 3}`] : [])].join(', ')
            return (
              <p key={x.id} className="small duel-uneven">
                <span className="warn-dot" aria-hidden="true" /> {x.id === meId ? m.duel.withoutYou(names) : m.duel.without(x.name, names)}{' '}
                <InfoTip text={m.duel.unevenHint} />
              </p>
            )
          })}
          {first.length > 1 && <p className="muted small">{m.duel.tie(first.map((x) => name(x.id)).join(', '))}</p>}
          <div className="ranking-scroll">
            <table className="ranking-table">
              <thead>
                <tr>
                  <th scope="col">{m.duel.place}</th>
                  <th scope="col">{m.field.product}</th>
                  {finished.map((x) => (
                    <th key={x.id} scope="col">
                      {x.name}
                    </th>
                  ))}
                  <th scope="col">{m.duel.average}</th>
                </tr>
              </thead>
              <tbody>
                {standings.map((s) => (
                  <tr key={s.id} className={data.project.decisionProductId === s.id ? 'is-decision' : s.place === 1 ? 'is-first' : undefined}>
                    <td>
                      <Medal place={s.place} />
                    </td>
                    <td>
                      <Link to={`/p/${data.project.id}?product=${s.id}`}>{name(s.id)}</Link>
                    </td>
                    {finished.map((x) => (
                      <td key={x.id}>{placeIn(x.t, s.id)}</td>
                    ))}
                    <td>{fmt.number(Math.round(s.average * 10) / 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {!guest && <JointFlow />}

      {people.length > 1 && (
        <div className="seg ranking-people" role="group" aria-label={m.duel.whose}>
          {people.map((x) => (
            <button key={x.id} type="button" aria-pressed={x.id === view.id} onClick={() => setShown(x.id)}>
              {x.name}
            </button>
          ))}
        </div>
      )}
      {!view.t.finished && <p className="muted small">{m.duel.running(view.t.done, view.t.total)}</p>}

      <h3>{m.duel.treeTitle}</h3>
      <p className="muted small">{m.duel.treeHint}</p>
      {/* One's own winner stands on the podium already; someone else's is named above their tree. */}
      <Tree t={view.t} name={name} winner={view.id !== meId || !mine.finished} />

      {own.length > 0 && !guest && (
        <>
          <h3>{m.duel.whyTitle}</h3>
          <div className="ranking-scroll">
            <table className="ranking-table why">
              <thead>
                <tr>
                  <th scope="col">{m.duel.place}</th>
                  <th scope="col">{m.field.product}</th>
                </tr>
              </thead>
              <tbody>
                {own.map(([id, place]) => (
                  <tr key={id} className={data.project.decisionProductId === id ? 'is-decision' : undefined}>
                    <td>
                      <Medal place={place} />
                    </td>
                    <td>
                      <Link to={`/p/${data.project.id}?product=${id}`}>{name(id)}</Link>
                      <div className="muted small">{way(id)}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {onRestart && <RestartButton onRestart={onRestart} hint={restartHint} className="ranking-restart" />}
    </section>
  )
}

/** Starts one's own tournament over, after asking: the duels begin again. */
export function RestartButton({ onRestart, className, hint }: { onRestart: () => void; className?: string; hint?: string }) {
  const { m } = useI18n()
  const confirm = useConfirm()
  return (
    <button
      type="button"
      className={`btn${className ? ` ${className}` : ''}`}
      onClick={() =>
        void confirm({ title: m.duel.restart, text: hint ?? m.duel.restartHint, confirmLabel: m.duel.restart }).then((ok) => {
          if (ok) onRestart()
        })
      }
    >
      {m.duel.restart}
    </button>
  )
}

/** The finished tournaments that new ones replaced, one's own first, each folded. */
export function PastTournaments({ data, meId }: { data: ProjectData; meId: string }) {
  const { m, fmt } = useI18n()
  const users = useUsers()
  const byId = new Map(data.products.map((p) => [p.id, p]))
  const name = (id: string) => {
    const p = byId.get(id)
    return p ? p.model || displayName(p, m) : '?'
  }
  const all = Object.entries(data.project.rankings ?? {})
    .flatMap(([id, r]) => (isTournament(r) ? (r.past ?? []) : []).map((p, i) => ({ id, i, p, who: id === meId ? m.duel.you : (users.get(id) ?? '?') })))
    .sort((a, b) => Number(b.id === meId) - Number(a.id === meId) || a.who.localeCompare(b.who) || a.i - b.i)
  if (!all.length) return null
  return (
    <section className="ranking" aria-labelledby="past-title">
      <h2 id="past-title">{m.duel.pastTitle}</h2>
      {all.map(({ id, i, p, who }) => {
        const t = tournament(p, new Set(p.seeds.filter((x) => !p.out.includes(x))))
        const winner = t.rounds[t.rounds.length - 1][0].winner
        const title = m.duel.pastOne(who, fmt.date(p.until))
        return (
          <details key={`${id}-${i}`} className="past-tournament">
            <summary>
              <span>
                {title}
                {winner && <span className="muted past-winner">{`${m.duel.winner}: ${name(winner)}`}</span>}
              </span>
            </summary>
            <Tree t={t} name={name} winner={false} label={`${m.duel.treeTitle}: ${title} (${i + 1})`} />
          </details>
        )
      })}
    </section>
  )
}

/** How everyone's tournaments become one ranking (src/domain/duel.ts `joint`), step by step. */
function JointFlow() {
  const { m } = useI18n()
  const f = m.duel.flow
  return (
    <details className="rank-flow">
      <summary>{f.title}</summary>
      <ol>
        {[f.own, f.places, f.more, f.average, f.equal].map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </details>
  )
}

/** The first three of a finished tournament on their steps, the winner in the middle. */
function Podium({ t, name }: { t: Tournament; name: (id: string) => string }) {
  const { m } = useI18n()
  const steps = [...t.places].filter(([, place]) => place <= 3).sort((a, b) => a[1] - b[1])
  return (
    <ol className="podium" aria-label={m.duel.podium}>
      {steps.map(([id, place]) => (
        <li key={id} className={`podium-${place}`}>
          <span className="podium-name">{name(id)}</span>
          <span className="podium-step">
            <span className="sr-only">{m.duel.place} </span>
            <Medal place={place} />
          </span>
        </li>
      ))}
    </ol>
  )
}

/** The knockout tree: one column per round, the winner of two boxes going into the next one. */
function Tree({ t, name, winner, label }: { t: Tournament; name: (id: string) => string; winner: boolean; label?: string }) {
  const { m } = useI18n()
  const side = (x: Match, id: Slot) => {
    const won = !!id && x.winner === id
    const lost = !!id && x.loser === id
    return (
      <span className={`tree-side${won ? ' won' : ''}${lost ? ' lost' : ''}${id ? '' : ' vacant'}`}>
        <span className="tree-name">{id ? name(id) : id === null ? m.duel.bye : m.duel.openSlot}</span>
        {won && x.loser && (
          <>
            <Glyph name="check" />
            <span className="sr-only"> ({m.duel.wins})</span>
          </>
        )}
      </span>
    )
  }
  const box = (x: Match) => (
    <div className={`tree-match${x.a && x.b && !x.winner ? ' open' : ''}`}>
      {side(x, x.a)}
      {side(x, x.b)}
    </div>
  )
  const champion = t.rounds[t.rounds.length - 1][0].winner
  return (
    <>
      {/* The winner above the tree: in view without scrolling to the final, also on a phone. */}
      {winner && champion && (
        <p className="tree-champion">
          <Glyph name="flag" /> <span className="muted">{m.duel.winner}</span> <span className="tree-name">{name(champion)}</span>
        </p>
      )}
      {/* Wider than a phone: the tree scrolls sideways in its own frame, also with the keyboard. */}
      <div className="tree" tabIndex={0} role="region" aria-label={label ?? m.duel.treeTitle}>
        {t.rounds.map((round, i) => (
          <div key={i} className="tree-round">
            <h4>{stage(m, t, i)}</h4>
            <ul>
              {round.map((x, j) => (
                <li key={j}>{box(x)}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {t.third && t.third.a !== null && t.third.b !== null && (
        <div className="tree-third">
          <h4>{m.duel.third}</h4>
          {box(t.third)}
        </div>
      )}
    </>
  )
}
