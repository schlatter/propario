/**
 * Products and requirements from a table into this comparison: paste an AI's answer, rows copied
 * from Excel, CSV or Markdown, or choose a file. The plan (src/import/merge.ts) shows what is new
 * and what changes; only what stays ticked is saved. Requirements come after the products, so
 * their checks find the fields the products brought.
 */
import { hostOf, written } from '../domain/values'
import { isFavorite, statusOf } from '../domain/verdict'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { mergeProducts } from '../db/repo'
import { isDemo } from '../demo'
import { loadProductImage } from '../images'
import { makeProperty } from '../db/factories'
import type { Product, PropertyDef } from '../db/types'
import { answerTables, type AnswerTables } from '../domain/ai-export'
import { formatValue, productName } from '../domain/display'
import { useI18n } from '../i18n'
import { fieldFor } from '../domain/page-import'
import { levelOf, opText } from '../domain/requirements'
import { fieldKey, planRules } from '../domain/start'
import type { DraftRequirement, Grid } from '../import/excel'
import { norm } from '../import/normalize'
import {
  checkedFields,
  fieldsToSave,
  keptDrafts,
  knownRequirements,
  onlyForNew,
  planMerge,
  planRequirements,
  previewProducts,
  savesColumn,
  type MergeChange,
  type MergeColumn,
  type MergePlan,
  type ProductPreview,
  type Standing,
} from '../import/merge'
import { readTableFile, TABLE_FILES } from '../import/read-file'
import { textToGrids } from '../import/table-text'
import { productTargetFor, reqTargetFor, type FieldTarget } from '../import/synonyms'
import { rolesOf } from '../sync'
import { useToast } from '../ui/Dialog'
import { InfoTip } from '../ui/InfoTip'
import { Glyph } from '../ui/Glyph'
import { CheckMark, MustNot } from '../ui/Marks'
import { MergeCriteria, type LevelChoice } from './MergeCriteria'
import { useProjectData } from './project/useProjectData'
import { PageHeading } from '../ui/PageHeading'

export function MergePage() {
  const { id } = useParams()
  const data = useProjectData(id)
  const role = useLiveQuery(async () => (await rolesOf())[id ?? ''], [id])
  const { m, fmt } = useI18n()
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  // An answer from one's own AI arrives with the link (FindAndAsk.tsx), and with `read` is read at
  // once: the plan below still shows every change before anything is saved.
  const arrived = location.state as { text?: unknown; read?: unknown } | null
  const [text, setText] = useState(() => String(arrived?.text ?? ''))
  const readOnArrival = useRef(arrived?.read === true)
  /** The tables of an AI's answer and which are read; null for the person's own table. */
  const [tables, setTables] = useState<AnswerTables | null>(null)
  const [plan, setPlan] = useState<MergePlan | null>(null)
  /** Requirements the table brings (an AI's answer to the start request has them). */
  const [reqs, setReqs] = useState<DraftRequirement[]>([])
  /** Those the comparison has already: named, not taken. */
  const [known, setKnown] = useState<string[]>([])
  /** The level the person chose for a requirement of the table, by its place; none: as the table says. */
  const [levels, setLevels] = useState<ReadonlyMap<number, LevelChoice>>(new Map())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** What the person unticked: items by index, new fields of columns by key, those of requirements by `fieldKey`. */
  const [skip, setSkip] = useState<Set<number>>(new Set())
  const [skipFields, setSkipFields] = useState<Set<string>>(new Set())
  const [skipOwn, setSkipOwn] = useState<Set<string>>(new Set())
  const [over, setOver] = useState(false)

  /** Shows an answer's tables, as the last render does it: the comparison may still be loading in the first. */
  const showAnswer = useRef<(t: AnswerTables, changed?: 'products' | 'requirements') => void>(() => undefined)
  useEffect(() => {
    if (!data || !readOnArrival.current) return
    readOnArrival.current = false
    showAnswer.current(answerTables(text, isField(data.properties)))
  }, [data, text])

  if (data === undefined) return <main aria-busy="true" />
  if (data === null)
    return (
      <main>
        <div className="empty">{m.common.notFound}</div>
      </main>
    )
  const back = `/p/${data.project.id}`

  /** `changed`: only this kind comes from another table; the ticks of the other stay. */
  const show = (grids: Grid[], changed?: 'products' | 'requirements', answer = false) => {
    const next = planMerge(grids, data.products, data.properties, answer)
    const found = planRequirements(grids, data.rules)
    const there = knownRequirements(grids, data.rules)
    if (changed !== 'requirements') {
      setSkip(new Set())
      setSkipFields(new Set())
    }
    if (changed !== 'products') setLevels(new Map())
    if (!changed) setSkipOwn(new Set())
    setPlan(next)
    setReqs(found)
    setKnown(there)
    setError(next || found.length || there.length ? '' : m.merge.noTable)
  }
  showAnswer.current = (t, changed) => {
    setTables(t)
    show(
      [t.requirements[t.requirement], t.products[t.product]].filter((g) => g !== undefined),
      changed,
      true,
    )
  }
  const readText = () => {
    // The answer it came with is read as one again; anything else is the person's own table.
    if (arrived?.read === true && text === arrived.text) return showAnswer.current(answerTables(text, isField(data.properties)))
    setTables(null)
    show(textToGrids(text))
  }
  const readFile = async (file: File) => {
    setBusy(true)
    setTables(null)
    try {
      show(Object.values(await readTableFile(file)))
    } catch {
      setPlan(null)
      setReqs([])
      setError(m.merge.noTable)
    } finally {
      setBusy(false)
    }
  }

  const fieldName = (key: string) => data.propMap.get(key)?.name ?? plan?.newFields.find((f) => f.key === key)?.name ?? key
  /** Where a column goes, in the words of the comparison. */
  const columnName = (c: MergeColumn) => (c.kind === 'builtin' ? m.importer.target_[c.target as Exclude<FieldTarget, 'property'>] : fieldName(c.target))
  const show1 = (c: MergeChange, v: unknown): string => {
    if (v === undefined || v === null || v === '') return m.merge.empty
    if (c.key === 'values') {
      const prop = data.propMap.get(c.field!)
      return prop ? formatValue(prop, v as Product['values'][string], m, fmt) : typeof v === 'boolean' ? (v ? m.common.yes : m.common.no) : String(v)
    }
    if (c.key === 'price') return fmt.money(v as number)
    if (c.key === 'candidate') return m.candidate[statusOf({ candidate: v as Product['candidate'] })]
    return String(v)
  }
  const label = (c: MergeChange) => (c.key === 'values' ? fieldName(c.field!) : m.importer.target_[c.key as Exclude<FieldTarget, 'property'>])

  // What would be saved with the current ticks.
  const drop = (values: Product['values'] | undefined) => Object.fromEntries(Object.entries(values ?? {}).filter(([k]) => !skipFields.has(k)))
  const chosen = (plan?.items ?? []).map((item, i) => ({ item, i })).filter(({ item, i }) => item.kind !== 'same' && !skip.has(i))
  const adds = chosen.filter(({ item }) => item.kind === 'new').map(({ item }) => ({ ...item.incoming, values: drop(item.incoming.values) }))
  const updates = chosen
    .filter(({ item }) => item.kind === 'update')
    .map(({ item, i }) => {
      const patch = { ...item.patch }
      if (patch.values) {
        patch.values = drop(patch.values)
        if (!Object.keys(patch.values).length) delete patch.values
      }
      return { product: item.existing!, patch, i }
    })
    .filter((u) => Object.keys(u.patch).length)
  const count = (kind: 'new' | 'update' | 'same') => plan?.items.filter((x) => x.kind === kind).length ?? 0
  const kept = keptDrafts(reqs, levels)
  const takenReqs = kept.map((k) => k.draft)
  // Also when the table chosen brings nothing new, so another can be chosen.
  const shown = !!plan || reqs.length + known.length > 0 || (tables !== null && Math.max(tables.requirements.length, tables.products.length) > 1)
  // Fields the person does not want, for the requirements too; of two columns with one name, one may stay.
  const ticked = (plan?.newFields ?? []).filter((f) => !skipFields.has(f.key))
  const keptFields = new Set(ticked.map((f) => fieldKey(f.name)))
  const unwanted = (plan?.newFields ?? []).filter((f) => skipFields.has(f.key)).map((f) => fieldKey(f.name))
  const leaveOut = new Set([...skipOwn, ...unwanted.filter((k) => !keptFields.has(k))])
  const properties = [...data.properties, ...ticked.map(({ key, ...f }) => ({ ...makeProperty(data.project.id, f), id: key }))]
  const preview = previewProducts(plan?.items ?? [], kept, { rules: data.rules, properties, leaveOut })
  const { conditions, fields: asked } = preview.plan
  const checked = checkedFields(conditions)
  const taken = [...adds, ...updates.map((u) => u.patch)]
  const fields = fieldsToSave(ticked, taken, kept, conditions)
  /** A requirement's check as it is saved ("≤ 35 cm", with its field where the name does not say it), or that it is checked by hand. */
  const ruleText = (index: number) => {
    const draft = reqs[index]
    const at = kept.findIndex((k) => k.index === index)
    // One left out keeps its words, so its row stays as it is.
    const own = at < 0 ? planRules([draft], properties, { leaveOut, decimal: fmt.decimal }) : null
    const c = own ? own.conditions[0] : conditions[at]
    // A rule nobody can check is still said, in the table's words.
    if (!c) return [/[\p{L}\p{N}]/u.test(draft.rule ?? '') && draft.rule, m.merge.byHand].filter(Boolean).join(' – ')
    const { target: t } = c
    const field = t.kind === 'property' ? [...properties, ...(own?.fields ?? asked).map((f) => f.record)].find((p) => p.id === t.propertyId) : undefined
    const name = field?.name ?? m.field[t.kind === 'brand' ? 'brand' : 'price']
    const said = ` ${norm(draft.label)} `.includes(` ${norm(name)} `)
    if (c.op === 'isTrue' || c.op === 'isFalse')
      return norm(draft.label) === norm(name) && c.op === 'isTrue' ? '' : `${name}: ${c.op === 'isTrue' ? m.common.yes : m.common.no}`
    // Sign, number and unit stay on one line.
    const limit = [opText(c.op, m), c.value === undefined ? '' : written(c.value, fmt.decimal), field?.unit].filter(Boolean).join('\u00a0')
    return said ? limit : `${name} ${limit}`
  }
  /** The field each requirement asks for. One its table's column brings is ticked there, if at all. */
  const ownFields = new Map(asked.filter((f) => !(f.left && unwanted.includes(fieldKey(f.record.name)))).map((f) => [kept[f.draft].index, f.record.name]))
  // With requirements the columns are folded away. What is saved without having been asked for, and
  // what is not saved, is named beside them.
  const columns = plan?.columns ?? []
  const headers = (of: (c: MergeColumn) => boolean) =>
    columns
      .filter(of)
      .map((c) => c.header || columnName(c))
      .join(', ')
  const beyond = (c: MergeColumn) => !SEEN.has(c.target) && !checked.has(c.target) && (savesColumn(c, taken) || fields.some((f) => f.key === c.target))
  const left = headers((c) => c.kind === 'decision')
  const also = reqs.length ? headers(beyond) : ''
  const unused = reqs.length ? headers((c) => c.kind === 'ignore') : ''
  const aside = [left && m.merge.yours(left), also && m.merge.also(also), unused && m.merge.notUsed(unused)].filter(Boolean)
  const hasMust = preview.requirements.some((q) => levelOf(q.priority) === 'must')
  const hasCriteria = reqs.length + known.length > 0 || data.rules.some((q) => levelOf(q.priority) === 'must')
  // A product the table does not change is shown where there is something it is checked against.
  const listed = preview.products.filter((p) => plan!.items[p.index].kind !== 'same' || hasCriteria)
  /** What the button saves, counted beside it. */
  const saved = new Set([...chosen.filter(({ item }) => item.kind === 'new').map(({ i }) => i), ...updates.map((u) => u.i)])
  const meeting = listed.filter((p) => saved.has(p.index) && p.standing === 'meets').length

  const productRow = ({ index: i, standing, misses, open }: ProductPreview) => {
    const item = plan!.items[i]
    const head = (
      <span className="merge-line">
        <b>{productName(item.existing ?? item.incoming, m.product.unnamed)}</b>
        {item.kind === 'new' && (
          <>
            {item.incoming.price !== null && <span className="muted">{fmt.money(item.incoming.price)}</span>}
            <Sites p={item.incoming} />
            <Decided p={item.incoming} />
          </>
        )}
      </span>
    )
    // What decides its group. What is nice to have and not known is said only where nothing else is
    // open, and what is nice to have and missing is left to the comparison.
    const says = [
      ...misses.map((q) => ({ q, result: 'fail' as const })),
      ...open.filter((q) => standing === 'meets' || levelOf(q.priority) === 'must').map((q) => ({ q, result: 'unknown' as const })),
    ]
    return (
      <li key={i} className={`merge-item ${item.kind}`}>
        {item.kind === 'same' ? (
          <div className="check">
            {head}
            <span className="muted small">{m.merge.isSame}</span>
          </div>
        ) : (
          <label className="check">
            <input type="checkbox" checked={!skip.has(i)} onChange={() => toggle(skip, i, setSkip)} />
            {item.kind === 'update' && <span className="pill upd">{m.merge.isUpdate}</span>}
            {head}
          </label>
        )}
        {says.length > 0 && (
          <ul className="merge-says small">
            {says.slice(0, SAYS).map(({ q, result }) => (
              <li key={q.id}>
                <CheckMark result={result} /> {q.label} <MustNot p={q.priority} />
              </li>
            ))}
            {says.length > SAYS && <li>{m.merge.more(says.length - SAYS)}</li>}
          </ul>
        )}
        {item.kind === 'update' && (
          <ul className="merge-changes">
            {item.changes
              .filter((c) => !(c.field && skipFields.has(c.field)))
              .map((c, j) => (
                <li key={j}>
                  <span className="muted">{label(c)}:</span> <s>{show1(c, c.from)}</s> → <span>{show1(c, c.to)}</span>
                </li>
              ))}
          </ul>
        )}
      </li>
    )
  }

  const apply = async () => {
    setBusy(true)
    try {
      const added = await mergeProducts(data.project.id, fields, adds, updates, takenReqs, leaveOut)
      // Each new product's page is read once, as for a pasted link: picture and the values still
      // empty come from the shop; what the table said stays. One after the other, in the background.
      // The demo reads no page, only what the address itself says, and so announces none.
      const withPage = added.filter((p) => p.url)
      void (async () => {
        for (const p of withPage) await loadProductImage(p).catch(() => undefined)
      })()
      toast(`${m.merge.done(adds.length, updates.length, takenReqs.length)}${withPage.length && !isDemo() ? ` ${m.merge.reading}` : ''}`)
      // Back to the table as it was left, with its filters; a direct visit goes to the comparison.
      if (location.key !== 'default') navigate(-1)
      else navigate(back)
    } finally {
      setBusy(false)
    }
  }
  const toggle = <T,>(set: Set<T>, value: T, apply: (s: Set<T>) => void) => {
    const next = new Set(set)
    if (next.has(value)) next.delete(value)
    else next.add(value)
    apply(next)
  }

  return (
    <main className="merge-page">
      <div className="page-head">
        <Link to={back} className="btn ghost sm">
          <Glyph name="chevronLeft" /> {data.project.name}
        </Link>
        <PageHeading title={m.merge.title} of={data.project.name} />
        {shown && role !== 'viewer' && (
          <button
            type="button"
            className="btn ghost merge-other"
            onClick={() => {
              setTables(null)
              setPlan(null)
              setReqs([])
              setKnown([])
            }}
          >
            {m.merge.another}
          </button>
        )}
      </div>
      {role === 'viewer' ? (
        <p className="notice info">{m.share.readOnly}</p>
      ) : !shown ? (
        <div
          className={`stack merge-input${over ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setOver(false)
            const f = e.dataTransfer.files[0]
            if (f) void readFile(f)
          }}
        >
          <p className="muted">
            {m.merge.intro} <InfoTip text={m.merge.introHint} />
          </p>
          <label className="field">
            <span>{m.merge.paste}</span>
            <textarea
              className="textarea merge-text"
              rows={10}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={m.merge.placeholder}
              spellCheck={false}
            />
          </label>
          {error && (
            <p className="small pimg-error" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button type="button" className="btn primary" disabled={!text.trim() || busy} onClick={readText}>
              {m.merge.read}
            </button>
            <label className="btn">
              <Glyph name="upload" /> {m.merge.chooseFile}
              <input
                type="file"
                accept={TABLE_FILES}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void readFile(f)
                }}
              />
            </label>
          </div>
        </div>
      ) : (
        <div className="stack">
          {plan && count('new') < plan.items.length && <p role="status">{m.merge.summary(count('new'), count('update'), count('same'))}</p>}
          <div className="grid-2 merge-tables">
            {tables && tables.requirements.length > 1 && (
              <TableChoice
                label={m.merge.requirementTable}
                grids={tables.requirements}
                name={(row, col) => row[col('label', reqTargetFor)]?.w ?? ''}
                value={tables.requirement}
                onChange={(requirement) => showAnswer.current({ ...tables, requirement }, 'requirements')}
              />
            )}
            {tables && tables.products.length > 1 && (
              <TableChoice
                label={m.merge.productTable}
                grids={tables.products}
                name={(row, col) => {
                  const cell = (target: FieldTarget) => row[col(target, productTargetFor)]
                  return productName({ brand: cell('brand')?.w ?? '', model: cell('model')?.w ?? '' }, '') || hostOf(cell('url')?.link ?? cell('url')?.w ?? '')
                }}
                value={tables.product}
                onChange={(product) => showAnswer.current({ ...tables, product }, 'products')}
              />
            )}
          </div>
          <div className={hasCriteria && plan ? 'merge-two' : 'stack'}>
            <MergeCriteria
              rules={data.rules}
              drafts={reqs}
              levels={levels}
              onLevel={(i, level) => {
                const next = new Map(levels)
                if (level) next.set(i, level)
                else next.delete(i)
                setLevels(next)
              }}
              ruleText={ruleText}
              known={known}
              requirements={preview.requirements}
              products={listed}
            >
              {(i) =>
                ownFields.has(i) && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!skipOwn.has(fieldKey(ownFields.get(i)!))}
                      onChange={() => toggle(skipOwn, fieldKey(ownFields.get(i)!), setSkipOwn)}
                    />{' '}
                    {m.merge.createField(ownFields.get(i)!)}
                  </label>
                )
              }
            </MergeCriteria>
            {plan && (
              <div className="stack">
                {(hasMust ? STANDINGS : [null]).map((standing) => {
                  const group = standing ? listed.filter((p) => p.standing === standing) : listed
                  return group.length ? (
                    <section key={standing ?? 'all'} className="panel merge-group" aria-labelledby={`merge-${standing ?? 'all'}`}>
                      <h2 id={`merge-${standing ?? 'all'}`}>
                        {standing && <CheckMark result={standing === 'meets' ? 'pass' : standing === 'fails' ? 'fail' : 'unknown'} />}
                        {`${standing ? m.check[STANDING_TEXT[standing]] : m.merge.items} (${group.length})`}
                      </h2>
                      <ul className="merge-items">{group.map(productRow)}</ul>
                    </section>
                  ) : null
                })}
                {!hasCriteria && count('same') > 0 && <p className="muted small">{m.merge.unchanged(count('same'))}</p>}
                {aside.map((text) => (
                  <p key={text} className="muted small merge-aside">
                    {text}
                  </p>
                ))}
                {/* Which column goes where: of an AI's answer it is what was asked for, so it can wait. */}
                <details className="panel merge-fields" open={!reqs.length}>
                  <summary>{`${m.merge.columns} (${plan.columns.filter((c) => c.kind !== 'decision').length})`}</summary>
                  <ul className="merge-columns">
                    {plan.columns.map((c, i) =>
                      c.kind === 'decision' ? null : (
                        <li key={i}>
                          <b>{c.header}</b> {(c.kind === 'new' || c.kind === 'ignore' || norm(columnName(c)) !== norm(c.header)) && '→ '}
                          {c.kind === 'builtin' ? (
                            <>
                              {norm(columnName(c)) !== norm(c.header) && columnName(c)}
                              {onlyForNew(c.target) && plan.items.some((item) => item.existing) && <span className="muted"> ({m.merge.onlyNew})</span>}
                            </>
                          ) : c.kind === 'field' ? (
                            norm(columnName(c)) !== norm(c.header) && columnName(c)
                          ) : c.kind === 'new' ? (
                            <label className="check">
                              <input type="checkbox" checked={!skipFields.has(c.target)} onChange={() => toggle(skipFields, c.target, setSkipFields)} />{' '}
                              {m.merge.createField(fieldName(c.target))}
                            </label>
                          ) : (
                            <span className="muted">{m.merge.unused}</span>
                          )}
                        </li>
                      ),
                    )}
                  </ul>
                </details>
              </div>
            )}
          </div>
          <div className="sticky-actions">
            {!isDemo() && adds.some((p) => p.url) && <p className="muted small merge-reads">{m.merge.willRead}</p>}
            <button type="button" className="btn primary" disabled={busy || !(adds.length + updates.length + takenReqs.length)} onClick={apply}>
              {m.merge.apply(adds.length, updates.length, takenReqs.length)}
            </button>
            {hasMust && saved.size > 0 && (
              <span className="small" role="status">
                {m.merge.meeting(meeting, saved.size)}
              </span>
            )}
            {!(count('new') + count('update') + reqs.length) && <span className="muted">{m.merge.nothing}</span>}
          </div>
        </div>
      )}
    </main>
  )
}

/** The groups of products, the best first, in the words the comparison has for them. */
const STANDINGS: Standing[] = ['meets', 'open', 'fails']
const STANDING_TEXT = { meets: 'eligible', open: 'open', fails: 'blocked' } as const

/** More than this about one product is counted: a table may bring hundreds of requirements. */
const SAYS = 5

/** What a product's row shows by itself, wherever the columns are named. */
const SEEN = new Set(['url', 'brand', 'model', 'price', 'imageUrl'])

/** Where a new product's picture and details are read once it is saved: no site is asked unseen. */
function Sites({ p }: { p: Product }) {
  const { m } = useI18n()
  const shop = hostOf(p.url)
  const picture = hostOf(p.imageUrl)
  return (
    <>
      {shop && <span className="muted small">{shop}</span>}
      {picture && picture !== shop && (
        <span className="muted small">
          {m.field.image}: {picture}
        </span>
      )}
    </>
  )
}

/** What a table decides about a new product, with the marks used elsewhere and what comes with each: nothing is decided unseen. */
function Decided({ p }: { p: Product }) {
  const { m, fmt } = useI18n()
  const status = statusOf(p)
  const { date, price, note } = p.purchase
  const lines = [
    {
      key: 'selection',
      marks: (
        <>
          {status !== 'open' && <span className={`pill ${status === 'excluded' ? 'excl' : 'checked'}`}>{m.candidate[status]}</span>}
          {isFavorite(p) && (
            <span className="pill fav">
              <Glyph name="star" /> {m.verdict.favorite}
            </span>
          )}
        </>
      ),
      marked: status !== 'open' || isFavorite(p),
      // A reason without an exclusion says what it is.
      text: [status === 'excluded' || !p.exclusionReason ? p.exclusionReason : `${m.field.exclusionReason}: ${p.exclusionReason}`],
    },
    { key: 'rank', text: [p.favoriteRank !== null && `${m.field.favoriteRank}: ${fmt.number(p.favoriteRank)}`] },
    {
      key: 'purchase',
      marks: p.purchase.status !== 'none' && <span className="pill pass">{m.purchase[p.purchase.status]}</span>,
      marked: p.purchase.status !== 'none',
      text: [date && fmt.date(date), price !== null && fmt.money(price), note],
    },
    { key: 'foundBy', text: [p.foundBy && `${m.field.foundBy}: ${p.foundBy}`] },
  ].filter((l) => l.marked || l.text.some(Boolean))
  return lines.map((l) => (
    <span key={l.key} className="merge-decided">
      {l.marks} {l.text.filter(Boolean).join(', ')}
    </span>
  ))
}

const isField = (properties: PropertyDef[]) => (header: string) => fieldFor(properties, header) !== undefined

/** Which of an answer's tables is read, each named by its first row; numbered only where two would read the same. */
function TableChoice(props: {
  label: string
  grids: Grid[]
  name: (row: Grid[number], col: <T>(target: T, of: (header: string) => T | null) => number) => string
  value: number
  onChange: (i: number) => void
}) {
  const { m } = useI18n()
  const texts = props.grids.map((g) =>
    m.merge.tableOption(
      props.name(g[1], (target, of) => g[0].findIndex((c) => of(c?.w ?? '') === target)),
      g.length - 1,
    ),
  )
  return (
    <label className="field merge-table">
      <span>{props.label}</span>
      <select className="select" value={props.value} onChange={(e) => props.onChange(Number(e.target.value))}>
        {texts.map((text, i) => (
          <option key={i} value={i}>
            {texts.indexOf(text) === texts.lastIndexOf(text) ? text : `${i + 1}. ${text}`}
          </option>
        ))}
      </select>
    </label>
  )
}
