import { useEffect, useRef, useState } from 'react'
import { changePurchase, deleteProduct, duplicateProduct, setDecision, stepCheck, updateProduct, updateProject } from '../../db/repo'
import { EXCLUSION_CATEGORIES, STATUSES, type ExclusionCategory, type Product, type PurchaseStatus } from '../../db/types'
import { displayName } from '../../domain/display'
import { setNumber } from '../../domain/lego'
import { lookupLinks } from '../../domain/lookup'
import { evaluate, isComplete, opText } from '../../domain/requirements'
import { daysSince, hostOf, normalizeUrl, parsePrice, safeHref, STALE_DAYS, todayIso, written } from '../../domain/values'
import { isValidGtin, normalizeGtin } from '../../shared/product-facts.ts'
import { useSettings } from '../../hooks'
import { useI18n } from '../../i18n'
import { Modal, useConfirm } from '../../ui/Dialog'
import { useCanEdit } from '../../ui/canEdit'
import { Glyph } from '../../ui/Glyph'
import { CommitInput, CommitTextarea, Field } from '../../ui/inputs'
import { CheckMark, PriorityTag, Stars } from '../../ui/Marks'
import { PILL, PropertyCell, STATUS_GLYPH } from './ProductTable'
import { ProductImage } from './ProductImage'
import { Open3D } from './Open3D'
import { sizeFields, sizeOf } from '../../domain/size'
import { OffersSection, ReviewsSection } from './SourcesSections'
import { usePageUpdate } from './usePageUpdate'
import { inUse, withPrivateSale, withPurchaseDate, withReceivedOn, withStatus } from '../../domain/purchase'
import { loadProductImage } from '../../images'
import type { ProjectData } from './useProjectData'
import { FavoriteToggle, VerdictCell } from './Verdict'
import { Menu } from '../../ui/Menu'
import { meaning } from '../../domain/page-import'
import { statusOf, statusPatch } from '../../domain/verdict'
import { MoveDialog } from './MoveDialog'

export function ProductDrawer({
  data,
  productId,
  onClose,
  order = [],
  onStep,
}: {
  data: ProjectData
  productId: string | null
  onClose: () => void
  /** Product ids in the table's order (filtered and sorted): what ‹ › and swiping step through. */
  order?: string[]
  onStep?: (id: string) => void
}) {
  const product = productId ? data.products.find((p) => p.id === productId) : undefined
  const index = product ? order.indexOf(product.id) : -1
  /** Set when the details moved to another product, so its name gets the focus. */
  const stepped = useRef(false)
  if (!product) stepped.current = false
  const step: Step | undefined =
    product && onStep && index >= 0 && order.length > 1
      ? {
          index,
          total: order.length,
          prev: index > 0 ? order[index - 1] : null,
          next: index < order.length - 1 ? order[index + 1] : null,
          go: (id) => {
            stepped.current = true
            onStep(id)
          },
        }
      : undefined
  return (
    <Modal open={!!product} onClose={onClose} className="drawer" labelledBy="drawer-title">
      {/* Keyed by product: a step starts at the top, with fresh state. */}
      {product && <DrawerContent key={product.id} data={data} product={product} onClose={onClose} step={step} focusTitle={stepped.current} />}
    </Modal>
  )
}

interface Step {
  index: number
  total: number
  prev: string | null
  next: string | null
  go: (id: string) => void
}

const DIMS = ['width', 'height', 'depth'] as const

/**
 * Typing, choosing or a scrolling strip: there arrow keys and swipes belong to the element. So do
 * dialogs opened from the details (3D, setting a picture's frame or corners, the gallery): their
 * drags turn and move things and must never step to another product.
 */
export const ownsArrows = (target: EventTarget | null) =>
  target instanceof Element &&
  (!!target.closest('input, textarea, select, [contenteditable], .table-wrap, .entry, .menu-list, .pimg-stage') || !!target.closest('dialog:not(.drawer)'))

/** Another dialog over the details: swipes and arrow keys are its own. */
const dialogOver = () => document.querySelectorAll('dialog[open]').length > 1

function DrawerContent({
  data,
  product: p,
  onClose,
  step,
  focusTitle,
}: {
  data: ProjectData
  product: Product
  onClose: () => void
  step?: Step
  focusTitle?: boolean
}) {
  const { m, fmt } = useI18n()
  const confirm = useConfirm()
  const settings = useSettings()
  const { project } = data
  const isDecision = project.decisionProductId === p.id
  const href = safeHref(p.url)
  const set = (patch: Partial<Product>) => updateProduct(p, patch)
  const setPurchase = (fn: (current: Product['purchase']) => Product['purchase']) => changePurchase(p, fn)
  const name = displayName(p, m)
  const title = useRef<HTMLHeadingElement>(null)
  const go = (id: string | null | undefined) => {
    if (id && step) step.go(id)
  }

  // ← → step to the previous / next product – unless a field or another dialog has them.
  useEffect(() => {
    if (!step) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (ownsArrows(e.target) || dialogOver()) return
      e.preventDefault()
      go(e.key === 'ArrowLeft' ? step.prev : step.next)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  // After a step, the new product's name is focused, so screen readers announce it.
  useEffect(() => {
    if (focusTitle) title.current?.focus()
  }, [focusTitle])

  // Swipe left / right on a phone: next / previous product.
  const touch = useRef<{ x: number; y: number; own: boolean } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, own: ownsArrows(e.target) || dialogOver() } : null
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touch.current
    touch.current = null
    if (!start || start.own || !step || dialogOver()) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) > 70 && Math.abs(dx) > 1.6 * Math.abs(dy)) go(dx < 0 ? step.next : step.prev)
  }
  const pageUpdate = usePageUpdate(data.properties)
  const [updating, setUpdating] = useState(false)
  // Right after marking it bought: does it replace one already in use here? (Several Lego sets do not.)
  const [boughtNow, setBoughtNow] = useState<string | null>(null)
  const [retiredNow, setRetiredNow] = useState<string[]>([])
  const [moving, setMoving] = useState(false)
  const canEdit = useCanEdit()
  const replaceable = data.products.filter((o) => o.id !== p.id && inUse(o))
  const datesHint = p.purchase.privateSale ? m.product.privateSaleDatesHint : m.product.purchaseDatesHint
  /** Stores a purchase; a bought one also marks the comparison and offers to retire the old thing. */
  const savePurchase = async (change: (current: Product['purchase']) => Product['purchase']) => {
    // What is ordered or bought takes the product's price and shop unless others are known.
    await setPurchase((c) => {
      const next = change(c)
      const ordered = next.status !== 'none'
      return { ...next, price: next.price ?? (ordered ? p.price : null), retailer: next.retailer || (ordered ? p.retailer : '') }
    })
    if (change(p.purchase).status !== 'purchased') return
    if (p.purchase.status !== 'purchased') {
      setBoughtNow(p.id)
      setRetiredNow([])
    }
    await updateProject(project.id, { status: 'purchased', decisionProductId: project.decisionProductId ?? p.id })
  }
  const lookups = lookupLinks(p)
  const legoSet = setNumber(p)
  const update = async (opts?: Parameters<typeof pageUpdate>[1]) => {
    setUpdating(true)
    try {
      await pageUpdate(p, opts)
    } finally {
      setUpdating(false)
    }
  }
  const priceAge = p.price !== null ? daysSince(p.priceDate) : null
  const gtinInvalid = !!p.gtin && !isValidGtin(p.gtin)
  /** Width, height and depth, shown together on one line under the price. */
  const dimsFound = DIMS.map((d) => [d, data.properties.find((prop) => meaning(prop.name) === d)] as const).filter(([, prop]) => prop !== undefined)
  const dims = dimsFound.map(([, prop]) => prop!)

  return (
    <div className="drawer-inner" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="drawer-head">
        <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {(p.brand || isDecision || updating) && (
              <div className="drawer-kicker small">
                {p.brand && <span className="muted">{p.brand}</span>}
                {isDecision && (
                  <span className="decision-mark">
                    <Glyph name="flag" /> {m.product.markDecision}
                  </span>
                )}
                {updating && (
                  <span className="muted" role="status">
                    {m.product.updating}
                  </span>
                )}
              </div>
            )}
            <h2 id="drawer-title" ref={title} tabIndex={-1} style={{ overflowWrap: 'anywhere' }}>
              {p.model || name}
            </h2>
          </div>
          {step && (
            <div className="step-nav" role="group" aria-label={m.product.stepLabel}>
              <button className="icon-btn" disabled={!step.prev} onClick={() => go(step.prev)} aria-label={m.product.prev} title={`${m.product.prev} (←)`}>
                <Glyph name="chevronLeft" />
              </button>
              <span className="step-count" aria-live="polite">
                {m.product.position(step.index + 1, step.total)}
              </span>
              <button className="icon-btn" disabled={!step.next} onClick={() => go(step.next)} aria-label={m.product.next} title={`${m.product.next} (→)`}>
                <Glyph name="chevronRight" />
              </button>
            </div>
          )}
          {canEdit && (
            <Menu label={m.common.more} trigger={<Glyph name="moreVertical" />}>
              {(close) => {
                const act = (job: () => unknown) => () => {
                  close()
                  void job()
                }
                return (
                  <>
                    <button type="button" aria-pressed={isDecision} onClick={act(() => setDecision(project, isDecision ? null : p.id))}>
                      <Glyph name="flag" /> {isDecision ? m.product.unmarkDecision : m.product.markDecision}
                    </button>
                    {href && (
                      <button type="button" disabled={updating} title={m.pageUpdate.hint} onClick={act(() => update())}>
                        <Glyph name="refresh" /> {m.pageUpdate.button}
                      </button>
                    )}
                    {legoSet && (
                      <button type="button" disabled={updating} title={m.lego.hint} onClick={act(() => update({ set: legoSet }))}>
                        <Glyph name="brick" /> {m.lego.button}
                      </button>
                    )}
                    {p.price !== null && (
                      <button
                        type="button"
                        title={m.priceRef.hint}
                        onClick={act(() => updateProject(project.id, { priceReference: project.priceReference === p.id ? '' : p.id }))}
                      >
                        <Glyph name="euro" /> {project.priceReference === p.id ? m.priceRef.unset : m.priceRef.set}
                      </button>
                    )}
                    <hr />
                    <button type="button" onClick={act(() => duplicateProduct(p))}>
                      <Glyph name="copy" /> {m.common.duplicate}
                    </button>
                    <button type="button" onClick={act(() => setMoving(true))}>
                      <Glyph name="move" /> {m.move.menu}
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={act(async () => {
                        const ok = await confirm({
                          title: m.product.deleteTitle(name),
                          text: m.product.deleteText,
                          confirmLabel: m.common.delete,
                          danger: true,
                        })
                        if (ok) {
                          onClose()
                          await deleteProduct(p)
                        }
                      })}
                    >
                      <Glyph name="trash" /> {m.common.delete}
                    </button>
                  </>
                )
              }}
            </Menu>
          )}
          <button className="icon-btn" onClick={onClose} aria-label={m.common.close} title={m.common.close}>
            <Glyph name="close" />
          </button>
          <MoveDialog products={[p]} open={moving} onClose={() => setMoving(false)} onMoved={onClose} />
        </div>
        <div className="drawer-controls">
          {!canEdit ? (
            <span className={`pill ${PILL[statusOf(p)]}`}>
              <Glyph name={STATUS_GLYPH[statusOf(p)]} /> {m.candidate[statusOf(p)]}
            </span>
          ) : (
            <div className="seg" role="group" aria-label={m.field.candidate}>
              {STATUSES.map((c) => (
                <button key={c} aria-pressed={statusOf(p) === c} onClick={() => set(statusPatch(p, c))}>
                  {m.candidate[c]}
                </button>
              ))}
            </div>
          )}
          <FavoriteToggle product={p} inDetails />
          <VerdictCell product={p} inDetails />
        </div>
      </div>

      <div className="drawer-body">
        {p.candidate === 'excluded' && (
          <div className="section">
            <ExclusionFields product={p} autoFocus />
          </div>
        )}

        <div className="section">
          <ProductImage
            product={p}
            name={name}
            canEdit={canEdit}
            size={sizeOf(p, sizeFields(data.properties))}
            actions={<Open3D products={[p]} data={data} edit={canEdit} />}
            onBrickset={legoSet && canEdit ? () => void update({ set: legoSet }) : undefined}
          />
          {/* What is compared first, each on one line: the price with its date, then the dimensions. */}
          <div className="key-facts">
            <div className="key-fact">
              {/* The € sits outside the label, so the field's name stays "Price". */}
              <label htmlFor="product-price">{m.field.price}</label>
              {!canEdit ? (
                <b>{p.price !== null ? fmt.money(p.price) : p.priceNote || m.common.none}</b>
              ) : (
                <span className="input-affix">
                  <CommitInput
                    saves={`${p.id}.price`}
                    id="product-price"
                    className="input"
                    inputMode="decimal"
                    value={fmt.amount(p.price)}
                    aria-describedby={priceAge !== null ? 'price-date' : undefined}
                    onCommit={(v) => set({ price: parsePrice(v) })}
                  />
                  <span className="affix" aria-hidden="true">
                    €
                  </span>
                </span>
              )}
              {priceAge !== null && (
                <small id="price-date" className={`field-note${priceAge > STALE_DAYS ? ' stale' : ''}`}>
                  {priceAge > STALE_DAYS && <span className="warn-dot" aria-hidden="true" />}
                  {m.product.priceAsOf(fmt.date(p.priceDate))}
                  {priceAge > STALE_DAYS && ` · ${m.product.priceStale}`}
                </small>
              )}
            </div>
            {dims.length > 0 && (
              <div className="key-fact">
                <span className="key-label">{m.product.dimensions}</span>
                <span className="dims">
                  {dimsFound.map(([d, prop], i) => (
                    <span key={prop!.id} className="dim">
                      {i > 0 && (
                        <span className="dim-x" aria-hidden="true">
                          ×
                        </span>
                      )}
                      {/* The letter is only seen; the field's own name says it to screen readers. */}
                      <span className="dim-letter" aria-hidden="true">
                        {m.product.dimLetter[d]}
                      </span>
                      {!canEdit && <span className="sr-only">{prop!.name}: </span>}
                      <PropertyCell prop={prop!} product={p} />
                    </span>
                  ))}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="section">
          <h3>{m.product.basics}</h3>
          <div className="grid-2">
            <Field label={m.field.brand}>
              <CommitInput saves={`${p.id}.brand`} className="input" value={p.brand} onCommit={(v) => set({ brand: v.trim() })} />
            </Field>
            <Field label={m.field.model}>
              <CommitInput saves={`${p.id}.model`} className="input" value={p.model} onCommit={(v) => set({ model: v.trim() })} />
            </Field>
            <Field label={m.field.retailer}>
              <CommitInput saves={`${p.id}.retailer`} className="input" value={p.retailer} onCommit={(v) => set({ retailer: v.trim() })} />
            </Field>
            <Field label={m.field.url}>
              <CommitInput
                saves={`${p.id}.url`}
                className="input"
                type="url"
                value={p.url}
                onCommit={(v) => {
                  const url = normalizeUrl(v)
                  return set({ url, retailer: p.retailer || hostOf(url) })
                }}
              />
            </Field>
            <Field label={m.field.foundBy}>
              <CommitInput saves={`${p.id}.foundBy`} className="input" list="people-list" value={p.foundBy} onCommit={(v) => set({ foundBy: v.trim() })} />
            </Field>
          </div>
          {/* The rarer basics wait folded, so a product just added shows itself, not a form; they open
              by themselves once one of them is filled. */}
          <details key={p.id} className="more-basics" open={!!(p.gtin || p.mpn || p.productType || p.variant || p.imageUrl) || undefined}>
            <summary>{m.product.moreBasics}</summary>
            <div className="grid-2">
              <div className="field-stack">
                <Field label={m.field.gtin}>
                  <CommitInput
                    saves={`${p.id}.gtin`}
                    className="input"
                    inputMode="numeric"
                    value={p.gtin ?? ''}
                    aria-invalid={gtinInvalid || undefined}
                    aria-describedby={gtinInvalid ? 'gtin-note' : undefined}
                    onCommit={(v) => set({ gtin: normalizeGtin(v) })}
                  />
                </Field>
                {gtinInvalid && (
                  <small id="gtin-note" className="field-note stale">
                    <span className="warn-dot" aria-hidden="true" />
                    {m.product.gtinInvalid}
                  </small>
                )}
              </div>
              <Field label={m.field.mpn}>
                <CommitInput saves={`${p.id}.mpn`} className="input" value={p.mpn ?? ''} maxLength={64} onCommit={(v) => set({ mpn: v.trim() })} />
              </Field>
              <Field label={m.field.productType}>
                <CommitInput saves={`${p.id}.productType`} className="input" value={p.productType} onCommit={(v) => set({ productType: v })} />
              </Field>
              <Field label={m.field.variant}>
                <CommitInput saves={`${p.id}.variant`} className="input" value={p.variant} onCommit={(v) => set({ variant: v })} />
              </Field>
              <Field label={m.field.imageUrl}>
                <CommitInput
                  saves={`${p.id}.imageUrl`}
                  className="input"
                  type="url"
                  value={p.imageUrl}
                  onCommit={async (v) => {
                    const imageUrl = normalizeUrl(v)
                    await set({ imageUrl })
                    // Keep a local copy when possible; otherwise the link is shown as is.
                    if (safeHref(imageUrl)) void loadProductImage({ ...p, imageUrl }, imageUrl).catch(() => {})
                  }}
                />
              </Field>
            </div>
          </details>
          <datalist id="people-list">
            {settings.people.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <Field label={m.field.description} hint={m.fieldHint.description}>
            <CommitTextarea saves={`${p.id}.description`} className="textarea" value={p.description} onCommit={(v) => set({ description: v })} />
          </Field>
        </div>

        <OffersSection product={p} lookups={lookups} />
        <ReviewsSection product={p} lookups={lookups} />

        <div className="section">
          <h3>{m.product.properties}</h3>
          {data.properties.length === 0 ? (
            <p className="muted small">{canEdit ? m.product.noProperties : m.common.none}</p>
          ) : (
            <dl className="facts">
              {data.properties
                .filter((prop) => !dims.includes(prop))
                .map((prop) => (
                  <div key={prop.id} className="fact">
                    <dt>
                      {prop.name}
                      {prop.unit && <span> ({prop.unit})</span>}
                    </dt>
                    <dd>
                      <PropertyCell prop={prop} product={p} />
                    </dd>
                  </div>
                ))}
            </dl>
          )}
        </div>

        <div className="section">
          <h3>{m.product.requirements}</h3>
          {data.requirements.length === 0 ? (
            <p className="muted small">{m.product.noRequirements}</p>
          ) : (
            data.requirements
              .filter((r) => r.priority !== 'info')
              .map((r) => {
                const res = evaluate(r, p, data.propMap)
                const manual = p.checks[r.id]
                const prop = r.condition?.target.kind === 'property' ? data.propMap.get(r.condition.target.propertyId) : null
                return (
                  <div className="req-check" key={r.id}>
                    {canEdit ? (
                      <button
                        onClick={() => void stepCheck(p, r.id)}
                        title={m.check.manualHint}
                        aria-label={`${r.label}: ${m.check[res]}. ${m.check.manualHint}`}
                      >
                        <CheckMark result={res} manual={!!manual} />
                      </button>
                    ) : (
                      <CheckMark result={res} manual={!!manual} />
                    )}
                    <span className="lbl">
                      {r.label}
                      {r.condition && isComplete(r.condition) && (
                        <span className="muted small">
                          {' '}
                          · {r.condition.target.kind === 'property' ? prop?.name : m.field[r.condition.target.kind]} {opText(r.condition.op, m)}{' '}
                          {written(r.condition.value, fmt.decimal) ?? ''}
                        </span>
                      )}
                    </span>
                    <PriorityTag p={r.priority} />
                  </div>
                )
              })
          )}
        </div>

        <div className="section">
          <h3>{m.product.assessment}</h3>
          <div className="stack">
            {/* Stars per person were replaced by the verdicts; ratings from an import stay readable. */}
            {p.ratings.length > 0 && (
              <div>
                <p className="field-label">{m.verdict.oldRatings}</p>
                <ul className="old-ratings">
                  {p.ratings.map((r, i) => (
                    <li key={i}>
                      <span>{r.person || '—'}</span>
                      {r.stars !== null && <Stars value={r.stars} label={`${m.field.rating} ${r.person}`} />}
                      {r.note && <span className="muted">{r.note}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Field label={m.field.overall} hint={m.fieldHint.overall}>
              <CommitInput saves={`${p.id}.overall`} className="input" value={p.overall} onCommit={(v) => set({ overall: v })} />
            </Field>
            <div className="grid-2">
              <Field label={m.field.pros} hint={m.fieldHint.list}>
                <CommitTextarea saves={`${p.id}.pros`} className="textarea" value={p.pros} onCommit={(v) => set({ pros: v })} />
              </Field>
              <Field label={m.field.cons} hint={m.fieldHint.list}>
                <CommitTextarea saves={`${p.id}.cons`} className="textarea" value={p.cons} onCommit={(v) => set({ cons: v })} />
              </Field>
            </div>
            <Field label={m.field.comments} hint={m.fieldHint.comments}>
              <CommitTextarea saves={`${p.id}.comments`} className="textarea" value={p.comments} onCommit={(v) => set({ comments: v })} />
            </Field>
            {/* "Notes" duplicated the comments; it only shows while it still holds text, to move it over. */}
            {p.notes.trim() && (
              <div className="old-notes">
                <Field label={m.fieldHint.oldNotes} hint={m.fieldHint.oldNotesHint}>
                  <CommitTextarea saves={`${p.id}.notes`} className="textarea" value={p.notes} onCommit={(v) => set({ notes: v })} />
                </Field>
                {canEdit && (
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => set({ comments: [p.comments.trim(), p.notes.trim()].filter(Boolean).join('\n'), notes: '' })}
                  >
                    {m.fieldHint.moveToComments}
                  </button>
                )}
              </div>
            )}
            {p.candidate !== 'excluded' && (p.exclusionReason || p.exclusionCategory) && <ExclusionFields product={p} />}
          </div>
        </div>

        <div className="section">
          <h3>{m.product.purchase}</h3>
          <div className="stack">
            {!canEdit ? (
              <p>{m.purchase[p.purchase.status]}</p>
            ) : (
              <div className="seg" role="group" aria-label={m.field.purchaseStatus}>
                {(['none', 'ordered', 'purchased'] as PurchaseStatus[]).map((s) => (
                  <button key={s} aria-pressed={p.purchase.status === s} onClick={() => void savePurchase((c) => withStatus(c, s, todayIso()))}>
                    {m.purchase[s]}
                  </button>
                ))}
              </div>
            )}
            {boughtNow === p.id && inUse(p) && (replaceable.length > 0 || retiredNow.length > 0) && (
              <div className="replace-offer">
                {replaceable.length > 0 && (
                  <>
                    <p className="small">{m.purchase.replacesQuestion}</p>
                    <div className="row">
                      {replaceable.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          className="btn sm"
                          onClick={async () => {
                            const by = m.purchase.replacedBy(name)
                            await updateProduct(o, {
                              purchase: { ...o.purchase, retiredOn: todayIso(), note: o.purchase.note ? `${o.purchase.note} · ${by}` : by },
                            })
                            setRetiredNow([...retiredNow, displayName(o, m)])
                          }}
                        >
                          {m.purchase.retire(displayName(o, m))}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <p className="small muted" role="status">
                  {retiredNow.map((n) => m.purchase.retiredNow(n)).join(' ')}
                </p>
              </div>
            )}
            {p.purchase.status !== 'none' && (
              <div className="grid-2">
                <Field label={m.field.purchaseDate}>
                  <CommitInput
                    saves={`${p.id}.purchase.date`}
                    className="input"
                    type="date"
                    value={p.purchase.date}
                    onCommit={(v) => setPurchase((c) => withPurchaseDate(c, v))}
                  />
                </Field>
                <Field label={m.field.receivedOn}>
                  <CommitInput
                    saves={`${p.id}.purchase.receivedOn`}
                    className="input"
                    type="date"
                    value={p.purchase.receivedOn ?? ''}
                    onCommit={(v) => {
                      const next = withReceivedOn(p.purchase, v)
                      // The day it arrived turns an order into a purchase, like choosing "Bought".
                      return next.status === p.purchase.status ? setPurchase((c) => withReceivedOn(c, v)) : savePurchase((c) => withReceivedOn(c, v))
                    }}
                  />
                </Field>
                <Field label={m.field.purchasePrice}>
                  <CommitInput
                    saves={`${p.id}.purchase.price`}
                    className="input"
                    inputMode="decimal"
                    value={fmt.amount(p.purchase.price)}
                    onCommit={(v) => setPurchase((c) => ({ ...c, price: parsePrice(v) }))}
                  />
                </Field>
                <Field label={m.field.purchaseRetailer}>
                  <CommitInput
                    saves={`${p.id}.purchase.retailer`}
                    className="input"
                    value={p.purchase.retailer}
                    onCommit={(v) => setPurchase((c) => ({ ...c, retailer: v }))}
                  />
                </Field>
                <Field label={m.field.purchaseNote} hint={m.fieldHint.purchaseNote}>
                  <CommitInput
                    saves={`${p.id}.purchase.note`}
                    className="input"
                    value={p.purchase.note}
                    onCommit={(v) => setPurchase((c) => ({ ...c, note: v }))}
                  />
                </Field>
                {(canEdit || p.purchase.privateSale) && (
                  <label className="check private-sale">
                    <input
                      type="checkbox"
                      disabled={!canEdit}
                      checked={!!p.purchase.privateSale}
                      onChange={(e) => void set({ purchase: withPrivateSale(p.purchase, e.target.checked) })}
                    />
                    {m.field.privateSale}
                  </label>
                )}
                <Field label={m.field.returnUntil} hint={datesHint}>
                  <CommitInput
                    saves={`${p.id}.purchase.returnUntil`}
                    className="input"
                    type="date"
                    value={p.purchase.returnUntil ?? ''}
                    onCommit={(v) => setPurchase((c) => ({ ...c, returnUntil: v }))}
                  />
                </Field>
                <Field label={m.field.warrantyUntil} hint={datesHint}>
                  <CommitInput
                    saves={`${p.id}.purchase.warrantyUntil`}
                    className="input"
                    type="date"
                    value={p.purchase.warrantyUntil ?? ''}
                    onCommit={(v) => setPurchase((c) => ({ ...c, warrantyUntil: v }))}
                  />
                </Field>
                {p.purchase.status === 'purchased' && (
                  <Field label={m.field.retiredOn} hint={m.fieldHint.retiredOn}>
                    <CommitInput
                      saves={`${p.id}.purchase.retiredOn`}
                      className="input"
                      type="date"
                      value={p.purchase.retiredOn ?? ''}
                      onCommit={(v) => setPurchase((c) => ({ ...c, retiredOn: v }))}
                    />
                  </Field>
                )}
              </div>
            )}
            {p.purchase.status === 'purchased' && p.purchase.price !== null && p.price !== null && p.purchase.price !== p.price && (
              <p className="muted small">
                {m.field.price}: {fmt.money(p.price)} → {fmt.money(p.purchase.price)}
              </p>
            )}
          </div>
        </div>

        {(p.links.length > 0 || Object.keys(p.extra).length > 0) && (
          <div className="section">
            <h3>{m.product.imported}</h3>
            <dl className="kv">
              {p.links.map((l, i) => {
                const h = safeHref(l)
                return (
                  <div key={l + i} style={{ display: 'contents' }}>
                    <dt>{i === 0 ? m.field.links : ''}</dt>
                    <dd>
                      {h ? (
                        <a className="link-out" href={h} target="_blank" rel="noopener noreferrer">
                          {hostOf(l)} <Glyph name="out" />
                        </a>
                      ) : (
                        l
                      )}
                    </dd>
                  </div>
                )
              })}
              {Object.entries(p.extra).map(([k, v]) => (
                <div key={k} style={{ display: 'contents' }}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </div>
  )
}

/** Why a product is out: a kind of reason to filter by, and optional details in own words. */
function ExclusionFields({ product: p, autoFocus }: { product: Product; autoFocus?: boolean }) {
  const { m } = useI18n()
  const canEdit = useCanEdit()
  return (
    <div className="grid-2">
      <Field label={m.exclusion.category}>
        <select
          disabled={!canEdit}
          className="select"
          value={p.exclusionCategory ?? ''}
          autoFocus={autoFocus}
          onChange={(e) => updateProduct(p, { exclusionCategory: e.target.value as ExclusionCategory | '' })}
        >
          <option value="">{m.exclusion.none}</option>
          {EXCLUSION_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {m.exclusion.categories[c]}
            </option>
          ))}
        </select>
      </Field>
      <Field label={m.exclusion.details}>
        <CommitInput saves={`${p.id}.exclusionReason`} className="input" value={p.exclusionReason} onCommit={(v) => updateProduct(p, { exclusionReason: v })} />
      </Field>
    </div>
  )
}
