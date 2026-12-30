import type { Priority, Requirement } from '../db/types'
import { productName } from '../domain/display'
import { atLevel, isComplete, levelOf, type CheckResult } from '../domain/requirements'
import { useI18n } from '../i18n'
import type { DraftRequirement } from '../import/excel'
import { draftId, type ProductPreview } from '../import/merge'
import { InfoTip } from '../ui/InfoTip'
import { CheckMark, MustNot, PrioritySelect, priorityText } from '../ui/Marks'

export type LevelChoice = 'must' | 'nice' | 'out'

/** More names than this are counted: a table may have hundreds of rows. */
const NAMES = 3

/**
 * What decides, in the preview of a table (Merge.tsx): the must-haves the comparison has already,
 * as they are, then the table's requirements, each to be made Must have or Nice to have or left
 * out. Under a must-have stands at once which products miss it and where its value is not known.
 */
export function MergeCriteria(props: {
  /** The comparison's own rules, its budget in front. */
  rules: Requirement[]
  drafts: DraftRequirement[]
  /** The level chosen for a requirement of the table, by its place; none: as the table says. */
  levels: ReadonlyMap<number, LevelChoice>
  onLevel: (index: number, level: LevelChoice | null) => void
  /** What the table asks for, in short ("≤ 35 cm"), or that it is checked by hand. */
  ruleText: (index: number) => string
  /** Requirements of the table the comparison has already. */
  known: string[]
  /** All that is checked: the rules, and the table's requirements kept. */
  requirements: Requirement[]
  products: ProductPreview[]
  /** What belongs to one requirement of the table, such as the field it brings. */
  children?: (index: number) => React.ReactNode
}) {
  const { m } = useI18n()
  const { drafts, levels, products } = props
  const musts = props.rules.filter((r) => levelOf(r.priority) === 'must')
  if (!musts.length && !drafts.length && !props.known.length) return null

  /** Whether the table brings requirements; else only the must-haves stand here, as the heading says. */
  const choosing = drafts.length > 0 || props.known.length > 0

  // One way through the products, however many requirements there are.
  const who = new Map(props.requirements.map((r) => [r.id, { misses: [] as string[], open: [] as string[] }]))
  for (const p of products)
    for (const kind of ['misses', 'open'] as const) for (const r of p[kind]) who.get(r.id)?.[kind].push(productName(p.product, m.product.unnamed))

  const line = (result: CheckResult, names: string[], count = names.length) =>
    count > 0 && (
      <p className="crit-who small" key={result}>
        <CheckMark result={result} />
        <span>
          <b>
            {m.merge.ofAll(count, products.length)}
            {names.length > 0 && ':'}
          </b>{' '}
          {names.slice(0, NAMES).map((name, i) => (
            <span key={i}>
              {i > 0 && ', '}
              <span className="crit-name">{name}</span>
            </span>
          ))}
          {names.length > NAMES && ` ${m.merge.more(names.length - NAMES)}`}
        </span>
      </p>
    )
  /** What a must-have does to the products. All meeting it is said too: choosing it had an effect. */
  const effect = (id: string) => {
    const { misses, open } = who.get(id) ?? { misses: [], open: [] }
    const checked = props.requirements.find((r) => r.id === id)?.condition
    if (!misses.length && !open.length) return checked && isComplete(checked) ? line('pass', [], products.length) : null
    return [line('fail', misses), line('unknown', open)]
  }

  return (
    <section className="panel crit-panel" aria-labelledby="merge-reqs">
      <h2 id="merge-reqs">{choosing ? m.merge.criteria : m.merge.musts}</h2>
      <ul className="crit-list">
        {musts.map((r) => (
          <li key={r.id} className="crit">
            <div className="crit-row">
              <b>{r.label}</b>
              {/* The heading says "must" already, but never that something is unwanted. */}
              {choosing ? <span className="crit-fixed small">{priorityText(r.priority, m)}</span> : <MustNot p={r.priority} />}
            </div>
            {effect(r.id)}
          </li>
        ))}
        {drafts.map((r, i) => {
          const level = levels.get(i)
          const out = level === 'out'
          const priority: Priority = level && level !== 'out' ? atLevel(r.priority, level) : r.priority
          const reason = [r.category, r.description].filter(Boolean).join(' – ')
          return (
            <li key={draftId(i)} className={`crit${out ? ' out' : ''}`}>
              <div className="crit-row">
                <span className="crit-text">
                  <Words label={r.label} rule={props.ruleText(i)} tip={reason && <InfoTip text={reason} />} />
                </span>
                <PrioritySelect
                  className="select crit-level"
                  label={`${m.field.priority}: ${r.label}`}
                  value={priority}
                  onChange={(p) => props.onLevel(i, levelOf(p) === levelOf(r.priority) ? null : levelOf(p) === 'must' ? 'must' : 'nice')}
                  leaveOut={{ chosen: out, choose: () => props.onLevel(i, 'out'), note: levelOf(r.priority) === 'note' }}
                />
              </div>
              {!out && levelOf(priority) === 'must' && effect(draftId(i))}
              {!out && props.children?.(i)}
            </li>
          )
        })}
      </ul>
      {props.known.length > 0 && <p className="muted small crit-known">{m.merge.known(props.known.join(', '))}</p>}
    </section>
  )
}

/** A requirement and its rule; the ⓘ never stands alone on a line, so the last word holds on to it. */
function Words({ label, rule, tip }: { label: string; rule: string; tip: React.ReactNode }) {
  const text = rule || label
  const at = text.lastIndexOf(' ') + 1
  // A very long word must be able to break.
  const last = text.length - at > 24 ? '' : text.slice(at)
  const rest = last ? text.slice(0, at) : text
  return (
    <>
      {rule ? (
        <>
          <b>{label}</b> <span className="muted">{rest}</span>
        </>
      ) : (
        <b>{rest}</b>
      )}
      <span className="crit-end">
        {rule ? <span className="muted">{last}</span> : <b>{last}</b>}
        {tip}
      </span>
    </>
  )
}
