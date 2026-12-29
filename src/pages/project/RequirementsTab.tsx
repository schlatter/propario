import { useState } from 'react'
import { addProperty, addRequirement, deleteRequirement, reorder, updateProduct, updateProject, updateRequirement } from '../../db/repo'
import { PRIORITIES, type Condition, type ConditionOp, type Priority, type Requirement } from '../../db/types'
import { productName } from '../../domain/display'
import { evaluate, needsValue } from '../../domain/requirements'
import { fieldFromRequirement } from '../../import/normalize'
import { parseNumber, parsePrice, written } from '../../domain/values'
import { useI18n } from '../../i18n'
import { useConfirm } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { CommitInput, CommitTextarea } from '../../ui/inputs'
import { CheckMark } from '../../ui/Marks'
import type { ProjectData } from './useProjectData'
import { TasteSection } from './TasteSection'
import { useRowDrag, type RowDrag } from '../../ui/useRowDrag'

/** Target option that creates the field a requirement asks about. */
const NEW_FIELD = '__new-field'

const NUMERIC_OPS: ConditionOp[] = ['lte', 'lt', 'gte', 'gt', 'eq', 'neq', 'filled']
const TEXT_OPS: ConditionOp[] = ['contains', 'eq', 'neq', 'filled']
/** A link is there or not; comparing addresses helps nobody. */
const LINK_OPS: ConditionOp[] = ['filled']
const BOOL_OPS: ConditionOp[] = ['isTrue', 'isFalse', 'filled']

export function RequirementsTab({ data, canEdit, onOpen }: { data: ProjectData; canEdit: boolean; onOpen: (id: string) => void }) {
  const { m } = useI18n()
  const { project, requirements } = data
  const [label, setLabel] = useState('')
  const [priority, setPriority] = useState<Priority>('must')

  const groups = new Map<string, Requirement[]>()
  for (const r of requirements) {
    const list = groups.get(r.category) ?? []
    list.push(r)
    groups.set(r.category, list)
  }
  const categories = [...new Set(requirements.map((r) => r.category).filter(Boolean))]
  const confirm = useConfirm()
  const { fmt } = useI18n()

  // ---- moving rows: drag the handle (or arrow keys on it), also into another group ----
  /** The rows as shown: grouped by category, in their stored order within each group. */
  const ordered = [...groups.values()].flat()
  const moveTo = async (id: string, targetId: string, after: boolean) => {
    const moving = ordered.find((r) => r.id === id)
    const target = ordered.find((r) => r.id === targetId)
    if (!moving || !target || id === targetId) return
    const list = ordered.filter((r) => r.id !== id)
    list.splice(list.findIndex((r) => r.id === targetId) + (after ? 1 : 0), 0, moving)
    // Dropped among another group's rows, it joins that group.
    if (moving.category !== target.category) await updateRequirement(moving, { category: target.category })
    await reorder('requirements', list)
  }
  const drag = useRowDrag(
    ordered.map((r) => r.id),
    (id, target, after) => void moveTo(id, target, after),
  )

  /** An own price rule becomes the budget's maximum (≤) or minimum (≥), with its priority. */
  const takeIntoBudget = async (r: Requirement) => {
    const c = r.condition!
    const value = typeof c.value === 'number' ? c.value : parsePrice(String(c.value ?? ''))
    if (value === null) return
    const max = c.op === 'lte' || c.op === 'lt'
    const ok = await confirm({
      title: m.budget.takeTitle(r.label),
      text: m.budget.takeText(max ? m.budget.max : m.budget.min, fmt.money(value), m.priority[r.priority]),
      confirmLabel: m.budget.take,
    })
    if (!ok) return
    await updateProject(project.id, max ? { budget: value, budgetPriority: r.priority } : { budgetMin: value, budgetMinPriority: r.priority })
    await deleteRequirement(r)
  }

  /** The comparison's own rules on the price (e.g. a "Budget" imported from Excel). */
  const priceRules = requirements.filter(
    (r) => r.condition?.target.kind === 'price' && (r.condition.op === 'lte' || r.condition.op === 'lt' || r.condition.op === 'gte' || r.condition.op === 'gt'),
  )

  return (
    <div className="stack" style={{ gap: 16 }}>
      <form
        className="quick-add"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!label.trim()) return
          // A category is given in its row, or by dragging the row into a group: the bar stays short.
          await addRequirement(project.id, { label: label.trim(), priority })
          setLabel('')
        }}
      >
        <Glyph name="plus" />
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={m.requirements.labelPlaceholder} aria-label={m.field.requirement} />
        <select
          className="select"
          value={priority}
          onChange={(e) => setPriority(e.target.value as Priority)}
          aria-label={m.field.priority}
          style={{ width: 'auto', minHeight: 32 }}
        >
          <PriorityOptions />
        </select>
        <button className="btn primary sm" type="submit" disabled={!label.trim()}>
          {m.requirements.add}
        </button>
      </form>

      <datalist id="req-categories">
        {categories.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <datalist id="rule-brands">
        {[...new Set(data.products.map((p) => p.brand.trim()).filter(Boolean))].map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>
      <div className="table-wrap">
        <table className="grid req-table">
          <colgroup>
            {/* The handle first: a row is moved right where it starts. */}
            <col style={{ width: 36 }} />
            <col style={{ width: 112 }} />
            <col style={{ width: 240 }} />
            <col style={{ width: 414 }} />
            <col style={{ width: 130 }} />
            {/* Details take the rest of the width. */}
            <col />
            <col style={{ width: 48 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">{m.reorder.handleColumn}</span>
              </th>
              <th scope="col" title={m.check.fitHint}>
                {m.field.priority}
              </th>
              <th scope="col">{m.field.requirement}</th>
              <th scope="col">{m.requirements.ruleColumn}</th>
              <th scope="col">{m.field.category}</th>
              <th scope="col">{m.field.description}</th>
              <th scope="col">
                <span className="sr-only">{m.common.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody ref={drag.body}>
            <tr className="group">
              <th colSpan={7} scope="colgroup">
                <span>{m.budget.title}</span>
              </th>
            </tr>
            <BudgetRow
              label={m.budget.max}
              sign="≤"
              hint={m.budget.maxHint}
              value={project.budget ?? null}
              priority={project.budgetPriority ?? 'must'}
              onValue={(n) => updateProject(project.id, { budget: n })}
              onPriority={(p) => updateProject(project.id, { budgetPriority: p })}
            />
            {/* A minimum is rarely the first thing: it shows once there is a budget (or a minimum). */}
            {(project.budget != null || project.budgetMin != null) && (
              <BudgetRow
                label={m.budget.min}
                sign="≥"
                hint={m.budget.minHint}
                value={project.budgetMin ?? null}
                priority={project.budgetMinPriority ?? 'important'}
                onValue={(n) => updateProject(project.id, { budgetMin: n })}
                onPriority={(p) => updateProject(project.id, { budgetMinPriority: p })}
              />
            )}
            {[...groups.entries()].map(([cat, list]) => [
              <tr className="group" key={`g-${cat}`}>
                <th colSpan={7} scope="colgroup">
                  <span>{cat || m.requirements.general}</span>
                </th>
              </tr>,
              ...list.map((r) => <RequirementRow key={r.id} req={r} data={data} drag={drag} />),
            ])}
          </tbody>
        </table>
      </div>
      {priceRules.length > 0 && (
        <div className="price-rules">
          <p className="small muted">
            {project.budget != null || project.budgetMin != null ? m.budget.ownPriceRule(priceRules.map((r) => r.label)) : m.budget.ownPriceRuleNoBudget}
          </p>
          {priceRules.map((r) => (
            <button key={r.id} type="button" className="btn sm" onClick={() => takeIntoBudget(r)}>
              {m.budget.takeButton(r.label)}
            </button>
          ))}
        </div>
      )}
      {project.budget != null && project.budgetMin != null && project.budgetMin > project.budget && (
        <p className="small filter-error" role="alert">
          {m.budget.minAboveMax}
        </p>
      )}
      {requirements.length === 0 && <p className="muted">{m.requirements.empty}</p>}
      {data.products.length > 0 && data.checkable.length > 0 && <Matrix data={data} onOpen={onOpen} />}
      {/* After the overview: requirements and their overview stay together, what the verdicts say comes last. */}
      <TasteSection data={data} canEdit={canEdit} />
    </div>
  )
}

/** One budget line, as a row of the requirements: its priority, an amount and what it means. */
function BudgetRow({
  label,
  sign,
  hint,
  value,
  priority,
  onValue,
  onPriority,
}: {
  label: string
  sign: '≤' | '≥'
  hint: string
  value: number | null
  priority: Priority
  onValue: (n: number | null) => Promise<void>
  onPriority: (p: Priority) => void
}) {
  const { m, fmt } = useI18n()
  return (
    <tr className="budget">
      <td />
      <td>
        <PrioritySelect value={priority} onChange={onPriority} label={`${m.field.priority}: ${label}`} />
      </td>
      <th scope="row" className="req-static">
        {label}
      </th>
      <td>
        <span className="rule-cell">
          <span className="muted">
            {m.field.price} {sign}
          </span>
          <CommitInput
            className="cell-input num"
            inputMode="decimal"
            value={fmt.amount(value)}
            aria-label={label}
            onCommit={(v) => {
              const n = parsePrice(v)
              return onValue(n !== null && n >= 0 ? n : null)
            }}
          />
          <span className="muted">€</span>
        </span>
      </td>
      <td />
      <td className="muted small req-static">{hint}</td>
      <td />
    </tr>
  )
}

/** The priority as a compact select whose colour says how much it counts. */
function PrioritySelect({ value, onChange, label }: { value: Priority; onChange: (p: Priority) => void; label: string }) {
  const { m } = useI18n()
  return (
    <select
      className={`cell-select prio-${value}`}
      value={value}
      onChange={(e) => onChange(e.target.value as Priority)}
      aria-label={label}
      title={m.priorityHint[value]}
    >
      <PriorityOptions />
    </select>
  )
}

/** The priorities most people need first; the rarer ones wait under "More". */
const COMMON: Priority[] = ['must', 'important', 'wish']

/** A priority select's options: the common three, then the rest under "More". */
function PriorityOptions() {
  const { m } = useI18n()
  const option = (p: Priority) => (
    <option key={p} value={p}>
      {m.priority[p]}
    </option>
  )
  return (
    <>
      {COMMON.map(option)}
      <optgroup label={m.common.more}>{PRIORITIES.filter((p) => !COMMON.includes(p)).map(option)}</optgroup>
    </>
  )
}

function RequirementRow({ req, data, drag }: { req: Requirement; data: ProjectData; drag: RowDrag }) {
  const { m, fmt } = useI18n()
  const confirm = useConfirm()
  const set = (patch: Partial<Requirement>) => updateRequirement(req, patch)
  const c = req.condition
  const ruleProps = data.properties
  const targetKey = c ? (c.target.kind === 'property' ? c.target.propertyId : c.target.kind) : ''
  const prop = c?.target.kind === 'property' ? data.propMap.get(c.target.propertyId) : undefined
  const ops = !c
    ? []
    : c.target.kind === 'price' || prop?.type === 'number' || prop?.type === 'rating' || prop?.type === 'date'
      ? NUMERIC_OPS
      : prop?.type === 'boolean'
        ? BOOL_OPS
        : prop?.type === 'url'
          ? LINK_OPS
          : TEXT_OPS
  const named = (what: string) => `${what}: ${req.label}`

  const setTarget = (key: string) => {
    if (!key) return set({ condition: null })
    const target: Condition['target'] = key === 'price' || key === 'brand' ? { kind: key } : { kind: 'property', propertyId: key }
    const p = data.propMap.get(key)
    // Every kind of field can be filled in: that check stays when only the field changes.
    const op: ConditionOp =
      c?.op === 'filled' || p?.type === 'url'
        ? 'filled'
        : p?.type === 'boolean'
          ? 'isTrue'
          : key === 'brand' || p?.type === 'text' || p?.type === 'select'
            ? 'contains'
            : 'lte'
    // A number is no brand and no date: the value stays only between checks of the same kind.
    const kind = (t: Condition['target']) => {
      const type = t.kind === 'property' ? data.propMap.get(t.propertyId)?.type : t.kind === 'price' ? 'number' : 'text'
      return type === 'select' ? 'text' : type
    }
    return set({ condition: { target, op, value: c && kind(c.target) === kind(target) ? (c.value ?? '') : '' } })
  }

  // A field this requirement asks about but the comparison lacks ("Maximale Tiefe 40 cm" → Tiefe, cm).
  const wanted = fieldFromRequirement(req.label, req.description, fmt.decimal)
  const hasWanted = data.properties.some((p) => p.name.toLowerCase() === wanted.name.toLowerCase())
  const createField = async () => {
    const field = await addProperty(req.projectId, { name: wanted.name, type: 'number', unit: wanted.unit })
    await set({
      condition: {
        target: { kind: 'property', propertyId: field.id },
        ...(c?.op === 'filled' ? { op: c.op, value: '' } : { op: wanted.op ?? 'lte', value: wanted.value ?? '' }),
      },
    })
  }

  return (
    <tr {...drag.row(req.id)}>
      <td className="grip-cell">
        <button type="button" className="grip" aria-label={m.reorder.handle(req.label)} title={m.reorder.requirementHint} {...drag.handle(req.id)}>
          <Glyph name="grip" />
        </button>
      </td>
      <td>
        <PrioritySelect value={req.priority} onChange={(p) => set({ priority: p })} label={named(m.field.priority)} />
      </td>
      <td>
        <CommitInput className="cell-input strong" value={req.label} onCommit={(v) => v.trim() && set({ label: v.trim() })} aria-label={m.field.requirement} />
      </td>
      <td>
        {req.priority === 'info' ? null : c ? (
          <span className="rule-cell">
            <select
              className="cell-select"
              value={targetKey}
              onChange={(e) => (e.target.value === NEW_FIELD ? void createField() : setTarget(e.target.value))}
              aria-label={named(m.requirements.ruleTarget)}
            >
              <option value="price">{m.field.price}</option>
              <option value="brand">{m.field.brand}</option>
              {ruleProps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.unit ? ` (${p.unit})` : ''}
                </option>
              ))}
              {!hasWanted && <option value={NEW_FIELD}>{m.requirements.newField(wanted.name, wanted.unit)}</option>}
            </select>
            <select
              className="cell-select"
              value={c.op}
              onChange={(e) => {
                const op = e.target.value as ConditionOp
                // "Is filled in" has no value: a leftover number would come back with the next choice.
                return set({ condition: { ...c, op, value: op === 'filled' ? '' : c.value } })
              }}
              aria-label={named(m.field.rule)}
            >
              {ops.map((o) => (
                <option key={o} value={o}>
                  {m.op[o]}
                </option>
              ))}
            </select>
            {needsValue(c.op) && (
              <CommitInput
                className={`cell-input${ops === TEXT_OPS ? ' text' : ' num'}`}
                placeholder={ops === TEXT_OPS ? m.requirements.ruleValue : undefined}
                list={c.target.kind === 'brand' ? 'rule-brands' : undefined}
                value={c.target.kind === 'price' && typeof c.value === 'number' ? fmt.amount(c.value) : written(c.value, fmt.decimal)}
                aria-label={named(m.requirements.ruleValue)}
                type={prop?.type === 'date' ? 'date' : 'text'}
                onCommit={(v) => {
                  const n = parseNumber(v, c.target.kind === 'price' ? 'money' : fmt.decimal)
                  return set({ condition: { ...c, value: ops === NUMERIC_OPS && n !== null ? n : v } })
                }}
              />
            )}
            {needsValue(c.op) && (c.target.kind === 'price' ? '€' : prop?.unit) && (
              <span className="muted">{c.target.kind === 'price' ? '€' : prop?.unit}</span>
            )}
            <button
              className="icon-btn sm"
              onClick={() => set({ condition: null })}
              aria-label={named(m.requirements.removeRule)}
              title={m.requirements.removeRule}
            >
              <Glyph name="close" />
            </button>
          </span>
        ) : (
          <span className="rule-cell">
            <span className="muted small">{m.requirements.noRule}</span>
            <button className="link-btn small" onClick={() => setTarget(ruleProps.find((p) => p.type === 'number')?.id ?? 'price')}>
              <Glyph name="plus" /> {m.requirements.addRule}
            </button>
            {!hasWanted && wanted.value !== undefined && (
              <button className="link-btn small" onClick={() => createField()}>
                <Glyph name="plus" /> {m.requirements.newField(wanted.name, wanted.unit)}
              </button>
            )}
          </span>
        )}
      </td>
      <td>
        <CommitInput
          className="cell-input"
          list="req-categories"
          value={req.category}
          placeholder={m.requirements.general}
          onCommit={(v) => set({ category: v.trim() })}
          aria-label={named(m.field.category)}
        />
      </td>
      <td>
        <CommitTextarea
          className="cell-input"
          rows={1}
          value={req.description}
          placeholder={m.requirements.descriptionPlaceholder}
          onCommit={(v) => set({ description: v })}
          aria-label={named(m.field.description)}
        />
      </td>
      <td>
        <span className="row-actions">
          <button
            className="icon-btn sm"
            aria-label={named(m.common.delete)}
            title={m.common.delete}
            onClick={async () => {
              if (await confirm({ title: m.requirements.deleteTitle(req.label), confirmLabel: m.common.delete, danger: true })) await deleteRequirement(req)
            }}
          >
            <Glyph name="trash" />
          </button>
        </span>
      </td>
    </tr>
  )
}

function Matrix({ data, onOpen }: { data: ProjectData; onOpen: (id: string) => void }) {
  const { m } = useI18n()
  const products = data.products.filter((p) => p.candidate !== 'excluded')
  return (
    <section className="stack" style={{ gap: 8 }}>
      <div className="title-row">
        <h2>{m.requirements.matrix}</h2>
        <InfoTip text={m.requirements.matrixHint} />
      </div>
      <div className="matrix-wrap">
        <table className="matrix">
          <thead>
            <tr>
              <th className="rowhead" />
              {products.map((p) => (
                <th key={p.id} scope="col">
                  <button
                    className="btn ghost sm"
                    style={{ whiteSpace: 'normal', fontSize: 12, padding: '2px 4px', minHeight: 0 }}
                    onClick={() => onOpen(p.id)}
                  >
                    {productName(p, m.product.unnamed)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.checkable.map((r) => (
              <tr key={r.id}>
                <th className="rowhead" scope="row">
                  <span className="prio" data-p={r.priority} style={{ minWidth: 0, marginRight: 8 }}>
                    {m.priority[r.priority]}
                  </span>
                  {r.label}
                </th>
                {products.map((p) => {
                  const res = evaluate(r, p, data.propMap)
                  const manual = p.checks[r.id]
                  return (
                    <td key={p.id}>
                      <button
                        title={m.check.manualHint}
                        aria-label={`${r.label} / ${productName(p, '')}: ${m.check[res]}`}
                        onClick={() => {
                          const checks = { ...p.checks }
                          if (!manual) checks[r.id] = 'pass'
                          else if (manual === 'pass') checks[r.id] = 'fail'
                          else delete checks[r.id]
                          void updateProduct(p, { checks })
                        }}
                      >
                        <CheckMark result={res} manual={!!manual} />
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
