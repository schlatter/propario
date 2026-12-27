import { isFavorite, statusOf } from '../domain/verdict'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { Product, PropertyDef } from '../db/types'
import { updateProject } from '../db/repo'
import { aliveIds, begin, decide, isTournament, restart as replace, startOrder, tournament, undo as takeBack } from '../domain/duel'
import { DuelResults, PastTournaments, RestartButton, roundName } from './project/Tournament'
import { Gallery } from './project/Gallery'
import { SizeCompare } from './project/SizeCompare'
import { FavoriteToggle, VerdictCell } from './project/Verdict'
import { avgStars, displayName, exclusionText, formatValue } from '../domain/display'
import { evaluate, WEIGHT } from '../domain/requirements'
import { reviewSummary } from '../domain/reviews'
import { directionOf, rank, type Better } from '../domain/ranking'
import { hostOf, isTyped, safeHref, todayIso } from '../domain/values'
import { useI18n } from '../i18n'
import { useMe } from '../session'
import { isPicture, productImage } from '../images'
import { Glyph } from '../ui/Glyph'
import { Menu } from '../ui/Menu'
import { Confetti } from '../ui/Confetti'
import { CheckMark, PriorityTag, Stars, Verdict, YesNo } from '../ui/Marks'
import { useProjectData } from './project/useProjectData'
import { PageHeading } from '../ui/PageHeading'

interface Row {
  key: string
  label: ReactNode
  /** Comparable text per product; rows with more than one distinct value are highlighted. */
  values: string[]
  cells: ReactNode[]
  /** Index of the best numeric value, if the row has a clear "better" direction. */
  best?: number
}

/** The row names' column and the widest a product's column gets side by side. */
const COMPARE_ROWHEAD = 200
const COMPARE_MAX_COL = 360

export function ComparePage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const data = useProjectData(id)
  const { m, fmt } = useI18n()
  const me = useMe()
  const [onlyDiff, setOnlyDiff] = useState(false)
  /** Duels put off during this visit, by their two products; they come back after the others. */
  const [putOffs, setPutOffs] = useState<string[]>([])
  /** The last duel of this visit crowned a winner. */
  const [won, setWon] = useState(false)
  const [gallery, setGallery] = useState<{ product: Product; at: number } | null>(null)
  const duelMode = params.get('mode') === 'duel'
  // In a duel the two products come first; the drawing to scale is one click away and stays as left.
  const [sizeOpen, setSizeOpen] = useState(!duelMode)

  // Duels: a knockout tournament over the narrow choice – what someone starred and what everyone
  // likes (src/domain/duel.ts).
  const eligible = data ? startOrder(data.products, me.id) : []
  const stored = data?.project.rankings?.[me.id]
  const mine = begin(stored, eligible)
  const board = data && mine.seeds.length > 1 ? tournament(mine, aliveIds(data.products)) : null
  const keyOf = (x: { a?: string | null; b?: string | null }) => `${x.a} ${x.b}`
  const waiting = board ? [...board.open].sort((x, y) => putOffs.indexOf(keyOf(x)) - putOffs.indexOf(keyOf(y))) : []
  const match = duelMode ? waiting[0] : undefined
  const pair = match?.a && match.b ? { left: match.a, right: match.b } : null
  const save = (r: typeof mine) => data && void updateProject(data.project.id, { rankings: { [me.id]: r } })
  const choose = (side: 'left' | 'right') => {
    if (!data || !pair) return
    const next = side === 'left' ? decide(mine, pair.left, pair.right) : decide(mine, pair.right, pair.left)
    setWon(tournament(next, aliveIds(data.products)).finished)
    save(next)
  }
  /** Puts the current duel off, while another one can be played. */
  const putOff = match && waiting.length > 1 ? () => setPutOffs((p) => [...p.filter((k) => k !== keyOf(match)), keyOf(match)]) : null
  const undo = () => {
    setWon(false)
    if (mine.results.length) save(takeBack(mine))
  }
  const restart = () => {
    setPutOffs([])
    setWon(false)
    if (data) save(replace(mine, eligible, aliveIds(data.products), todayIso()))
  }
  /** Chosen for the duels since the draw: they take part after a new start. */
  const late = mine.results.length ? eligible.filter((x) => !mine.seeds.includes(x)).length : 0
  const results = data && (
    <>
      {stored && !isTournament(stored) && !mine.results.length && <p className="muted small">{m.duel.before}</p>}
      {late > 0 && (
        <div className="duel-late">
          <p className="muted small">
            <span className="warn-dot" aria-hidden="true" /> {m.duel.late(late)}
          </p>
          <RestartButton onRestart={restart} />
        </div>
      )}
      {board && <DuelResults data={data} meId={me.id} mine={board} onRestart={mine.results.length ? restart : undefined} />}
      <PastTournaments data={data} meId={me.id} />
    </>
  )
  // ← → choose in a duel, Backspace takes the last choice back.
  useEffect(() => {
    if (!duelMode) return
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof Element && e.target.closest('input, textarea, select, dialog'))) return
      if (e.key === 'ArrowLeft') choose('left')
      else if (e.key === 'ArrowRight') choose('right')
      else if (e.key === 'ArrowDown' && putOff) putOff()
      else if (e.key === 'Backspace') undo()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (data === undefined) return <main aria-busy="true" />
  if (data === null)
    return (
      <main>
        <div className="empty">{m.common.notFound}</div>
      </main>
    )

  const ids = duelMode ? (pair ? [pair.left, pair.right] : []) : (params.get('ids') ?? '').split(',').filter(Boolean)
  const products = ids.map((x) => data.products.find((p) => p.id === x)).filter((p): p is Product => !!p)
  // A product's column grows to 360 px at most, and the whole page with it: on a wide screen the
  // drawing, the table and the choices share one width, the values close to their names.
  const compareWidth = COMPARE_ROWHEAD + COMPARE_MAX_COL * products.length + 2
  const back = `/p/${data.project.id}`
  /** Products of the comparison not yet side by side, the ones still in the running first. */
  const others = data.products.filter((p) => !ids.includes(p.id)).sort((a, b) => Number(a.candidate === 'excluded') - Number(b.candidate === 'excluded'))

  if (duelMode && products.length < 2) {
    return (
      <main className="wide">
        <Link to={back} className="crumb">
          <Glyph name="chevronLeft" /> {data.project.name}
        </Link>
        <div className="page-head">
          <PageHeading title={m.duel.open} of={data.project.name} />
        </div>
        <p className="muted" style={{ marginBottom: 12 }}>
          {board?.finished ? m.duel.done : m.duel.tooFew}
        </p>
        {won && board?.finished && <Confetti />}
        {mine.results.length > 0 && (
          <button type="button" className="btn" onClick={undo}>
            {m.duel.undo}
          </button>
        )}
        {results}
      </main>
    )
  }

  if (products.length < 2) {
    return (
      <main>
        <div className="empty">
          <p>{m.compare.tooFew}</p>
          <Link className="btn" to={back} style={{ marginTop: 12 }}>
            {m.compare.backToTable}
          </Link>
        </div>
      </main>
    )
  }

  const rows: { group: string; rows: Row[] }[] = [
    {
      group: m.product.basics,
      rows: [
        numeric(
          'price',
          m.field.price,
          (p) => p.price,
          'lower',
          (n) => fmt.money(n),
          (p) => p.priceNote,
        ),
        simple('retailer', m.field.retailer, (p) => p.retailer),
        numeric(
          'reviews',
          m.review.column,
          (p) => reviewSummary(p.reviews, 'product').score,
          'higher',
          (n) => `${fmt.number(n)}/100`,
          (p) =>
            (['product', 'shop'] as const)
              .map((about) => ({ about, s: reviewSummary(p.reviews, about) }))
              .filter(({ s }) => s.sources > 0)
              .map(({ about, s }) => m.review.summary(m.review.about[about], s.score!, s.sources))
              .join(' · '),
        ),
        simple('candidate', m.field.candidate, (p) => `${m.candidate[statusOf(p)]}${isFavorite(p, me.id) ? ` ★` : ''}`),
        numeric(
          'rating',
          m.field.rating,
          (p) => avgStars(p),
          'higher',
          (n) => fmt.number(Math.round(n * 10) / 10),
          () => '',
          (p) => {
            const a = avgStars(p)
            return a !== null ? <Stars value={Math.round(a)} label={m.field.rating} /> : null
          },
        ),
        simple('productType', m.field.productType, (p) => p.productType),
        simple('variant', m.field.variant, (p) => p.variant),
      ],
    },
    {
      group: m.product.properties,
      rows: data.properties.map((prop) => propertyRow(prop)),
    },
    {
      group: m.product.requirements,
      rows: [
        {
          key: 'verdict',
          label: m.field.checks,
          values: products.map((p) => JSON.stringify(data.summaries.get(p.id))),
          cells: products.map((p) => <Verdict summary={data.summaries.get(p.id)!} />),
        },
        ...(data.checkable.some((r) => WEIGHT[r.priority])
          ? [
              numeric(
                'fit',
                m.check.fit,
                (p) => data.summaries.get(p.id)!.fit,
                'higher',
                (n) => `${fmt.number(n)} %`,
                (p) => {
                  const s = data.summaries.get(p.id)!
                  return m.check.fitSummary(s.fit, s.fitOpen)
                },
              ),
            ]
          : []),
        ...data.checkable.map((r) => ({
          key: r.id,
          label: (
            <span className="row" style={{ gap: 6 }}>
              <PriorityTag p={r.priority} /> {r.label}
            </span>
          ),
          values: products.map((p) => evaluate(r, p, data.propMap)),
          cells: products.map((p) => <CheckMark result={evaluate(r, p, data.propMap)} manual={!!p.checks[r.id]} />),
        })),
      ],
    },
    {
      group: m.product.assessment,
      rows: [
        simple('overall', m.field.overall, (p) => p.overall),
        simple('pros', m.field.pros, (p) => p.pros),
        simple('cons', m.field.cons, (p) => p.cons),
        simple('comments', m.field.comments, (p) => p.comments),
        simple('exclusionReason', m.field.exclusionReason, (p) => exclusionText(p, m)),
      ],
    },
  ]

  function simple(key: string, label: string, get: (p: Product) => string): Row {
    const values = products.map(get)
    return { key, label, values, cells: values.map((v) => <span style={{ whiteSpace: 'pre-wrap' }}>{v}</span>) }
  }

  /**
   * A row of numbers placed side by side, each with a bar as long as its value (so 160 next to 180
   * looks like it) and its difference: with a direction the best value is green, the worst red and
   * the others show their distance to the best; without one the distance to the first product –
   * in a duel the one holding the place.
   */
  function numeric(
    key: string,
    label: ReactNode,
    get: (p: Product) => number | null | undefined,
    better: Better | undefined,
    show: (n: number) => string,
    fallback: (p: Product) => ReactNode = () => '',
    render?: (p: Product) => ReactNode,
  ): Row {
    const nums = products.map(get)
    const r = rank(nums, better)
    const signed = (d: number) => (d > 0 ? `+${show(d)}` : `−${show(-d)}`)
    const known = nums.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    const top = Math.max(...known.map(Math.abs))
    // From zero when all values are positive (lengths, prices); otherwise between smallest and largest.
    const share = (n: number, i: number) => (Math.min(...known) >= 0 ? (top > 0 ? n / top : 0) : r.scale[i])
    const first = nums[0]
    const firstName = products[0].model || displayName(products[0], m)
    return {
      key,
      label,
      values: products.map((p, i) => (nums[i] === null || nums[i] === undefined ? String(fallback(p) ?? '') : String(nums[i]))),
      cells: products.map((p, i) => {
        const n = nums[i]
        if (n === null || n === undefined) return fallback(p)
        const mark = r.best.has(i) ? 'best' : r.worst.has(i) ? 'worst' : ''
        const d = better ? r.delta[i] : i > 0 && typeof first === 'number' ? Math.round((n - first) * 1000) / 1000 : null
        const s = known.length > 1 ? share(n, i) : null
        return (
          <span className={`num-cell ${mark}`}>
            <span className="num-value">{render ? render(p) : show(n)}</span>
            {mark && <span className="sr-only"> ({m.compare[mark]})</span>}
            {s !== null && (
              <span className="num-bar" aria-hidden="true">
                <i style={{ width: `${Math.max(2, s * 100)}%` }} />
              </span>
            )}
            {d !== null && d !== 0 && <span className="num-delta">{better ? m.compare.toBest(signed(d)) : m.compare.toFirst(signed(d), firstName)}</span>}
            {d === 0 && !better && i > 0 && <span className="num-delta">{m.compare.sameAsFirst(firstName)}</span>}
          </span>
        )
      }),
    }
  }

  function propertyRow(prop: PropertyDef): Row {
    const label = (
      <>
        {prop.name}
        {prop.unit && <span className="muted"> ({prop.unit})</span>}
      </>
    )
    if (prop.type === 'number' || prop.type === 'rating') {
      const unit = prop.unit ? ` ${prop.unit}` : ''
      return numeric(
        prop.id,
        label,
        (p) => (typeof p.values[prop.id] === 'number' && isTyped(prop, p.values[prop.id]) ? (p.values[prop.id] as number) : null),
        prop.type === 'rating' ? 'higher' : directionOf(prop, data!.rules),
        (n) => (prop.type === 'number' ? formatValue(prop, n, m, fmt) : `${fmt.number(n)}${unit}`),
        (p) => formatValue(prop, p.values[prop.id], m, fmt),
      )
    }
    const values = products.map((p) => formatValue(prop, p.values[prop.id], m, fmt))
    if (prop.type === 'boolean')
      return {
        key: prop.id,
        label,
        values,
        cells: products.map((p) => {
          const v = p.values[prop.id]
          return typeof v === 'boolean' ? <YesNo value={v} /> : values[products.indexOf(p)]
        }),
      }
    return { key: prop.id, label, values, cells: values }
  }

  const differs = (r: Row) => new Set(r.values.map((v) => v.trim().toLowerCase())).size > 1
  const isEmpty = (r: Row) => r.values.every((v) => !v.trim())

  return (
    <main className="wide compare-page" style={{ maxWidth: `calc(${compareWidth}px + 2 * var(--gutter))` }}>
      <Link to={back} className="crumb">
        <Glyph name="chevronLeft" /> {data.project.name}
      </Link>
      <div className="page-head">
        <PageHeading title={duelMode ? m.duel.open : m.compare.title} of={data.project.name} />
        {!duelMode && <span className="count">{products.length}</span>}
        <span className="spacer" />
        {!duelMode && others.length > 0 && (
          <Menu
            label={m.compare.add}
            className="btn sm"
            scroll
            trigger={
              <>
                <Glyph name="plus" /> {m.compare.add}
              </>
            }
          >
            {(close) =>
              others.map((p) => (
                <button
                  key={p.id}
                  className={p.candidate === 'excluded' ? 'is-excluded' : ''}
                  onClick={() => {
                    close()
                    setParams({ ids: [...ids, p.id].join(',') })
                  }}
                >
                  {displayName(p, m)}
                </button>
              ))
            }
          </Menu>
        )}
        <label className="check">
          <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />
          {m.compare.onlyDifferences}
        </label>
      </div>
      {pair && board && match && (
        // Which of the two is better: the winner goes on (src/domain/duel.ts). The round and how
        // far along, with the same progress bar as when swiping.
        <div className="duel-bar">
          <p className="duel-question">
            <b>{m.duel.question}</b>
            <span className="muted small">
              {roundName(m, board, match)} · {m.duel.count(board.done + 1, board.total)}
            </span>
          </p>
          <div className="swipe-progress" aria-hidden="true">
            <i style={{ width: `${(board.done / board.total) * 100}%` }} />
          </div>
        </div>
      )}
      <SizeCompare products={products} data={data} open={sizeOpen} onToggle={setSizeOpen} />
      <div className={`compare-wrap${duelMode ? ' duel' : ''}`}>
        <table className={`compare${duelMode ? ' duel' : ''}`}>
          {!duelMode && (
            <colgroup>
              <col style={{ width: COMPARE_ROWHEAD }} />
              {products.map((p) => (
                <col key={p.id} style={{ width: 260 }} />
              ))}
            </colgroup>
          )}
          <thead>
            <tr>
              <th className="rowhead" />
              {products.map((p, column) => {
                const href = safeHref(p.url)
                const img = productImage(p)
                return (
                  <th key={p.id} scope="col" className={p.candidate === 'excluded' ? 'is-excluded' : undefined}>
                    {img && (
                      // The pictures decide a lot: a tap shows them large, all of them.
                      <button
                        type="button"
                        className="head-pic"
                        onClick={() => setGallery({ product: p, at: 0 })}
                        aria-label={m.image.openGallery(picturesOf(p).length)}
                      >
                        <img className="head-img" src={img} alt="" referrerPolicy="no-referrer" />
                        {picturesOf(p).length > 1 && <span className="head-count">{picturesOf(p).length}</span>}
                      </button>
                    )}
                    {p.brand && <div className="muted small">{p.brand}</div>}
                    {duelMode && !img && !href ? (
                      // Names alone: the name is the tile, and a tap on it chooses.
                      <button
                        key={p.id}
                        type="button"
                        className="head-name tile"
                        onClick={() => choose(column === 0 ? 'left' : 'right')}
                        aria-label={m.duel.pick(p.model || displayName(p, m))}
                      >
                        {p.model || displayName(p, m)}
                      </button>
                    ) : (
                      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                        <span className="head-name" style={{ flex: 1 }}>
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">
                              {p.model || displayName(p, m)}
                            </a>
                          ) : (
                            p.model || displayName(p, m)
                          )}
                        </span>
                        {!duelMode && (
                          <button
                            className="icon-btn sm"
                            aria-label={m.compare.remove}
                            title={m.compare.remove}
                            onClick={() => setParams({ ids: ids.filter((x) => x !== p.id).join(',') })}
                          >
                            <Glyph name="close" />
                          </button>
                        )}
                      </div>
                    )}
                    {href && <div className="muted small">{hostOf(p.url)}</div>}
                    {/* Star and verdict as in the product table: seen and set right here. */}
                    <div className="head-verdict">
                      <FavoriteToggle product={p} inDetails />
                      <VerdictCell product={p} inDetails />
                    </div>
                    {data.project.decisionProductId === p.id && (
                      <span className="pill fav" style={{ marginTop: 6 }}>
                        {m.project.decision}
                      </span>
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => {
              const visible = g.rows.filter((r) => !isEmpty(r) && (!onlyDiff || differs(r)))
              if (!visible.length) return null
              return [
                <tr className="group" key={`g-${g.group}`}>
                  <th className="rowhead" colSpan={products.length + 1} scope="colgroup">
                    {g.group}
                  </th>
                </tr>,
                ...visible.map((r) => {
                  const d = differs(r)
                  return (
                    <tr key={r.key} className={d ? 'differs' : ''}>
                      <th className="rowhead" scope="row">
                        {r.label}
                        {d && <span className="sr-only"> ({m.compare.differs})</span>}
                      </th>
                      {r.cells.map((c, i) => (
                        <td key={products[i].id} className={products[i].candidate === 'excluded' ? 'is-excluded' : undefined}>
                          {c}
                        </td>
                      ))}
                    </tr>
                  )
                }),
              ]
            })}
          </tbody>
        </table>
      </div>
      {pair && (
        // The choice sits at the bottom of the screen, where the thumb is – like when swiping.
        <div className="duel-actions" role="group" aria-label={m.duel.question}>
          {/* ✓ = take this one: a choice, not a swipe. "Later" sits quietly between the two. */}
          <div className="duel-choices">
            <button type="button" className="btn primary" onClick={() => choose('left')} aria-keyshortcuts="ArrowLeft">
              <Glyph name="check" />
              <span className="duel-name">{products[0].model || displayName(products[0], m)}</span>
            </button>
            {putOff ? (
              <button type="button" className="btn sm duel-later" onClick={putOff} aria-keyshortcuts="ArrowDown">
                {m.duel.skip}
              </button>
            ) : (
              <span />
            )}
            <button type="button" className="btn primary" onClick={() => choose('right')} aria-keyshortcuts="ArrowRight">
              <Glyph name="check" />
              <span className="duel-name">{products[1].model || displayName(products[1], m)}</span>
            </button>
          </div>
          {mine.results.length > 0 && (
            <div className="duel-more">
              <button type="button" className="link-btn small" onClick={undo}>
                {m.duel.undo}
              </button>
            </div>
          )}
        </div>
      )}
      {duelMode && results}
      {gallery && (
        <Gallery pictures={picturesOf(gallery.product)} name={displayName(gallery.product, m)} start={gallery.at} open onClose={() => setGallery(null)} />
      )}
    </main>
  )
}

const picturesOf = (p: Product) => [productImage(p), ...(p.images ?? []).filter(isPicture)].filter((x): x is string => !!x)
