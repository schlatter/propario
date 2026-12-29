import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { PICTURE_VIEWS, type Corner, type Crop, type PictureView, type Product } from '../../db/types'
import { boxQuad, quadBox, type Quad } from '../../domain/rectify'
import { formFromProfiles, profileSteps } from '../../domain/form'
import { viewsOf } from '../../domain/pictures'
import type { Size } from '../../domain/size'
import { useI18n } from '../../i18n'
import { setDrawing, setPictureView } from '../../images'
import { Modal } from '../../ui/Dialog'
import { looksDrawn, readDrawing, readRows, useMeasured } from './useMeasured'

const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 }
const clamp = (n: number) => Math.min(1, Math.max(0, n))
/** The box between two corners, as shares of the picture. */
const between = (a: { x: number; y: number }, b: { x: number; y: number }): Crop => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})
const round = (c: Crop): Crop => {
  const r = (n: number) => Math.round(n * 1000) / 1000
  const x = r(c.x)
  const y = r(c.y)
  return { x, y, w: Math.min(r(c.w), 1 - x), h: Math.min(r(c.h), 1 - y) }
}

/** What a picture is for 3D and the sizes to scale: a dimension drawing, one side of the product, or neither. */
type Kind = 'drawing' | PictureView | null
type Frame = 'front' | 'side'

/**
 * Says what a picture shows, for 3D and the sizes to scale. A dimension drawing gives the form
 * and the product's lines: its front and side view are found in it (src/domain/drawing.ts), and
 * the form is read from them. A photo or drawing of one side fills that side. Every part can be
 * set by hand: drag a frame, or tap two corners one after the other; with the keyboard the arrow
 * keys move it and, with Shift, change its size.
 *
 * From 3D ("Put the photo on the front") it only sets the front and its corners, in one of `choices`.
 */
export function PictureViewDialog({
  product,
  src: start,
  size,
  choices,
  onClose,
}: {
  product: Product
  src: string
  size?: Size
  /** Only the front, opened on its corners – for a photo taken from an angle – in one of these pictures. */
  choices?: string[]
  onClose: () => void
}) {
  const { m } = useI18n()
  const frontOnly = !!choices
  const [src, setSrc] = useState(start)
  const marked = viewsOf(product.views, src)
  const isDrawing = product.drawing?.src === src
  /** This picture's own part for a side, when it is marked as it. */
  const cropFor = (v: Kind, src: string) => (v && v !== 'drawing' && product.views?.[v]?.src === src ? product.views[v]!.crop : null)
  const [kind, setKindState] = useState<Kind>(frontOnly ? 'front' : isDrawing ? 'drawing' : (marked[0] ?? 'front'))
  const touched = useRef(frontOnly || isDrawing || marked.length > 0)
  /** For a photo taken from an angle: the side's four corners in it, or null for a plain frame. */
  const quadFor = (k: Kind, src: string) => (k && k !== 'drawing' && product.views?.[k]?.src === src ? (product.views[k]!.quad ?? null) : null)
  const [quad, setQuad] = useState<Corner[] | null>(quadFor(kind, src))
  const [cornersOn, setCornersOn] = useState(frontOnly || !!quadFor(kind, src))
  /** One side: its part, null while found automatically. */
  const [crop, setCrop] = useState<Crop | null>(cropFor(kind, src))
  /** A drawing: where its front and side view are, and which of the two frames is being set. */
  const [parts, setParts] = useState<{ front: Crop | null; side: Crop | null }>(
    isDrawing ? { front: product.drawing!.front, side: product.drawing!.side } : { front: null, side: null },
  )
  const [frame, setFrame] = useState<Frame>('front')
  const [found, setFound] = useState(isDrawing)
  /** Chosen as a drawing by hand, but it does not look like one: said, and no frames set. */
  const [doubtful, setDoubtful] = useState(false)
  /** The first of two tapped corners. */
  const [corner, setCorner] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const auto = useMeasured(src)

  /** Whether a frame was set by hand: a search nobody asked for leaves it alone. */
  const framed = useRef(false)
  const find = async (asked = false) => {
    const v = await readDrawing(src)
    if (framed.current && !asked) return setFound(true)
    setParts(v)
    setFrame(v.front || !v.side ? 'front' : 'side')
    setFound(true)
  }
  /** Views are "found" in many a photo too: without being asked, only a picture that looks like a drawing is searched. */
  const findIfDrawn = async () => {
    if (await looksDrawn(src)) return find()
    setDoubtful(true)
    setFound(true)
  }
  // A picture nobody has set yet that looks like a drawing: offer it as one, with its views found.
  useEffect(() => {
    if (touched.current) return
    void looksDrawn(src).then((drawn) => {
      if (!drawn || touched.current) return
      setKindState('drawing')
      void find()
    })
  }, [])
  const setKind = (k: Kind) => {
    touched.current = true
    setKindState(k)
    setCrop(cropFor(k, src))
    setQuad(quadFor(k, src))
    setCornersOn(!!quadFor(k, src))
    setCorner(null)
    if (k === 'drawing' && !found) void findIfDrawn()
  }
  /** Another picture for the front, with its own corners where it has some. */
  const choose = (next: string) => {
    if (next === src) return
    setSrc(next)
    setCrop(cropFor('front', next))
    setQuad(quadFor('front', next))
    setCornersOn(true)
    setCorner(null)
  }

  /** The frame being set and how to change it. */
  const active: Crop | null = kind === 'drawing' ? parts[frame] : (crop ?? auto?.crop ?? WHOLE)
  const setActive = (c: Crop) => {
    touched.current = true
    if (kind !== 'drawing') return setCrop(c)
    framed.current = true
    setParts((p) => ({ ...p, [frame]: c }))
  }
  /** Until a frame is there, the line above the picture says why there is none. */
  const unframed = doubtful && !parts.front && !parts.side

  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (cornersOn && kind !== 'drawing') return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { ...at(e), moved: false }
  }
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const p = at(e)
    if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) < 0.02) return
    d.moved = true
    setCorner(null)
    setActive(between(d, p))
  }
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    // A tap: the first sets a corner, the second the opposite one.
    const p = at(e)
    if (!corner) setCorner(p)
    else {
      const c = between(corner, p)
      if (c.w > 0.02 && c.h > 0.02) setActive(c)
      setCorner(null)
    }
  }
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.altKey ? 0.002 : 0.01
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
    if (!d) return
    e.preventDefault()
    const c = { ...(active ?? WHOLE) }
    if (e.shiftKey) {
      c.w = Math.max(0.02, Math.min(1 - c.x, c.w + d[0]))
      c.h = Math.max(0.02, Math.min(1 - c.y, c.h + d[1]))
    } else {
      c.x = clamp(Math.min(1 - c.w, c.x + d[0]))
      c.y = clamp(Math.min(1 - c.h, c.y + d[1]))
    }
    setActive(c)
  }
  const pct = (n: number) => `${Math.round(n * 100)} %`
  /** The corners shown: as set, or the frame's corners to start from. */
  const shownQuad: Corner[] = quad ?? boxQuad(active ?? WHOLE)
  const moveCorner = (i: number, p: Corner) => {
    touched.current = true
    setQuad(shownQuad.map((c, n) => (n === i ? { x: clamp(p.x), y: clamp(p.y) } : c)))
  }
  const box = useRef<HTMLDivElement>(null)

  const save = async () => {
    if (kind === 'drawing') {
      const drawing = { src, front: parts.front && round(parts.front), side: parts.side && round(parts.side) }
      // The form comes from the side view at once – unless one was set already.
      let shape
      const full = size?.width && size.height && size.depth ? (size as Required<Size>) : null
      if (full && drawing.side && !product.shape?.length) {
        const rows = await readRows(src, drawing.side)
        const frontRows = drawing.front ? await readRows(src, drawing.front) : null
        const form = rows ? formFromProfiles(full, profileSteps(rows), frontRows ?? undefined) : []
        if (form.length) shape = form
      }
      await setDrawing(product, drawing, shape)
    } else {
      // From 3D only the front is set: a drawing stays the drawing.
      if (isDrawing && !frontOnly) await setDrawing(product, null)
      const q = kind && cornersOn ? shownQuad : null
      const r3 = (n: number) => Math.round(n * 1000) / 1000
      await setPictureView(
        product,
        src,
        kind,
        q ? round(quadBox(q as Quad)) : kind && crop ? round(crop) : null,
        q ? q.map((c) => ({ x: r3(c.x), y: r3(c.y) })) : undefined,
      )
    }
    onClose()
  }

  const frameStyle = (c: Crop) => ({ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%` })
  const status = corner
    ? m.pictureView.secondCorner
    : cornersOn && kind !== 'drawing'
      ? m.pictureView.cornersHint
      : kind === 'drawing'
        ? !found
          ? m.pictureView.finding
          : unframed
            ? null
            : parts[frame]
              ? m.pictureView.frameSet(m.pictureView.frames[frame])
              : m.pictureView.frameMissing(m.pictureView.frames[frame])
        : crop
          ? m.pictureView.drawn
          : m.pictureView.automatic

  return (
    <Modal open onClose={onClose} labelledBy="pview-title" className="pview-modal">
      <div className="dialog pview">
        <h2 id="pview-title">{frontOnly ? m.model3d.photoFront : m.pictureView.title}</h2>
        {choices ? (
          choices.length > 1 && (
            <div className="pview-choices" role="group" aria-label={m.gallery.all}>
              {choices.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  className="pview-choice"
                  aria-label={m.pictureView.choice(i + 1)}
                  aria-pressed={c === src}
                  onClick={() => choose(c)}
                >
                  <img src={c} alt="" draggable={false} />
                </button>
              ))}
            </div>
          )
        ) : (
          <div className="seg" role="group" aria-label={m.pictureView.which}>
            <button type="button" aria-pressed={kind === 'drawing'} onClick={() => setKind('drawing')}>
              {m.pictureView.drawing}
            </button>
            {PICTURE_VIEWS.map((v) => (
              <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)}>
                {m.pictureView.views[v]}
              </button>
            ))}
            <button type="button" aria-pressed={kind === null} onClick={() => setKind(null)}>
              {m.pictureView.none}
            </button>
          </div>
        )}
        {kind && (
          <>
            {/* While corners are set from 3D, the line below the picture says how. */}
            {!(frontOnly && cornersOn) && (
              <p className="muted small" aria-live="polite">
                {kind !== 'drawing' ? m.pictureView.hint : unframed ? m.pictureView.notDrawn : m.pictureView.hintDrawing}
              </p>
            )}
            {kind === 'drawing' && (
              <div className="seg" role="group" aria-label={m.pictureView.frameWhich}>
                {(['front', 'side'] as const).map((f) => (
                  <button key={f} type="button" aria-pressed={frame === f} onClick={() => (setFrame(f), setCorner(null))}>
                    {m.pictureView.frames[f]}
                  </button>
                ))}
              </div>
            )}
            <div
              ref={box}
              className="pview-pic"
              // As wide as the picture's own shape allows in the space: the frame's shares then
              // match the picture exactly (also drawings without a size of their own).
              style={auto ? { aspectRatio: `${auto.nw} / ${auto.nh}`, width: `min(100%, calc(var(--pview-h) * ${auto.nw / auto.nh}))` } : undefined}
              tabIndex={0}
              role="group"
              aria-roledescription={m.pictureView.area}
              aria-label={
                active
                  ? m.pictureView.areaLabel(pct(active.x), pct(active.y), pct(active.w), pct(active.h))
                  : m.pictureView.frameMissing(m.pictureView.frames[frame])
              }
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => (drag.current = null)}
              onKeyDown={onKey}
            >
              <img src={src} alt="" draggable={false} />
              {kind === 'drawing' ? (
                (['front', 'side'] as const).map(
                  (f) =>
                    parts[f] && (
                      <span key={f} className={`pview-frame${f === frame ? '' : ' other'}`} style={frameStyle(parts[f]!)} aria-hidden="true">
                        <span className={`pview-frame-label${parts[f]!.x > 0.5 ? ' flip' : ''}`}>{m.pictureView.frames[f]}</span>
                      </span>
                    ),
                )
              ) : cornersOn ? (
                <Corners quad={shownQuad} labels={m.pictureView.cornerNames} box={box} onMove={moveCorner} />
              ) : (
                <span className={`pview-frame${crop ? '' : ' auto'}`} style={frameStyle(active!)} aria-hidden="true" />
              )}
              {corner && <span className="pview-corner" style={{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }} aria-hidden="true" />}
            </div>
            <div className="row pview-tools">
              <span className="muted small" aria-live="polite">
                {status}
              </span>
              <span className="spacer" />
              {kind === 'drawing' ? (
                <button type="button" className="btn sm" onClick={() => void find(true)}>
                  {m.pictureView.auto}
                </button>
              ) : (
                <>
                  <button type="button" className="btn sm" aria-pressed={cornersOn} onClick={() => setCornersOn((on) => !on)}>
                    {m.pictureView.cornersToggle}
                  </button>
                  <button type="button" className="btn sm" onClick={() => setCrop(null)} disabled={!crop || cornersOn}>
                    {m.pictureView.auto}
                  </button>
                  <button type="button" className="btn sm" onClick={() => (setCrop(WHOLE), setQuad(null))}>
                    {m.pictureView.whole}
                  </button>
                </>
              )}
            </div>
          </>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            {m.common.cancel}
          </button>
          <button type="button" className="btn primary" onClick={() => void save()} disabled={kind === 'drawing' && !parts.front && !parts.side}>
            {m.common.save}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * The four corners of a side in a photo taken from an angle, each a point to drag (or move with
 * the arrow keys), joined by lines so the shape of the side shows.
 */
function Corners({
  quad,
  labels,
  box,
  onMove,
}: {
  quad: Corner[]
  labels: string[]
  box: RefObject<HTMLDivElement | null>
  onMove: (i: number, p: Corner) => void
}) {
  const at = (e: PointerEvent<HTMLButtonElement>) => {
    const r = box.current!.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }
  return (
    <>
      <svg className="pview-quad" viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={quad.map((c) => `${c.x},${c.y}`).join(' ')} vectorEffect="non-scaling-stroke" />
      </svg>
      {quad.map((c, i) => (
        <button
          key={i}
          type="button"
          className="pview-handle"
          style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
          aria-label={labels[i]}
          onPointerDown={(e) => {
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(i, at(e))
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.02 : 0.005
            const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
            if (!d) return
            e.preventDefault()
            e.stopPropagation()
            onMove(i, { x: c.x + d[0], y: c.y + d[1] })
          }}
        />
      ))}
    </>
  )
}
