import { inUse } from '../../domain/purchase'
import { useLoadImages } from './useLoadImages'
import { ExportChoice } from '../../ui/ExportChoice'
import { exportComparison } from '../../hooks'
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { deleteProduct, reorder, setProductValue, updateProduct, updateProject } from '../../db/repo'
import { STATUSES, type Product, type PropertyDef, type Requirement, type Status, type TableView } from '../../db/types'
import { compareKeys, displayName, exclusionText, formatValue, isNew, productName, sortKey } from '../../domain/display'
import { cellCheck, levelOf, opText, requirementsByColumn } from '../../domain/requirements'
import { priceHint, type PriceHint } from '../../domain/offers'
import { compileQuery } from '../../domain/query'
import { queryFields } from '../../domain/query-fields'
import { useSession } from '../../session'
import { places } from '../../domain/duel'
import { Medal } from '../../ui/Medal'
import { reviewSummary } from '../../domain/reviews'
import { numberIn } from '../../domain/page-import'
import { coerceValue, daysSince, hostOf, isTyped, parsePrice, safeHref, STALE_DAYS, written } from '../../domain/values'
import { fieldUnit } from '../../import/normalize'
import { useI18n, type Formatters } from '../../i18n'
import type { Messages } from '../../i18n/en'
import { applyProductPage, productImage, readProductPage } from '../../images'
import { useConfirm, useToast } from '../../ui/Dialog'
import { Glyph, type GlyphName } from '../../ui/Glyph'
import { CheckMark, RequirementBars, Stars } from '../../ui/Marks'
import { Menu } from '../../ui/Menu'
import { Thumb } from '../../ui/Thumb'
import { useUsers } from '../../users'
import { useCanEdit } from '../../ui/canEdit'
import { EditableCell } from './EditableCell'
import { QuickAdd } from './QuickAdd'
import { isCalculated } from '../../domain/formula'
import type { ProjectData } from './useProjectData'
import { isFavorite, statusOf, statusPatch, tally } from '../../domain/verdict'
import { FavoriteToggle, VerdictCell } from './Verdict'
import { MoveDialog } from './MoveDialog'

interface Col {
  id: string
  label: string
  unit?: string
  width: number
  /** Optional columns are hidden automatically while no product has a value. */
  optional?: boolean
  has?: (p: Product) => boolean
  sort: (p: Product) => number | string | null
  render: (p: Product) => ReactNode
  align?: 'right' | 'center'
}

/** Colour of the selection: open grey, favourite green, excluded red. */
export const PILL: Record<Status, string> = { open: '', checked: 'checked', excluded: 'excl' }
/** The selection as a symbol in the table; its name is in the menu, the tooltip and the accessible name. */
export const STATUS_GLYPH: Record<Status, GlyphName> = { open: 'circle', checked: 'check', excluded: 'cross' }

/** Quick filters on when the address names none: only products still in the running. */
const DEFAULT_CHIPS = 'eligible'

/** Appends a field to a query, quoted when it has spaces or signs: `… AND "Offene Mitte" `. */
function addClause(query: string, name: string): string {
  const field = /^[\p{L}\p{N}_.-]+$/u.test(name) ? name : `"${name.replace(/"/g, '')}"`
  return `${query.trim() ? `${query.trim()} AND ` : ''}${field} `
}

/** Narrowest and widest width a column gets from double-clicking its edge. */
const MIN_COL = 60
const MAX_FIT = 360
/** Matches the phone rules in app.css; there the product column is 148 px, folded 52 px. */
const PHONE = '(max-width: 600px)'
/** Folding only pays off when the table stays wider than the screen afterwards; otherwise it
 *  would snap back to the left edge and unfold at once. */
const FOLDED_BY = 96

export function ProductTable({
  data,
  selection,
  setSelection,
  onOpen,
  canEdit = true,
  onOrder,
  onFields,
  starting = false,
  ownView,
  onOwnView,
}: {
  data: ProjectData
  selection: Set<string>
  setSelection: (s: Set<string>) => void
  onOpen: (id: string) => void
  /** Viewers can select and compare, but not update or delete. */
  canEdit?: boolean
  /** The rows as shown (filtered and sorted), so the details can step through them in this order. */
  onOrder?: (ids: string[]) => void
  /** Opens the comparison's fields, where columns are added and changed. */
  onFields?: () => void
  /** The start card is open and has its own field for candidates: no second one floats over it. */
  starting?: boolean
  /** What a viewer changed about the table, for themselves; it lasts while the comparison is open. */
  ownView?: Partial<TableView>
  onOwnView?: (view: Partial<TableView>) => void
}) {
  const { m, fmt } = useI18n()
  const navigate = useNavigate()
  const { project, products, properties } = data
  /** How the table looks is kept with the comparison by those who may change it; a viewer changes it only for themselves. */
  const view = canEdit ? project.tableView : { ...project.tableView, ...ownView }
  const saveView = async (patch: Partial<TableView>) => {
    if (canEdit) await updateProject(project.id, { tableView: { ...view, ...patch } })
    else onOwnView?.({ ...ownView, ...patch })
  }
  const [filter, setFilter] = useState('')
  // Filters live in the address, so a filtered view can be reloaded and shared:
  // `chips` are the quick toggles, `q` the advanced query (src/domain/query.ts).
  const [params, setParams] = useSearchParams()
  const setParam = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  // Without a choice in the address, only products still in the running show: excluded ones and
  // those failing a must criterion would only distract. Switching every chip off is kept as "none".
  const chips = new Set((params.get('chips') ?? DEFAULT_CHIPS).split(',').filter((c) => c && c !== 'none'))
  const toggleChip = (c: string) => {
    const next = new Set(chips)
    if (next.has(c)) next.delete(c)
    else next.add(c)
    setParam('chips', [...next].join(',') || 'none')
  }
  const onlyEligible = chips.has('eligible')
  const query = params.get('q') ?? ''
  const [advanced, setAdvanced] = useState(!!query)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const session = useSession()
  const me = session.state.status === 'signed-in' ? session.state.user.name : ''
  const meId = session.state.status === 'signed-in' ? session.state.user.id : ''
  const fields = useMemo(() => queryFields(properties, (p) => data.summaries.get(p.id), me, meId), [properties, data.summaries, me, meId])
  const compiled = useMemo(() => compileQuery<Product>(query, fields, fmt.decimal), [query, fields, fmt.decimal])
  /** Columns filtered by their requirements' verdict (the values themselves stay as they are). */
  const [reqFilter, setReqFilter] = useState<Record<string, 'pass' | 'fail'>>({})
  /** How many filters narrow the table now (shown on the folded filter button). */
  /** "Only eligible" is on by default; it counts as a filter only while it hides a product. */
  const eligibleHides = products.some((p) => data.summaries.get(p.id)?.blocked || p.candidate === 'excluded')
  const hideBought = view.hideBought ?? false
  const someBought = products.some((p) => p.purchase.status === 'purchased')
  const activeFilters =
    [...chips].filter((c) => c !== 'eligible' || eligibleHides).length +
    (view.hideExcluded ? 1 : 0) +
    (hideBought && someBought ? 1 : 0) +
    (query.trim() ? 1 : 0) +
    Object.keys(reqFilter).length
  /** Every filter off, so whatever was hidden shows again. */
  const showAll = () => {
    setFilter('')
    setReqFilter({})
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('chips', 'none')
        next.delete('q')
        return next
      },
      { replace: true },
    )
    if (view.hideExcluded || hideBought) void saveView({ hideExcluded: false, hideBought: false })
  }
  const byColumn = useMemo(() => requirementsByColumn(data.rules), [data.rules])
  const tableRef = useRef<HTMLTableElement>(null)
  const [widths, setWidths] = useState<Record<string, number>>({})
  const toast = useToast()
  const users = useUsers()

  // ---- product images ----
  const showThumbs = products.some((p) => productImage(p))
  // On a phone, scrolling sideways folds the product column to its pictures, so more of the data
  // fits; back at the left edge the names return.
  const [picturesOnly, setPicturesOnly] = useState(false)
  const foldOnScroll = (wrap: HTMLDivElement) => {
    if (wrap.scrollLeft <= 0) setPicturesOnly(false)
    else if (!picturesOnly && showThumbs && wrap.scrollLeft > 8 && wrap.scrollWidth - wrap.clientWidth > FOLDED_BY + 8 && window.matchMedia(PHONE).matches)
      setPicturesOnly(true)
  }

  // ---- acting on the selected products ----
  const confirm = useConfirm()
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null)
  const [moving, setMoving] = useState(false)
  const selected = products.filter((p) => selection.has(p.id))
  const selectionImages = useLoadImages(selected)
  /** One shop page after the other – no burst of requests to a shop. */
  const bulkUpdate = async () => {
    const withLink = selected.filter((p) => safeHref(p.url))
    if (!withLink.length) return toast(m.bulk.noLinks)
    let ok = 0
    let prices = 0
    let failed = 0
    setBulk({ done: 0, total: withLink.length })
    for (const [i, p] of withLink.entries()) {
      try {
        const filled = await applyProductPage(p, await readProductPage(p.url))
        ok++
        if (p.price !== null && filled.includes('price')) prices++
      } catch {
        failed++
      }
      setBulk({ done: i + 1, total: withLink.length })
    }
    setBulk(null)
    toast(m.bulk.updated(ok, prices, failed))
  }
  /** Deleting several products asks twice; the second time it names them. */
  const bulkDelete = async () => {
    const n = selected.length
    if (!(await confirm({ title: m.bulk.deleteTitle(n), text: m.bulk.deleteText, confirmLabel: m.common.delete, danger: true }))) return
    const names = selected.map((p) => displayName(p, m)).join(', ')
    if (!(await confirm({ title: m.bulk.deleteAgainTitle, text: m.bulk.deleteAgainText(names), confirmLabel: m.bulk.deleteFinal, danger: true }))) return
    for (const p of selected) await deleteProduct(p)
    setSelection(new Set())
    toast(m.bulk.deleted(n))
  }

  /** Each product's place from the duels (joint when several duelled); empty before any duel. */
  const placeOf = useMemo(() => places(project.rankings, products), [project.rankings, products])
  const ranked = placeOf.size > 0
  /** Sorted by rank unless someone chose otherwise; "manual" is the stored order (rows can move). */
  const sorting: TableView['sort'] = view.sort ?? (ranked ? { column: 'rank', dir: 'asc' } : undefined)

  const columns: Col[] = useMemo(() => {
    const cols: Col[] = [
      {
        id: 'rank',
        label: m.duel.place,
        width: 64,
        align: 'right',
        optional: true,
        has: (p) => placeOf.has(p.id),
        sort: (p) => placeOf.get(p.id) ?? null,
        render: (p) => <span className="cell rank-cell">{placeOf.has(p.id) && <Medal place={placeOf.get(p.id)!} />}</span>,
      },
      {
        id: 'candidate',
        label: m.field.candidate,
        width: 80,
        sort: (p) => ({ checked: 0, open: 1, excluded: 2 })[statusOf(p)],
        render: (p) =>
          !canEdit ? (
            <span className="cell static">
              <span className={`pill icon ${PILL[statusOf(p)]}`} title={m.candidate[statusOf(p)]}>
                <Glyph name={STATUS_GLYPH[statusOf(p)]} />
              </span>
              <span className="sr-only">{m.candidate[statusOf(p)]}</span>
            </span>
          ) : (
            <Menu
              floating
              label={`${m.field.candidate}: ${m.candidate[statusOf(p)]}`}
              className="cell candidate-trigger"
              listClassName="candidate-menu"
              trigger={
                <span className={`pill icon ${PILL[statusOf(p)]}`}>
                  <Glyph name={STATUS_GLYPH[statusOf(p)]} />
                </span>
              }
            >
              {(close) =>
                STATUSES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={statusOf(p) === c}
                    onClick={() => {
                      close()
                      if (c !== statusOf(p)) void updateProduct(p, statusPatch(p, c))
                    }}
                  >
                    <span className={`pill ${PILL[c]}`}>
                      <Glyph name={STATUS_GLYPH[c]} /> {m.candidate[c]}
                    </span>
                  </button>
                ))
              }
            </Menu>
          ),
      },
      {
        id: 'price',
        label: m.field.price,
        width: 108,
        align: 'right',
        sort: (p) => p.price,
        render: (p) => {
          const note = priceNote(priceHint(p, products, project), m, fmt)
          const stale = p.price !== null && (daysSince(p.priceDate) ?? 0) > STALE_DAYS
          return (
            <EditableCell
              saves={`${p.id}.price`}
              kind="number"
              label={m.field.price}
              value={fmt.amount(p.price)}
              spoken={[p.price !== null ? fmt.money(p.price) : p.priceNote, stale ? m.product.priceStale : '', note?.text ?? ''].filter(Boolean).join(' ')}
              onCommit={(v) => {
                const n = parsePrice(v)
                return updateProduct(p, n === null && v.trim() ? { price: null, priceNote: v.trim() } : { price: n })
              }}
              display={
                <span className="price-cell" style={{ padding: 0, minHeight: 0 }}>
                  <span className="price">
                    {stale && <span className="warn-dot" title={`${m.product.priceAsOf(fmt.date(p.priceDate))} · ${m.product.priceStale}`} />}
                    {p.price !== null ? fmt.money(p.price) : p.priceNote}
                  </span>
                  {note && ' '}
                  {note && (
                    <span className={`delta${note.tone ? ` ${note.tone}` : ''}`} title={note.short ? note.text : undefined}>
                      {note.short ?? note.text}
                    </span>
                  )}
                </span>
              }
            />
          )
        },
      },
      {
        id: 'retailer',
        label: m.field.retailer,
        width: 140,
        sort: (p) => p.retailer.toLowerCase() || null,
        render: (p) => (
          <EditableCell
            saves={`${p.id}.retailer`}
            kind="text"
            label={m.field.retailer}
            value={p.retailer}
            onCommit={(v) => updateProduct(p, { retailer: v.trim() })}
          />
        ),
      },
    ]
    if (data.checkable.length) {
      cols.push({
        id: 'checks',
        label: m.field.checks,
        width: 190,
        sort: (p) => {
          const s = data.summaries.get(p.id)!
          return (s.blocked ? 0 : s.qualified ? 2000 : 1000) + (s.fit ?? 0)
        },
        render: (p) => <RequirementBars summary={data.summaries.get(p.id)!} items={data.results(p)} />,
      })
    }
    if (data.checkable.some((r) => levelOf(r.priority) === 'nice')) {
      cols.push({
        id: 'fit',
        label: m.check.fit,
        width: 110,
        align: 'right',
        sort: (p) => data.summaries.get(p.id)!.fit,
        render: (p) => {
          const s = data.summaries.get(p.id)!
          const text = m.check.fitSummary(s.fit, s.fitOpen)
          return (
            <span className="fit-cell" title={`${m.check.fitHint} ${text}`}>
              <span aria-hidden="true">{s.fit !== null ? `${s.fit} %` : '–'}</span>
              {s.fitOpen > 0 && (
                <span className="muted small" aria-hidden="true">
                  {m.check.fitOpen(s.fitOpen)}
                </span>
              )}
              <span className="sr-only">{text}</span>
            </span>
          )
        },
      })
    }
    cols.push({
      id: 'reviews',
      label: m.review.column,
      width: 120,
      align: 'right',
      optional: true,
      has: (p) => reviewSummary(p.reviews, 'product').sources > 0,
      sort: (p) => reviewSummary(p.reviews, 'product').score,
      render: (p) => {
        const s = reviewSummary(p.reviews, 'product')
        if (!s.sources) return null
        return (
          <button type="button" className="cell fit-cell" onClick={() => onOpen(p.id)}>
            <span>{s.score}/100</span>
            <span className="muted small">{m.review.sources(s.sources)}</span>
          </button>
        )
      },
    })
    cols.push({
      id: 'votes',
      label: m.verdict.column,
      width: 140,
      sort: (p) => {
        const t = tally(p)
        return t.like + t.neutral + t.dislike ? t.like - t.dislike : null
      },
      // Everyone's verdicts at a glance, and one's own set right here.
      render: (p) => <VerdictCell product={p} />,
    })
    for (const prop of properties) cols.push(propertyColumn(prop))
    cols.push(
      textCol(
        'comments',
        m.field.comments,
        260,
        (p) => p.comments,
        (p, v) => updateProduct(p, { comments: v }),
        true,
        false,
      ),
      {
        id: 'exclusionReason',
        label: m.field.exclusionReason,
        width: 200,
        optional: true,
        has: (p) => !!(p.exclusionReason || p.exclusionCategory),
        sort: (p) => exclusionText(p, m).toLowerCase() || null,
        render: (p) => (
          <EditableCell
            saves={`${p.id}.exclusionReason`}
            kind="text"
            label={m.field.exclusionReason}
            value={p.exclusionReason}
            className="wrap"
            display={exclusionText(p, m)}
            onCommit={(v) => updateProduct(p, { exclusionReason: v })}
          />
        ),
      },
      textCol(
        'productType',
        m.field.productType,
        140,
        (p) => p.productType,
        (p, v) => updateProduct(p, { productType: v }),
        false,
        true,
      ),
      textCol(
        'variant',
        m.field.variant,
        140,
        (p) => p.variant,
        (p, v) => updateProduct(p, { variant: v }),
        false,
        true,
      ),
      textCol(
        'foundBy',
        m.field.foundBy,
        120,
        (p) => p.foundBy,
        (p, v) => updateProduct(p, { foundBy: v }),
        false,
        true,
      ),
      {
        // When the product was added; entries of the last days also get a blue stripe.
        id: 'foundOn',
        label: m.field.foundOn,
        width: 110,
        sort: (p) => p.createdAt,
        render: (p) => (
          <span className="cell static" title={fmt.dateTime(p.createdAt)}>
            {fmt.date(p.createdAt)}
            {isNew(p.createdAt) && <span className="sr-only">, {m.project.isNew}</span>}
          </span>
        ),
      },
      {
        id: 'purchase',
        label: m.field.purchaseDate,
        width: 130,
        optional: true,
        has: (p) => p.purchase.status !== 'none',
        sort: (p) => p.purchase.date || (p.purchase.status !== 'none' ? '0' : null),
        render: (p) => {
          const text = p.purchase.status === 'none' ? '' : p.purchase.date ? fmt.date(p.purchase.date) : m.purchase[p.purchase.status]
          return (
            <button type="button" className="cell" onClick={() => onOpen(p.id)} aria-label={`${m.field.purchaseDate}: ${text || '—'}`}>
              {text}
            </button>
          )
        },
      },
    )
    return cols

    function textCol(
      id: string,
      label: string,
      width: number,
      get: (p: Product) => string,
      set: (p: Product, v: string) => Promise<void>,
      long: boolean,
      optional: boolean,
    ): Col {
      return {
        id,
        label,
        width,
        optional,
        has: (p) => !!get(p),
        sort: (p) => get(p).toLowerCase() || null,
        render: (p) => (
          <EditableCell
            saves={`${p.id}.${id}`}
            kind={long ? 'longtext' : 'text'}
            label={label}
            value={get(p)}
            className={long ? 'wrap' : ''}
            onCommit={(v) => set(p, v)}
          />
        ),
      }
    }

    function propertyColumn(prop: PropertyDef): Col {
      const isNum = prop.type === 'number' || prop.type === 'rating'
      return {
        id: `prop:${prop.id}`,
        label: prop.name,
        unit: prop.unit,
        width: prop.type === 'boolean' ? 90 : isNum ? 110 : prop.type === 'text' ? 180 : 140,
        align: isNum ? 'right' : prop.type === 'boolean' ? 'center' : undefined,
        sort: (p) => sortKey(p.values[prop.id]),
        render: (p) => <PropertyCell prop={prop} product={p} />,
      }
    }
  }, [m, fmt, properties, data, products, project, onOpen, users, placeOf])

  // Column order chosen by dragging headers (or the arrows in the Columns menu).
  const ordered = useMemo(() => {
    const order = view.columnOrder ?? []
    const rank = (id: string) => {
      const i = order.indexOf(id)
      // The place from the duels is new (0.14.1): first, until someone moves it.
      if (i < 0 && id === 'rank') return -1
      return i < 0 ? order.length : i
    }
    return columns
      .map((c, i) => ({ c, i }))
      .sort((a, b) => rank(a.c.id) - rank(b.c.id) || a.i - b.i)
      .map((x) => x.c)
  }, [columns, view.columnOrder])
  const visibleCols = ordered.filter((c) => !view.hiddenColumns.includes(c.id) && (!c.optional || products.some((p) => c.has!(p))))
  const hideableCols = ordered.filter((c) => !c.optional || products.some((p) => c.has!(p)))

  const moveColumn = (id: string, targetId: string, after: boolean) => {
    if (id === targetId) return
    const ids = ordered.map((c) => c.id).filter((x) => x !== id)
    ids.splice(ids.indexOf(targetId) + (after ? 1 : 0), 0, id)
    void saveView({ columnOrder: ids })
  }
  const moveColumnBy = (id: string, step: -1 | 1, among: Col[] = visibleCols) => {
    const i = among.findIndex((c) => c.id === id)
    const target = among[i + step]
    if (target) moveColumn(id, target.id, step === 1)
  }
  const [colDrag, setColDrag] = useState<{ id: string; target: string | null; after: boolean } | null>(null)
  const headRef = useRef<HTMLTableRowElement>(null)
  const colDragOver = (clientX: number, id: string) => {
    const ths = [...(headRef.current?.querySelectorAll<HTMLTableCellElement>('th[data-col]') ?? [])]
    for (const th of ths) {
      const r = th.getBoundingClientRect()
      if (clientX < r.left + r.width / 2) return setColDrag({ id, target: th.dataset.col!, after: false })
    }
    const last = ths[ths.length - 1]
    if (last) setColDrag({ id, target: last.dataset.col!, after: true })
  }

  // ---- filter & sort ----
  const q = filter.trim().toLowerCase()
  let rows = products.filter((p) => {
    if (view.hideExcluded && p.candidate === 'excluded') return false
    if (hideBought && p.purchase.status === 'purchased') return false
    if (onlyEligible && (data.summaries.get(p.id)?.blocked || p.candidate === 'excluded')) return false
    if (chips.has('fav') && !isFavorite(p, meId)) return false
    if (chips.has('new') && !isNew(p.createdAt)) return false
    if (chips.has('mine') && (!me || p.foundBy !== me)) return false
    if (compiled.ok && !compiled.test(p)) return false
    for (const [col, want] of Object.entries(reqFilter)) {
      const reqs = byColumn.get(col)
      if (reqs && cellCheck(reqs, p, data.propMap) !== want) return false
    }
    if (!q) return true
    const hay = [p.brand, p.model, p.retailer, p.comments, p.productType, p.variant, exclusionText(p, m), ...Object.values(p.values).map(String)]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
  if (sorting && sorting.column !== 'manual') {
    const dir = sorting.dir === 'asc' ? 1 : -1
    if (sorting.column === 'name')
      rows = [...rows].sort((a, b) => compareKeys(productName(a, '').toLowerCase() || null, productName(b, '').toLowerCase() || null, dir))
    else {
      const col = columns.find((c) => c.id === sorting.column)
      if (col) rows = [...rows].sort((a, b) => compareKeys(col.sort(a), col.sort(b), dir))
    }
  }

  const rowIds = rows.map((r) => r.id).join(',')
  useEffect(() => onOrder?.(rowIds ? rowIds.split(',') : []), [rowIds, onOrder])

  const toggleSort = (column: string) => {
    const s = sorting
    // Ascending, descending, then back to the rank – or, from the rank itself, the manual order.
    const off: TableView['sort'] = ranked && column === 'rank' ? { column: 'manual', dir: 'asc' } : undefined
    const next: TableView['sort'] = !s || s.column !== column ? { column, dir: 'asc' } : s.dir === 'asc' ? { column, dir: 'desc' } : off
    void saveView({ sort: next })
  }

  const widthOf = (id: string, fallback: number) => widths[id] ?? view.columnWidths[id] ?? fallback

  /**
   * Double-click on a column's edge: the narrowest width that shows header and values in one
   * line. The browser lays the table out once without fixed widths and wrapping, the width is
   * read off, everything is put back – in the same frame, so nothing flickers. Long texts are
   * capped so they wrap readably instead of stretching the table.
   */
  const autoFit = (id: string) => {
    const table = tableRef.current
    const col = table?.querySelector<HTMLTableColElement>(`col[data-col="${CSS.escape(id)}"]`)
    const th = table?.querySelector<HTMLTableCellElement>(`th[data-fit="${CSS.escape(id)}"]`)
    if (!table || !col || !th) return
    const before = col.style.width
    table.classList.add('measuring')
    col.style.width = 'auto'
    const natural = Math.ceil(th.getBoundingClientRect().width)
    col.style.width = before
    table.classList.remove('measuring')
    const w = Math.max(MIN_COL, Math.min(MAX_FIT, natural))
    setWidths((s) => ({ ...s, [id]: w }))
    void saveView({ columnWidths: { ...view.columnWidths, [id]: w } })
  }

  /** "≤ 40" for the header of a column with requirement rules. */
  const ruleLabel = (reqs: Requirement[]) =>
    reqs.map((r) => `${opText(r.condition!.op, m)}${r.condition!.value !== undefined ? ` ${written(r.condition!.value, fmt.decimal)}` : ''}`).join(' · ')
  const cycleFilter = (col: string) =>
    setReqFilter((f) => {
      const next = { ...f }
      if (!f[col]) next[col] = 'pass'
      else if (f[col] === 'pass') next[col] = 'fail'
      else delete next[col]
      return next
    })

  const allSelected = rows.length > 0 && rows.every((r) => selection.has(r.id))

  // ---- selecting rows, as lists on a computer do ----
  /** The row picked last: where a range starts. */
  const anchor = useRef('')
  /** Switches one row; with `range`, every row shown from the anchor to it follows the same way. */
  const pick = (id: string, range: boolean) => {
    const to = rows.findIndex((r) => r.id === id)
    const from = range && selection.size ? rows.findIndex((r) => r.id === anchor.current) : -1
    const on = !selection.has(id)
    const next = new Set(selection)
    // Only rows on screen: a filtered-out product is never selected by a range.
    for (const r of from < 0 ? [rows[to]] : rows.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      if (on) next.add(r.id)
      else next.delete(r.id)
    }
    anchor.current = id
    setSelection(next)
  }
  /** Ctrl, ⌘ or Shift on a row selects it instead of what is under the pointer. Links keep their
   *  own meaning (new tab or window), and so do fields being typed in and the checkbox itself. */
  const picksRow = (e: MouseEvent<HTMLTableRowElement>) => {
    const target = e.target as Element
    // An open menu is a choice of its own; what is rendered outside the row only bubbles through it.
    return (e.ctrlKey || e.metaKey || e.shiftKey) && e.currentTarget.contains(target) && !target.closest('a, input, textarea, select, .menu-list')
  }

  // ---- moving rows (drag the handle, or arrow keys on it) ----
  // The table order is the stored order; while a column sorts the table, rows cannot be moved.
  const canMove = !sorting || sorting.column === 'manual'
  const tbodyRef = useRef<HTMLTableSectionElement>(null)
  const [drag, setDrag] = useState<{ id: string; target: string | null; after: boolean } | null>(null)
  const moveTo = (id: string, targetId: string, after: boolean) => {
    if (id === targetId) return
    const moving = products.find((p) => p.id === id)
    if (!moving) return
    const list = products.filter((p) => p.id !== id)
    const idx = list.findIndex((p) => p.id === targetId) + (after ? 1 : 0)
    list.splice(idx, 0, moving)
    void reorder('products', list)
  }
  const dragOver = (clientY: number) => {
    if (!drag || !tbodyRef.current) return
    const trs = [...tbodyRef.current.querySelectorAll<HTMLTableRowElement>('tr[data-id]')]
    if (clientY < 48) window.scrollBy(0, -12)
    else if (clientY > window.innerHeight - 48) window.scrollBy(0, 12)
    for (const tr of trs) {
      const r = tr.getBoundingClientRect()
      if (clientY < r.top + r.height / 2) return setDrag({ ...drag, target: tr.dataset.id!, after: false })
    }
    const last = trs[trs.length - 1]
    if (last) setDrag({ ...drag, target: last.dataset.id!, after: true })
  }
  const moveByKey = (p: Product, key: string) => {
    const i = rows.findIndex((r) => r.id === p.id)
    if (key === 'ArrowUp' && i > 0) moveTo(p.id, rows[i - 1].id, false)
    else if (key === 'ArrowDown' && i < rows.length - 1) moveTo(p.id, rows[i + 1].id, true)
    else return false
    return true
  }

  return (
    <>
      <div className="toolbar" style={{ marginBottom: 12 }}>
        {canEdit && products.length > 0 && !starting && <QuickAdd data={data} onOpen={onOpen} />}
        <label className="search">
          <Glyph name="search" />
          <span className="sr-only">{m.project.filterPlaceholder}</span>
          <input className="input" type="search" placeholder={m.project.filterPlaceholder} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </label>
        {/* On phones the quick filters fold away behind one button that counts the active ones. */}
        <button
          type="button"
          className="btn sm filter-toggle"
          aria-expanded={filtersOpen}
          aria-controls="filter-chips"
          aria-label={activeFilters ? m.filter.toggleActive(activeFilters) : m.filter.toggle}
          title={m.filter.toggle}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <Glyph name="filter" />
          {activeFilters > 0 && <span className="filter-count">{activeFilters}</span>}
        </button>
        <div id="filter-chips" className={`chips filter-chips${filtersOpen ? ' open' : ''}`} role="group" aria-label={m.filter.quick}>
          <button type="button" className="chip toggle" aria-pressed={chips.has('fav')} onClick={() => toggleChip('fav')}>
            {m.filter.fav}
          </button>
          <button type="button" className="chip toggle" aria-pressed={chips.has('new')} onClick={() => toggleChip('new')}>
            {m.filter.new}
          </button>
          {me && (
            <button type="button" className="chip toggle" aria-pressed={chips.has('mine')} onClick={() => toggleChip('mine')}>
              {m.filter.mine}
            </button>
          )}
          <button type="button" className="chip toggle" aria-pressed={onlyEligible} onClick={() => toggleChip('eligible')}>
            {m.project.onlyEligible}
          </button>
          <button type="button" className="chip toggle" aria-pressed={view.hideExcluded} onClick={() => saveView({ hideExcluded: !view.hideExcluded })}>
            {m.project.hideExcluded}
          </button>
          {someBought && (
            <button type="button" className="chip toggle" aria-pressed={hideBought} onClick={() => saveView({ hideBought: !hideBought })}>
              {m.project.hideBought}
            </button>
          )}
          <button
            type="button"
            className="chip toggle advanced"
            aria-expanded={advanced}
            aria-controls="advanced-filter"
            onClick={() => setAdvanced(!advanced)}
          >
            {m.filter.advanced}
            {query && !advanced ? ' •' : ''}
          </button>
        </div>
        <span className="spacer" />
        <Menu label={m.project.columns} trigger={<Glyph name="columns" />} className="btn sm icon-only" scroll>
          {(close) => [
            // A column of one's own is a field: added and changed where the fields are. First, as the
            // list of columns below is long.
            canEdit && onFields && (
              <button
                key="fields"
                type="button"
                onClick={() => {
                  close()
                  onFields()
                }}
              >
                <Glyph name="edit" /> {m.fields.edit}
              </button>
            ),
            canEdit && onFields && <hr key="fields-line" />,
            ...hideableCols.map((c, i) => (
              <div className="col-row" key={c.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={!view.hiddenColumns.includes(c.id)}
                    onChange={(e) =>
                      saveView({
                        hiddenColumns: e.target.checked ? view.hiddenColumns.filter((x) => x !== c.id) : [...view.hiddenColumns, c.id],
                      })
                    }
                  />
                  {c.label}
                </label>
                <button
                  type="button"
                  className="icon-btn sm"
                  disabled={i === 0}
                  aria-label={`${m.reorder.up}: ${c.label}`}
                  title={m.reorder.up}
                  onClick={() => moveColumnBy(c.id, -1, hideableCols)}
                >
                  <Glyph name="up" />
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  disabled={i === hideableCols.length - 1}
                  aria-label={`${m.reorder.down}: ${c.label}`}
                  title={m.reorder.down}
                  onClick={() => moveColumnBy(c.id, 1, hideableCols)}
                >
                  <Glyph name="down" />
                </button>
              </div>
            )),
          ]}
        </Menu>
      </div>

      {advanced && (
        <div id="advanced-filter" className="advanced-filter">
          <label className="sr-only" htmlFor="filter-query">
            {m.filter.queryLabel}
          </label>
          <input
            id="filter-query"
            className="input mono"
            value={query}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder={m.filter.placeholder}
            spellCheck={false}
            autoComplete="off"
            maxLength={500}
            aria-invalid={!compiled.ok || undefined}
            aria-describedby="filter-status"
          />
          <p id="filter-status" className={`small ${compiled.ok ? 'muted' : 'filter-error'}`} role="status">
            {!compiled.ok
              ? m.filter.error(compiled.error.code, compiled.error.text, compiled.error.at + 1)
              : query.trim()
                ? m.filter.matches(rows.length, products.length)
                : m.filter.hint}
          </p>
          <details className="filter-help">
            <summary>{m.filter.helpTitle}</summary>
            <p className="small">{m.filter.helpSyntax}</p>
            {properties.length > 0 && (
              <>
                <p className="small muted">{m.filter.ownFields}</p>
                <div className="chips">
                  {properties.map((prop) => (
                    <button key={prop.id} type="button" className="chip" onClick={() => setParam('q', addClause(query, prop.name))}>
                      {prop.name}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="small muted">{m.filter.builtIn}</p>
            <p className="small muted">{m.filter.examplesTitle}</p>
            <div className="chips">
              {m.filter.examples.map((ex) => (
                <button key={ex} type="button" className="chip mono" onClick={() => setParam('q', ex)}>
                  {ex}
                </button>
              ))}
            </div>
          </details>
        </div>
      )}

      {products.length === 0 ? (
        <div className="empty stack">
          <p>{canEdit ? m.project.emptyProducts : m.project.noProducts}</p>
          {canEdit && <QuickAdd data={data} onOpen={onOpen} inline />}
        </div>
      ) : (
        <div className={picturesOnly ? 'table-wrap pictures-only' : 'table-wrap'} onScroll={(e) => foldOnScroll(e.currentTarget)}>
          <table className="grid" ref={tableRef}>
            <colgroup>
              <col className="c-sel" style={{ width: 64 }} />
              <col className="c-name" data-col="name" style={{ width: widthOf('name', showThumbs ? 300 : 260) }} />
              {visibleCols.map((c) => (
                <col key={c.id} data-col={c.id} style={{ width: widthOf(c.id, c.width) }} />
              ))}
            </colgroup>
            <thead>
              <tr ref={headRef}>
                <th className="sticky col-sel">
                  <span className="cell-sel">
                    <input
                      type="checkbox"
                      aria-label={m.project.selectToCompare}
                      checked={allSelected}
                      onChange={() => {
                        anchor.current = ''
                        setSelection(allSelected ? new Set() : new Set(rows.map((r) => r.id)))
                      }}
                    />
                  </span>
                </th>
                <HeaderCell
                  id="name"
                  label={m.field.product}
                  className="sticky col-name"
                  sort={sorting}
                  onSort={toggleSort}
                  width={widthOf('name', showThumbs ? 300 : 260)}
                  onResize={(w) => setWidths((s) => ({ ...s, name: w }))}
                  onResizeEnd={(w) => saveView({ columnWidths: { ...view.columnWidths, name: w } })}
                  onAutoFit={() => autoFit('name')}
                />
                {visibleCols.map((c) => (
                  <HeaderCell
                    key={c.id}
                    id={c.id}
                    label={c.label}
                    unit={c.unit}
                    sort={sorting}
                    onSort={toggleSort}
                    width={widthOf(c.id, c.width)}
                    onResize={(w) => setWidths((s) => ({ ...s, [c.id]: w }))}
                    onResizeEnd={(w) => saveView({ columnWidths: { ...view.columnWidths, [c.id]: w } })}
                    onAutoFit={() => autoFit(c.id)}
                    align={c.align}
                    check={
                      byColumn.has(c.id)
                        ? {
                            rule: ruleLabel(byColumn.get(c.id)!),
                            labels: byColumn
                              .get(c.id)!
                              .map((r) => r.label)
                              .join(', '),
                            filter: reqFilter[c.id] ?? null,
                            onCycle: () => cycleFilter(c.id),
                          }
                        : undefined
                    }
                    move={{
                      dragging: colDrag?.id === c.id && !!colDrag.target,
                      drop: colDrag?.target === c.id && colDrag.id !== c.id ? (colDrag.after ? 'after' : 'before') : null,
                      onDrag: (x) => colDragOver(x, c.id),
                      onDrop: () => {
                        if (colDrag?.target) moveColumn(colDrag.id, colDrag.target, colDrag.after)
                        setColDrag(null)
                      },
                      onCancel: () => setColDrag(null),
                      onKey: (step) => moveColumnBy(c.id, step),
                    }}
                  />
                ))}
              </tr>
            </thead>
            <tbody ref={tbodyRef}>
              {rows.map((p) => {
                const href = safeHref(p.url)
                const cls = [
                  selection.has(p.id) && 'is-selected',
                  isFavorite(p, meId) && 'is-fav',
                  isNew(p.createdAt) && 'is-new',
                  p.candidate === 'excluded' && 'is-excluded',
                  project.decisionProductId === p.id && 'is-decision',
                  inUse(p) && 'is-bought',
                  p.purchase.status === 'purchased' && p.purchase.retiredOn && 'is-retired',
                  p.ownedFrom && 'is-owned',
                  drag?.id === p.id && 'is-dragging',
                  drag && drag.target === p.id && drag.target !== drag.id && (drag.after ? 'drop-after' : 'drop-before'),
                ]
                  .filter(Boolean)
                  .join(' ')
                return (
                  <tr
                    key={p.id}
                    className={cls}
                    data-id={p.id}
                    // Shift-click would otherwise highlight the text in between.
                    onMouseDown={(e) => {
                      if (picksRow(e)) e.preventDefault()
                    }}
                    onClickCapture={(e) => {
                      if (!picksRow(e)) return
                      e.preventDefault()
                      e.stopPropagation()
                      pick(p.id, e.shiftKey)
                    }}
                  >
                    <td className="sticky col-sel">
                      <span className="cell-sel">
                        {canEdit && (
                          <button
                            type="button"
                            className="grip"
                            disabled={!canMove}
                            aria-label={m.reorder.handle(displayName(p, m))}
                            title={canMove ? m.reorder.hint : m.reorder.sorted}
                            aria-keyshortcuts="ArrowUp ArrowDown"
                            onPointerDown={(e) => {
                              if (!canMove || e.button !== 0) return
                              e.preventDefault()
                              e.currentTarget.setPointerCapture(e.pointerId)
                              setDrag({ id: p.id, target: null, after: false })
                            }}
                            onPointerMove={(e) => dragOver(e.clientY)}
                            onPointerUp={() => {
                              if (drag?.target) moveTo(drag.id, drag.target, drag.after)
                              setDrag(null)
                            }}
                            onPointerCancel={() => setDrag(null)}
                            onKeyDown={(e) => {
                              if (canMove && moveByKey(p, e.key)) e.preventDefault()
                            }}
                          >
                            <Glyph name="grip" />
                          </button>
                        )}
                        <input
                          type="checkbox"
                          aria-label={`${m.project.selectRow}: ${displayName(p, m)}`}
                          checked={selection.has(p.id)}
                          onChange={(e) => pick(p.id, (e.nativeEvent as globalThis.MouseEvent).shiftKey)}
                        />
                      </span>
                    </td>
                    <td className="sticky col-name">
                      <div className="name-cell">
                        {showThumbs && (
                          <Thumb
                            src={productImage(p)}
                            alt={displayName(p, m)}
                            onClick={() => onOpen(p.id)}
                            label={`${m.project.details}: ${displayName(p, m)}`}
                          />
                        )}
                        <div className="name-main">
                          {(p.brand || p.purchase.status === 'purchased' || p.ownedFrom) && (
                            <div className="name-brand">
                              {p.ownedFrom && p.purchase.status === 'none' && <span className="bought-tag">{m.owned.tag}</span>}
                              {p.purchase.status === 'purchased' && (
                                // Retired ones stay as a reference: the old tripod next to its successor.
                                <span className="bought-tag">{p.purchase.retiredOn ? m.purchase.retired : m.purchase.purchased}</span>
                              )}
                              {p.brand}
                            </div>
                          )}
                          <button type="button" className="name-model" onClick={() => onOpen(p.id)} title={m.project.details}>
                            {p.model || (p.brand ? '' : hostOf(p.url) || m.product.unnamed)}
                          </button>
                        </div>
                        <div className="name-tools">
                          <FavoriteToggle product={p} />
                          {href && (
                            <a
                              className="icon-btn sm"
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`${m.common.openLink}: ${displayName(p, m)}`}
                              title={`${m.common.openLink} (${p.retailer || hostOf(p.url)})`}
                            >
                              <Glyph name="out" />
                            </a>
                          )}
                        </div>
                      </div>
                    </td>
                    {visibleCols.map((c) => {
                      const reqs = byColumn.get(c.id)
                      const verdict = reqs ? cellCheck(reqs, p, data.propMap) : 'unknown'
                      return (
                        <td
                          key={c.id}
                          className={verdict !== 'unknown' ? `req-${verdict}` : undefined}
                          style={c.align ? { textAlign: c.align } : undefined}
                          title={reqs && verdict !== 'unknown' ? `${reqs.map((r) => r.label).join(', ')}: ${m.check[verdict]}` : undefined}
                        >
                          {c.render(p)}
                          {verdict !== 'unknown' && (
                            <span className="req-mark">
                              <span aria-hidden="true">{verdict === 'pass' ? '✓' : '✕'}</span>
                              <span className="sr-only">{m.check[verdict]}</span>
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div className="empty" style={{ border: 0 }}>
              <p>{m.project.noMatch}</p>
              {/* What hides the products is said where they vanished, with the way back. */}
              {products.length > 0 && (
                <button type="button" className="btn" style={{ marginTop: 12 }} onClick={showAll}>
                  {m.project.showAll(products.length)}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {selected.length > 0 && (
        <div className="compare-bar" role="region" aria-label={m.compare.title}>
          <span aria-live="polite">
            {bulk
              ? m.bulk.updating(bulk.done, bulk.total)
              : selectionImages.progress
                ? m.image.loading(selectionImages.progress.done, selectionImages.progress.total)
                : m.project.selected(selected.length)}
          </span>
          <button
            className="btn sm"
            disabled={selected.length < 2}
            aria-label={m.project.compare}
            title={m.project.compare}
            onClick={() => navigate(`/p/${project.id}/compare?ids=${[...selection].filter((x) => selected.some((p) => p.id === x)).join(',')}`)}
          >
            <Glyph name="compare" /> <span className="hide-narrow">{m.project.compare}</span>
          </button>
          <Menu label={m.common.more} trigger={<Glyph name="more" />} className="btn sm outline icon-only" floating>
            {(close) => (
              <>
                {canEdit && (
                  <button
                    disabled={!!bulk}
                    title={m.pageUpdate.hint}
                    onClick={() => {
                      close()
                      void bulkUpdate()
                    }}
                  >
                    <Glyph name="refresh" /> {m.pageUpdate.button}
                  </button>
                )}
                {canEdit && selectionImages.missing > 0 && (
                  <button
                    title={m.image.loadAllHint}
                    disabled={!!selectionImages.progress}
                    onClick={() => {
                      close()
                      void selectionImages.load()
                    }}
                  >
                    <Glyph name="image" /> {m.image.loadAll(selectionImages.missing)}
                  </button>
                )}
                {canEdit && (
                  <button
                    disabled={!!bulk}
                    onClick={() => {
                      close()
                      setMoving(true)
                    }}
                  >
                    <Glyph name="move" /> {m.move.menu}
                  </button>
                )}
                <ExportChoice close={close} run={(f) => exportComparison(project.id, f, m, selection)} />
                {canEdit && (
                  <>
                    <hr />
                    <button
                      className="danger"
                      disabled={!!bulk}
                      onClick={() => {
                        close()
                        void bulkDelete()
                      }}
                    >
                      <Glyph name="trash" /> {m.common.delete}
                    </button>
                  </>
                )}
              </>
            )}
          </Menu>
          <button
            className="btn sm ghost icon-only"
            aria-label={m.project.clearSelection}
            title={m.project.clearSelection}
            onClick={() => setSelection(new Set())}
          >
            <Glyph name="close" />
          </button>
        </div>
      )}
      <MoveDialog products={selected} open={moving} onClose={() => setMoving(false)} onMoved={() => setSelection(new Set())} />
    </>
  )
}

/**
 * The note under a price (against the reference product, the budget or the cheapest) and its tone.
 * It is short: against the budget the difference with the column's rule mark ("−€500.01*"), against
 * the price reference the difference alone ("+€70"), the reference itself "Ref.". The sentence is
 * its tooltip and what a screen reader says.
 */
function priceNote(hint: PriceHint, m: Messages, fmt: Formatters): { text: string; short?: string; tone: '' | 'best' | 'over' | 'ref' } | null {
  if (!hint) return null
  const signed = (d: number) => (d > 0 ? `+${fmt.money(d)}` : d < 0 ? `−${fmt.money(-d)}` : '±0')
  switch (hint.kind) {
    case 'reference':
      return { text: `${m.priceRef.short} (${m.priceRef.reference})`, short: m.priceRef.short, tone: 'ref' }
    case 'vsReference':
      return { text: m.priceRef.vs(signed(hint.diff)), short: signed(hint.diff), tone: hint.diff < 0 ? 'best' : hint.diff > 0 ? 'over' : '' }
    case 'underBudget':
      return { text: m.budget.under(fmt.money(hint.diff)), short: `${signed(-hint.diff)}*`, tone: 'best' }
    case 'atBudget':
      return { text: m.budget.at, short: '±0*', tone: 'best' }
    case 'overBudget':
      return { text: m.budget.over(fmt.money(hint.diff)), short: `${signed(hint.diff)}*`, tone: 'over' }
    case 'belowMin':
      return { text: m.budget.belowMin(fmt.money(hint.diff)), tone: 'over' }
    case 'cheapest':
      return { text: m.project.cheapest, tone: 'best' }
    case 'vsCheapest':
      return { text: m.project.priceDiff(fmt.money(hint.diff)), tone: '' }
  }
}

function HeaderCell({
  id,
  label,
  unit,
  className = '',
  sort,
  onSort,
  width,
  onResize,
  onResizeEnd,
  onAutoFit,
  align,
  move,
  check,
}: {
  id: string
  label: string
  unit?: string
  className?: string
  sort: TableView['sort']
  onSort: (id: string) => void
  width: number
  onResize: (w: number) => void
  onResizeEnd: (w: number) => void
  onAutoFit: () => void
  align?: 'right' | 'center'
  /** The column carries requirement rules: shown as "≤ 40", a click filters by their verdict. */
  check?: { rule: string; labels: string; filter: 'pass' | 'fail' | null; onCycle: () => void }
  /** Columns that can move: drag the header sideways, or Alt+←/→ on it. */
  move?: {
    dragging: boolean
    drop: 'before' | 'after' | null
    onDrag: (clientX: number) => void
    onDrop: () => void
    onCancel: () => void
    onKey: (step: -1 | 1) => void
  }
}) {
  const { m } = useI18n()
  const [active, setActive] = useState(false)
  // A press becomes a drag only after a few pixels; a plain click still sorts.
  const press = useRef<{ x: number; dragged: boolean } | null>(null)
  const dir = sort?.column === id ? sort.dir : null
  const cls = [className, move?.dragging && 'col-dragging', move?.drop && `col-drop-${move.drop}`].filter(Boolean).join(' ')
  return (
    <th className={cls} data-col={move ? id : undefined} data-fit={id} aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}>
      <div className="th-inner">
        <button
          type="button"
          className={`th-sort${move ? ' movable' : ''}`}
          onClick={() => {
            if (press.current?.dragged) return
            onSort(id)
          }}
          onPointerDown={(e) => {
            if (!move || e.button !== 0) return
            press.current = { x: e.clientX, dragged: false }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (!move || !press.current) return
            if (!press.current.dragged && Math.abs(e.clientX - press.current.x) < 6) return
            press.current.dragged = true
            move.onDrag(e.clientX)
          }}
          onPointerUp={() => {
            if (move && press.current?.dragged) move.onDrop()
            // Keep the flag until the click that follows this pointerup has been ignored.
            setTimeout(() => (press.current = null), 0)
          }}
          onPointerCancel={() => {
            press.current = null
            move?.onCancel()
          }}
          onKeyDown={(e) => {
            if (!move || !e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
            e.preventDefault()
            move.onKey(e.key === 'ArrowLeft' ? -1 : 1)
          }}
          aria-keyshortcuts={move ? 'Alt+ArrowLeft Alt+ArrowRight' : undefined}
          title={move ? `${m.project.sortBy(label)} · ${m.reorder.columnHint}` : m.project.sortBy(label)}
          style={align === 'right' ? { justifyContent: 'flex-end' } : undefined}
        >
          <span>
            {label}
            {unit && <span className="unit"> ({unit})</span>}
          </span>
          {dir && (
            <span className="dir" aria-hidden="true">
              {dir === 'asc' ? '↑' : '↓'}
            </span>
          )}
        </button>
        {check && (
          <button
            type="button"
            className={`th-rule${check.filter ? ` on ${check.filter}` : ''}`}
            onClick={check.onCycle}
            aria-label={m.check.filterRule(check.rule, check.labels, check.filter)}
            title={m.check.filterRule(check.rule, check.labels, check.filter)}
          >
            {/* Just a mark to save width; the rule itself is in the tooltip and the accessible name. */}
            <span aria-hidden="true">*{check.filter === 'pass' ? '✓' : check.filter === 'fail' ? '✕' : ''}</span>
          </button>
        )}
        <span
          className={`resizer${active ? ' active' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label={m.project.resizeColumn}
          title={`${m.project.resizeColumn} · ${m.project.autoFitHint}`}
          onDoubleClick={onAutoFit}
          onPointerDown={(e) => {
            e.preventDefault()
            const startX = e.clientX
            const startW = width
            let last = startW
            setActive(true)
            const move = (ev: PointerEvent) => {
              last = Math.max(60, Math.min(800, startW + ev.clientX - startX))
              onResize(last)
            }
            const up = () => {
              setActive(false)
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', up)
              window.removeEventListener('pointercancel', up)
              // A plain click (also each half of a double-click) changes nothing.
              if (last !== startW) onResizeEnd(last)
            }
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', up)
            // The system took the drag away: keep the width reached so far.
            window.addEventListener('pointercancel', up)
          }}
        />
      </div>
    </th>
  )
}

export function PropertyCell({ prop, product }: { prop: PropertyDef; product: Product }) {
  const { m, fmt } = useI18n()
  const canEdit = useCanEdit()
  const v = product.values[prop.id]
  const typed = v === undefined || isTyped(prop, v)
  const commit = (text: string) => {
    const unit = prop.type === 'number' ? fieldUnit(prop) : ''
    const c = unit ? numberIn(text, unit, fmt.decimal) : coerceValue(prop.type, text, fmt.decimal)
    return setProductValue(product, prop.id, c.value)
  }
  if (prop.type === 'boolean' && typed) {
    const next = v === true ? false : v === false ? null : true
    const mark = (
      <>
        {v === true && <CheckMark result="pass" label={m.common.yes} />}
        {v === false && <CheckMark result="fail" label={m.common.no} />}
      </>
    )
    if (!canEdit) return <span className="cell static bool-cell">{mark}</span>
    return (
      <button
        type="button"
        className="cell bool-cell"
        onClick={() => setProductValue(product, prop.id, next)}
        aria-label={`${prop.name}: ${formatValue(prop, v, m, fmt) || '—'}`}
      >
        {mark}
      </button>
    )
  }
  if (prop.type === 'rating' && typed) {
    return (
      <span className="cell" style={{ cursor: 'default' }}>
        <Stars value={typeof v === 'number' ? v : null} onChange={canEdit ? (n) => setProductValue(product, prop.id, n) : undefined} label={prop.name} />
      </span>
    )
  }
  if (prop.type === 'url' && v) {
    const href = safeHref(String(v))
    return (
      <EditableCell
        saves={`${product.id}.values.${prop.id}`}
        kind="url"
        label={prop.name}
        value={String(v)}
        onCommit={commit}
        display={
          href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
              {hostOf(String(v)) || String(v)}
            </a>
          ) : (
            String(v)
          )
        }
      />
    )
  }
  const kind =
    prop.type === 'select'
      ? 'select'
      : prop.type === 'date'
        ? 'date'
        : prop.type === 'number'
          ? 'number'
          : prop.type === 'url'
            ? 'url'
            : prop.type === 'text'
              ? 'longtext'
              : 'text'
  // The calculated value is shown, not offered for editing: what is typed replaces it, cleared it comes back.
  const calculated = isCalculated(prop, product)
  const shown = formatValue(prop, v, m, fmt)
  return (
    <EditableCell
      saves={`${product.id}.values.${prop.id}`}
      kind={typed ? kind : 'text'}
      label={prop.name}
      value={calculated ? '' : written(v, fmt.decimal)}
      spoken={calculated ? `= ${shown}, ${m.fields.calculatedMark}` : undefined}
      placeholder={calculated ? shown : undefined}
      options={prop.options}
      raw={!typed}
      className={`${prop.type === 'number' ? 'num' : ''}${prop.type === 'text' ? ' wrap' : ''}`}
      display={
        calculated ? (
          <span title={m.fields.calculated}>
            <span className="muted">=</span> {shown}
          </span>
        ) : typed ? (
          shown
        ) : (
          <span title={m.product.rawValue}>{String(v)}</span>
        )
      }
      onCommit={commit}
    />
  )
}
