import { useId } from 'react'
import type { Priority, ProjectStatus } from '../db/types'
import { atLevel, isReversed, levelOf, type Level, splitByLevel, type CheckResult, type Summary } from '../domain/requirements'
import { useI18n } from '../i18n'
import type { Messages } from '../i18n/en'
import { useCanEdit } from './canEdit'
import { Glyph } from './Glyph'

export function CheckMark({ result, manual, label: own }: { result: CheckResult; manual?: boolean; label?: string }) {
  const { m } = useI18n()
  const label = own ?? m.check[result] + (manual ? ` (${m.check.manual})` : '')
  return (
    <span className={`mark ${result}${manual ? ' manual' : ''}`} role="img" aria-label={label} title={label}>
      {result === 'pass' ? '✓' : result === 'fail' ? '✕' : '?'}
    </span>
  )
}

/** A yes/no field's value as a mark, the same everywhere products are judged. */
export function YesNo({ value }: { value: boolean }) {
  const { m } = useI18n()
  return <CheckMark result={value ? 'pass' : 'fail'} label={value ? m.common.yes : m.common.no} />
}

/** One cell per checkable requirement; must/exclusion cells are taller. */
export function CheckStrip({ items }: { items: { id: string; result: CheckResult; blocking: boolean; label: string }[] }) {
  const { m } = useI18n()
  if (!items.length) return null
  if (items.length > 16) {
    // Too many cells to read; show the share of met / not met / unknown instead.
    const count = (r: CheckResult) => items.filter((i) => i.result === r).length
    return (
      <span className="share" aria-hidden="true" title={m.check.summary(count('pass'), count('fail'), count('unknown'))}>
        {(['pass', 'fail', 'unknown'] as CheckResult[]).map((r) => (count(r) ? <i key={r} className={r} style={{ flexGrow: count(r) }} /> : null))}
      </span>
    )
  }
  return (
    <span className="strip" aria-hidden="true">
      {items.map((i) => (
        <i key={i.id} className={`${i.result}${i.blocking ? ' blocking' : ''}`} title={`${i.label}: ${m.check[i.result]}`} />
      ))}
    </span>
  )
}

/**
 * Requirements of one product as two bars, must criteria above the others, each with its count:
 * "Must 2/2" and "Nice 0/31" say at a glance that a product qualifies but fits little else.
 */
export function RequirementBars({ summary, items }: { summary: Summary; items: { id: string; result: CheckResult; blocking: boolean; label: string }[] }) {
  const { m } = useI18n()
  const parts = splitByLevel(items)
  const kind = summary.blocked ? 'fail' : summary.qualified ? 'pass' : 'unknown'
  const rows = [
    { key: 'must', label: m.check.must, part: parts.must, list: items.filter((i) => i.blocking) },
    { key: 'nice', label: m.check.nice, part: parts.nice, list: items.filter((i) => !i.blocking) },
  ].filter((r) => r.part.total > 0)
  return (
    <span className={`req-bars ${kind}`}>
      <span className="sr-only">
        {summary.blocked ? m.check.blocked : summary.qualified ? m.check.eligible : m.check.open}.{' '}
        {rows.map((r) => m.check.barSummary(r.label, r.part.pass, r.part.total)).join('. ')}
      </span>
      {rows.map((r) => (
        <span className="req-bar-row" key={r.key} aria-hidden="true">
          <span className="req-bar-label">{r.label}</span>
          <CheckStrip items={r.list} />
          <span className={`req-bar-count${r.key === 'must' ? ` ${kind}` : ''}`}>
            {r.part.pass}/{r.part.total}
          </span>
        </span>
      ))}
    </span>
  )
}

export function Verdict({ summary }: { summary: Summary }) {
  const { m } = useI18n()
  const kind = summary.blocked ? 'fail' : summary.qualified ? 'pass' : 'unknown'
  const text = summary.blocked ? m.check.blocked : summary.qualified ? m.check.eligible : m.check.open
  return (
    <span className={`verdict ${kind}`} title={m.check.summary(summary.pass, summary.fail, summary.unknown)}>
      <CheckMark result={kind} />
      <span className="sr-only">
        {text}. {m.check.summary(summary.pass, summary.fail, summary.unknown)}
      </span>
      <span aria-hidden="true">
        {summary.pass}/{summary.pass + summary.fail + summary.unknown}
      </span>
    </span>
  )
}

const RAIL: ProjectStatus[] = ['research', 'comparing', 'decided', 'purchased']

export function Stage({ status }: { status: ProjectStatus }) {
  const { m } = useI18n()
  const idx = RAIL.indexOf(status)
  return (
    <span className="stage" data-status={status}>
      <span className="stage-rail" aria-hidden="true">
        {RAIL.map((s, i) => (
          <i key={s} className={i <= idx ? 'on' : ''} />
        ))}
      </span>
      {m.status[status]}
    </span>
  )
}

/** Marks a requirement that says what is unwanted; "Must have" alone would say the opposite. */
export function MustNot({ p, id }: { p: Priority; id?: string }) {
  const { m } = useI18n()
  return isReversed(p) ? (
    <span className="prio-not" id={id} title={m.level.mustNotHint}>
      {notWord(p, m)}
    </span>
  ) : null
}
const notWord = (p: Priority, m: Messages) => (levelOf(p) === 'must' ? m.level.mustNot : m.level.ratherNot)

/** A priority inside a sentence, its mark included. */
export const priorityText = (p: Priority, m: Messages) => `${m.level[levelOf(p)]}${isReversed(p) ? `, ${notWord(p, m)}` : ''}`

export function PriorityTag({ p }: { p: Priority }) {
  const { m } = useI18n()
  const level = levelOf(p)
  return (
    <span className="prio-tag">
      <span className="prio" data-p={level} title={m.levelHint[level]}>
        {m.level[level]}
      </span>
      <MustNot p={p} />
    </span>
  )
}

/**
 * Must have or Nice to have. A note from an older comparison shows as such until one of them is
 * chosen. `leaveOut`: in the preview of a table a requirement can also be left out, and one the
 * table has as a `note` can go back to being one.
 */
export function PrioritySelect({
  value,
  onChange,
  label,
  className,
  leaveOut,
}: {
  value: Priority
  onChange: (p: Priority) => void
  label: string
  className: string
  leaveOut?: { chosen: boolean; choose: () => void; note: boolean }
}) {
  const { m } = useI18n()
  const canEdit = useCanEdit()
  const level = levelOf(value)
  const mark = useId()
  const out = leaveOut?.chosen === true
  return (
    <span className="prio-choice">
      <select
        className={`${className} prio-${out ? 'out' : level}`}
        disabled={!canEdit}
        value={out ? 'out' : level}
        onChange={(e) => {
          const to = e.target.value as Level | 'out'
          if (to === 'out') leaveOut?.choose()
          else onChange(to === 'note' ? 'info' : atLevel(value, to))
        }}
        aria-label={label}
        aria-describedby={isReversed(value) ? mark : undefined}
        title={out ? undefined : m.levelHint[level]}
      >
        <option value="must">{m.level.must}</option>
        <option value="nice">{m.level.nice}</option>
        {leaveOut?.note ? (
          <option value="note">{m.level.note}</option>
        ) : (
          level === 'note' && (
            <option value="note" disabled hidden>
              {m.level.note}
            </option>
          )
        )}
        {leaveOut && <option value="out">{m.merge.leaveOut}</option>}
      </select>
      <MustNot p={value} id={mark} />
    </span>
  )
}

export function Stars({ value, onChange, label }: { value: number | null; onChange?: (v: number | null) => void; label: string }) {
  const { m } = useI18n()
  const v = value ?? 0
  if (!onChange) {
    return (
      <span className="stars readonly" role="img" aria-label={`${label}: ${m.product.stars(v)}`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={n <= v ? 'on' : ''}>
            <Glyph name="star" />
          </span>
        ))}
      </span>
    )
  }
  return (
    <span className="stars" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          className={n <= v ? 'on' : ''}
          aria-pressed={n <= v}
          aria-label={m.product.stars(n)}
          title={m.product.stars(n)}
          onClick={() => onChange(n === v ? null : n)}
        >
          <Glyph name="star" />
        </button>
      ))}
    </span>
  )
}
