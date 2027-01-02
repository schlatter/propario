import { useState } from 'react'
import { addLegoFields, addProperty, deleteProperty, reorder, updateProperty } from '../../db/repo'
import { FORMULA_OPS, PROPERTY_TYPES, type Formula, type PropertyDef, type PropertyType } from '../../db/types'
import { formulaParts, isPer, priceFactor, startFormula } from '../../domain/formula'
import { isLego, missingLegoFields } from '../../domain/lego'
import { parseNumber, plainNumber } from '../../domain/values'
import { useI18n } from '../../i18n'
import { useCanEdit } from '../../ui/canEdit'
import { useConfirm } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { CommitInput } from '../../ui/inputs'
import { useRowDrag, type RowDrag } from '../../ui/useRowDrag'
import type { ProjectData } from './useProjectData'

export function FieldsTab({ data }: { data: ProjectData }) {
  const { m } = useI18n()
  const canEdit = useCanEdit()
  const { project, properties } = data
  const [name, setName] = useState('')
  const [type, setType] = useState<PropertyType>('text')
  const [unit, setUnit] = useState('')
  const lego = data.products.some(isLego) ? missingLegoFields(properties) : []
  const existing = new Set(properties.map((p) => p.name.toLowerCase()))

  const add = (n: string, t: PropertyType, u: string) => addProperty(project.id, { name: n.trim(), type: t, unit: u.trim() })
  const drag = useRowDrag(
    properties.map((p) => p.id),
    (id, targetId, after) => {
      const moving = properties.find((p) => p.id === id)
      if (!moving) return
      const list = properties.filter((p) => p.id !== id)
      list.splice(list.findIndex((p) => p.id === targetId) + (after ? 1 : 0), 0, moving)
      void reorder('properties', list)
    },
  )

  return (
    <div className="stack" style={{ gap: 16 }}>
      <p className="muted">{m.fields.intro}</p>
      {canEdit && (
        <form
          className="quick-add"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!name.trim()) return
            // A unit belongs to numbers only (also when a previous number field's unit is still typed in).
            await add(name, type, type === 'number' ? unit : '')
            setName('')
            setUnit('')
          }}
        >
          <Glyph name="plus" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={m.fields.namePlaceholder} aria-label={m.field.name} />
          <select
            className="select"
            value={type}
            onChange={(e) => setType(e.target.value as PropertyType)}
            aria-label={m.field.type}
            style={{ width: 'auto', minHeight: 32 }}
          >
            {PROPERTY_TYPES.map((t) => (
              <option key={t} value={t}>
                {m.propertyType[t]}
              </option>
            ))}
          </select>
          {type === 'number' && (
            <input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder={m.field.unit}
              aria-label={m.field.unit}
              style={{ maxWidth: 80, borderLeft: '1px solid var(--line)', paddingLeft: 10 }}
            />
          )}
          <button className="btn primary sm" type="submit" disabled={!name.trim()}>
            {m.fields.add}
          </button>
        </form>
      )}
      {canEdit && (
        <div className="row">
          <span className="muted small">{m.fields.suggestions}:</span>
          <div className="chips">
            {m.fields.suggestionList
              .map((s) => s.split('|'))
              .filter(([n]) => !existing.has(n.toLowerCase()))
              .map(([n, t, u]) => (
                <button key={n} className="chip" onClick={() => add(n, t as PropertyType, u)}>
                  <Glyph name="plus" /> {n}
                  {u ? ` (${u})` : ''}
                </button>
              ))}
            {lego.length > 0 && (
              <button className="chip" onClick={() => addLegoFields(project.id)}>
                <Glyph name="plus" /> LEGO: {lego.map((f) => m.lego.field[f.key]).join(', ')}
              </button>
            )}
          </div>
        </div>
      )}

      {properties.length === 0 ? (
        <div className="empty">{m.fields.empty}</div>
      ) : (
        <div className="table-wrap">
          <table className="grid req-table fields-table">
            <colgroup>
              {/* The handle first, as in the requirements. */}
              <col style={{ width: 36 }} />
              <col style={{ width: 220 }} />
              <col style={{ width: 130 }} />
              <col style={{ width: 90 }} />
              {/* What else the type needs takes the rest. */}
              <col />
              <col style={{ width: 96 }} />
              <col style={{ width: 48 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{m.reorder.handleColumn}</span>
                </th>
                <th scope="col">{m.field.name}</th>
                <th scope="col">{m.field.type}</th>
                <th scope="col">{m.field.unit}</th>
                <th scope="col">
                  {m.fields.details} <InfoTip text={m.fields.calculateHint} />
                </th>
                <th scope="col" title={m.fields.filledHint}>
                  {m.fields.filled}
                </th>
                <th scope="col">
                  <span className="sr-only">{m.common.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody ref={drag.body}>
              {properties.map((p) => (
                <FieldRow key={p.id} prop={p} data={data} drag={drag} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** Choices of a select field, written in one cell: "Oak; Beech; White". */
const splitOptions = (v: string) => [
  ...new Set(
    v
      .split(/[;\n]/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
]

function FieldRow({ prop: p, data, drag }: { prop: PropertyDef; data: ProjectData; drag: RowDrag }) {
  const { m } = useI18n()
  const confirm = useConfirm()
  const canEdit = useCanEdit()
  const named = (what: string) => `${what}: ${p.name}`
  const filled = data.products.filter((x) => {
    const v = x.values?.[p.id]
    return v !== undefined && v !== null && v !== ''
  }).length
  return (
    <tr {...drag.row(p.id)}>
      <td className="grip-cell">
        {canEdit && (
          <button type="button" className="grip" aria-label={m.reorder.handle(p.name)} title={m.reorder.hint} {...drag.handle(p.id)}>
            <Glyph name="grip" />
          </button>
        )}
      </td>
      <td>
        <CommitInput
          saves={`${p.id}.name`}
          className="cell-input strong"
          value={p.name}
          aria-label={m.field.name}
          onCommit={(v) => v.trim() && updateProperty(p, { name: v.trim() })}
        />
      </td>
      <td>
        <select
          className="cell-select"
          disabled={!canEdit}
          value={p.type}
          aria-label={named(m.field.type)}
          onChange={(e) => updateProperty(p, { type: e.target.value as PropertyType })}
        >
          {PROPERTY_TYPES.map((t) => (
            <option key={t} value={t}>
              {m.propertyType[t]}
            </option>
          ))}
        </select>
      </td>
      <td>
        {p.type === 'number' ? (
          <CommitInput
            saves={`${p.id}.unit`}
            className="cell-input"
            value={p.unit}
            placeholder={p.formula ? '' : 'cm'}
            aria-label={named(m.field.unit)}
            onCommit={(v) => updateProperty(p, withUnit(p, v.trim()))}
          />
        ) : (
          <span className="muted small">—</span>
        )}
      </td>
      <td>
        {p.type === 'number' ? (
          <>
            <select
              className="cell-select"
              disabled={!canEdit}
              value={p.better ?? ''}
              aria-label={named(m.fields.better)}
              title={m.fields.betterHint}
              onChange={(e) => updateProperty(p, { better: e.target.value as '' | 'lower' | 'higher' })}
            >
              <option value="">{m.fields.betterNone}</option>
              <option value="lower">{m.fields.betterLower}</option>
              <option value="higher">{m.fields.betterHigher}</option>
            </select>
            <FormulaRow prop={p} properties={data.properties} offer={!filled || isPer(p.name)} />
          </>
        ) : p.type === 'select' ? (
          <CommitInput
            saves={`${p.id}.options`}
            className="cell-input"
            value={p.options.join('; ')}
            placeholder={m.fields.optionsPlaceholder}
            aria-label={named(m.field.options)}
            onCommit={(v) => updateProperty(p, { options: splitOptions(v) })}
          />
        ) : (
          <span className="muted small cell-hint">{m.fields.typeHint[p.type]}</span>
        )}
      </td>
      <td className="weight-cell">
        <span className={filled ? undefined : 'muted'}>
          {filled}/{data.products.length}
        </span>
      </td>
      <td>
        <span className="row-actions">
          {canEdit && (
            <button
              className="icon-btn sm"
              aria-label={named(m.common.delete)}
              title={m.common.delete}
              onClick={async () => {
                if (await confirm({ title: m.fields.deleteTitle(p.name), text: m.fields.deleteText, confirmLabel: m.common.delete, danger: true }))
                  await deleteProperty(p)
              }}
            >
              <Glyph name="trash" />
            </button>
          )}
        </span>
      </td>
    </tr>
  )
}

const SIGN: Record<Formula['op'], string> = { '/': '÷', '*': '×', '+': '+', '-': '−' }

/** A new unit; a price divided follows it from € to ct and back, unless its factor is someone's own. */
function withUnit(p: PropertyDef, unit: string): Partial<PropertyDef> {
  const f = p.formula
  const follows = f && f.a === 'price' && f.op === '/' && f.factor === priceFactor(p)
  return follows ? { unit, formula: { ...f, factor: priceFactor({ ...p, unit }) } } : { unit }
}

/** A number field's calculation, offered (`offer`) where one makes sense (src/domain/formula.ts): two parts, how they are combined and, for × and ÷, a factor. */
function FormulaRow({ prop: p, properties, offer }: { prop: PropertyDef; properties: PropertyDef[]; offer: boolean }) {
  const { m, fmt } = useI18n()
  const canEdit = useCanEdit()
  const named = (what: string) => `${what}: ${p.name}`
  const f = p.formula
  // A field others are worked out from stays one that is filled in.
  const used = properties.some((x) => x.formula?.a === p.id || x.formula?.b === p.id)
  if (!f) {
    const start = used || !offer || !canEdit ? null : startFormula(p, properties)
    if (!start) return null
    return (
      <span className="rule-cell formula-cell">
        <button
          className="link-btn small"
          title={m.fields.calculateHint}
          aria-label={named(m.fields.calculate)}
          onClick={() => updateProperty(p, { formula: start, ...(p.unit || start.factor !== 1 ? {} : { unit: '€' }) })}
        >
          <Glyph name="plus" /> {m.fields.calculate}
        </button>
      </span>
    )
  }
  const set = (patch: Partial<Formula>) => {
    const next = { ...f, ...patch }
    // Cents only when a price is divided; a sum has no factor.
    if (patch.op) next.factor = patch.op === '+' || patch.op === '-' ? 1 : patch.op === '/' && f.op !== '/' && next.a === 'price' ? priceFactor(p) : f.factor
    return updateProperty(p, { formula: next })
  }
  const part = (key: 'a' | 'b', label: string) => (
    <select className="cell-select" disabled={!canEdit} value={f[key]} aria-label={named(label)} onChange={(e) => set({ [key]: e.target.value })}>
      <option value="price">{m.field.price} (€)</option>
      {formulaParts(p, properties).map((x) => (
        <option key={x.id} value={x.id}>
          {x.name}
          {x.unit ? ` (${x.unit})` : ''}
        </option>
      ))}
    </select>
  )
  return (
    <span className="rule-cell formula-cell">
      <span className="muted">=</span>
      {part('a', m.fields.partA)}
      <select
        className="cell-select"
        disabled={!canEdit}
        value={f.op}
        aria-label={named(m.fields.operation)}
        onChange={(e) => set({ op: e.target.value as Formula['op'] })}
      >
        {FORMULA_OPS.map((o) => (
          <option key={o} value={o}>
            {SIGN[o]}
          </option>
        ))}
      </select>
      {part('b', m.fields.partB)}
      <span className="formula-end">
        {(f.op === '/' || f.op === '*') && (
          <>
            <span className="muted">×</span>
            <CommitInput
              saves={`${p.id}.formula.factor`}
              className="cell-input num"
              value={plainNumber(f.factor, fmt.decimal)}
              aria-label={named(m.fields.factor)}
              onCommit={(v) => set({ factor: parseNumber(v, fmt.decimal) || 1 })}
            />
          </>
        )}
        {canEdit && (
          <button
            className="icon-btn sm"
            aria-label={named(m.fields.removeFormula)}
            title={m.fields.removeFormula}
            onClick={() => updateProperty(p, { formula: null })}
          >
            <Glyph name="close" />
          </button>
        )}
      </span>
    </span>
  )
}
