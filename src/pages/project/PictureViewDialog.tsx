import { useRef, useState, type PointerEvent, type RefObject } from 'react'
import { PICTURE_VIEWS, type Corner, type Crop, type PictureView, type Product } from '../../db/types'
import { boxQuad, quadBox, type Quad } from '../../domain/rectify'
import { viewsOf } from '../../domain/pictures'
import type { Size } from '../../domain/size'
import { useI18n } from '../../i18n'
import { clearFrom3D, setDrawingPart, setPictureView } from '../../images'
import { Modal } from '../../ui/Dialog'
import { InfoTip } from '../../ui/InfoTip'
import { picturesOf, usedIn3D, usesOf } from '../../ui/pictures'
import { PictureMarks, pictureWords } from './Gallery'
import { formOf, measureOnce, useMeasured } from './useMeasured'

const WHOLE: Crop = { x: 0, y: 0, w: 1, h: 1 }
const clamp = (n: number) => Math.min(1, Math.max(0, n))
const r3 = (n: number) => Math.round(n * 1000) / 1000
/** The box round the corners, never past the picture's edge once rounded. */
const boxOf = (q: Corner[]): Crop => {
  const c = quadBox(q as Quad)
  const x = r3(c.x)
  const y = r3(c.y)
  return { x, y, w: Math.min(r3(c.w), 1 - x), h: Math.min(r3(c.h), 1 - y) }
}

/**
 * "For 3D", in the look of the large view: which side of the product a picture shows, by that
 * side's four corners in it. A photo from an angle is straightened (src/domain/rectify.ts). In the
 * dimension drawing the points frame its front or side view, which are found when it is marked;
 * here they are put right. Opened from the picture's menu and from the 3D view, for any picture.
 */
export function PictureViewDialog({
  product,
  src: start,
  side: startSide,
  size,
  onClose,
}: {
  product: Product
  src: string
  /** The side to start with; else the one the picture is marked for. */
  side?: PictureView
  size?: Size
  onClose: () => void
}) {
  const { m } = useI18n()
  const [src, setSrc] = useState(start)
  const [side, setSide] = useState<PictureView>(startSide ?? viewsOf(product.views, start)[0] ?? 'front')
  /**
   * What was set here, per side: a picture chosen for it, with its corners once they were moved.
   * Kept while another side is looked at; all of it is saved together.
   */
  const [set, setSet] = useState<Partial<Record<PictureView, { src: string; quad?: Corner[] }>>>({})
  const auto = useMeasured(src)
  const pictures = picturesOf(product)
  /** In the drawing the front and the side are upright frames; its lines go on the 3D faces. */
  const frameOf = (v: PictureView, src: string) => (product.drawing?.src === src && v !== 'back' ? v : null)
  const framed = frameOf(side, src)
  /** The corners to start from: as saved, else round what stands out in the picture. */
  const startQuad = (v: PictureView, src: string, found: Crop | undefined): Corner[] => {
    const mark = product.views?.[v]?.src === src ? product.views[v] : undefined
    const frame = frameOf(v, src)
    return (frame ? undefined : mark?.quad) ?? boxQuad(mark?.crop ?? (frame && product.drawing?.[frame]) ?? found ?? WHOLE)
  }
  const here = set[side]?.src === src ? set[side].quad : undefined
  const quad = here ?? startQuad(side, src, auto?.crop)
  const setQuad = (quad: Corner[]) => setSet((all) => ({ ...all, [side]: { src, quad } }))
  const choose = (next: string) => {
    setSrc(next)
    // Tapped again, the picture shown keeps its corners.
    setSet((all) => ({ ...all, [side]: all[side]?.src === next ? all[side] : { src: next } }))
  }
  /** Another side, with the picture set for it here. */
  const turnTo = (v: PictureView) => {
    setSide(v)
    setSrc(set[v]?.src ?? src)
  }
  const move = (i: number, to: Corner) => {
    const p = { x: clamp(to.x), y: clamp(to.y) }
    if (!framed) return setQuad(quad.map((c, n) => (n === i ? p : c)))
    // A frame stays upright: the neighbours follow, the opposite corner stays.
    const o = quad[(i + 2) % 4]
    setQuad(quad.map((c, n) => (n === i ? p : n === (i + 2) % 4 ? c : (n + i) % 4 === 1 ? { x: o.x, y: p.y } : { x: p.x, y: o.y })))
  }
  const box = useRef<HTMLDivElement>(null)
  /** Nothing between the corners: no side to show. */
  const isEmpty = (c: Crop) => c.w < 0.02 || c.h < 0.02

  const save = async () => {
    // A side only looked at stays as it was; with nothing set, the side shown is taken as it is.
    const sides = Object.keys(set).length ? set : { [side]: { src, quad } }
    const chosen: { v: PictureView; src: string; quad: Corner[]; crop: Crop }[] = []
    for (const v of PICTURE_VIEWS) {
      const it = sides[v]
      if (!it) continue
      const quad = it.quad ?? startQuad(v, it.src, (await measureOnce(it.src))?.crop)
      const crop = boxOf(quad)
      if (!isEmpty(crop)) chosen.push({ v, src: it.src, quad, crop })
    }
    const parts = chosen.filter((c) => frameOf(c.v, c.src))
    const drawing = product.drawing && { ...product.drawing, ...Object.fromEntries(parts.map((c) => [c.v, c.crop])) }
    const form = drawing && parts.length ? await formOf(drawing, size) : []
    for (const { v, src, quad, crop } of chosen) {
      const frame = frameOf(v, src)
      if (frame) await setDrawingPart(product, src, frame, crop, form)
      else
        await setPictureView(
          product,
          src,
          v,
          crop,
          quad.map((c) => ({ x: r3(c.x), y: r3(c.y) })),
        )
    }
    onClose()
  }
  const remove = async () => {
    await clearFrom3D(product, src)
    onClose()
  }

  return (
    <Modal open onClose={onClose} labelledBy="pview-title" className="gallery">
      <div className="gallery-inner pview">
        <div className="gallery-head">
          <h2 id="pview-title" className="gallery-title">
            {m.pictureView.model}
          </h2>
        </div>
        <div className="gallery-stage pview-stage">
          <div
            ref={box}
            className="pview-pic"
            // In the picture's own shape, as large as the stage allows: the corners' shares then
            // match the picture exactly (also drawings without a size of their own).
            style={auto ? { aspectRatio: `${auto.nw} / ${auto.nh}`, width: `min(100cqw, calc(100cqh * ${auto.nw / auto.nh}))` } : undefined}
          >
            <img src={src} alt={m.gallery.alt(product.model, pictures.indexOf(src) + 1, pictures.length)} draggable={false} />
            <Corners
              quad={quad}
              labels={m.pictureView.cornerNames.map((name, i) => m.pictureView.cornerAt(name, Math.round(quad[i].x * 100), Math.round(quad[i].y * 100)))}
              box={box}
              onMove={move}
            />
          </div>
        </div>
        <div className="gallery-foot pview-foot">
          <p className="small">
            {framed ? m.pictureView.hintDrawing : m.pictureView.hint} {!framed && <InfoTip text={m.pictureView.angleHint} />}
          </p>
          <div className="row">
            <div className="seg" role="group" aria-label={m.pictureView.which}>
              {PICTURE_VIEWS.map((v) => (
                <button key={v} type="button" aria-pressed={side === v} onClick={() => turnTo(v)}>
                  {m.pictureView.views[v]}
                </button>
              ))}
            </div>
            <button type="button" className="btn sm" onClick={() => setQuad(boxQuad(WHOLE))}>
              {m.pictureView.whole}
            </button>
          </div>
          {pictures.length > 1 && (
            <div className="gallery-strip" role="group" aria-label={m.gallery.all}>
              {pictures.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  className={`gallery-thumb${c === src ? ' current' : ''}`}
                  aria-label={[m.pictureView.choice(i + 1), ...pictureWords(m, i === 0, usesOf(product, c))].join(' – ')}
                  aria-pressed={c === src}
                  onClick={() => choose(c)}
                >
                  <img src={c} alt="" draggable={false} />
                  <PictureMarks main={i === 0} uses={usesOf(product, c)} />
                </button>
              ))}
            </div>
          )}
          <div className="row">
            {usedIn3D(product, src) && (
              <button type="button" className="btn sm" onClick={() => void remove()}>
                {m.pictureView.remove}
              </button>
            )}
            <span className="spacer" />
            <button type="button" className="btn sm" onClick={onClose}>
              {m.common.cancel}
            </button>
            <button type="button" className="btn sm primary" onClick={() => void save()} disabled={isEmpty(boxOf(quad))}>
              {m.common.save}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** The four corners of a side, each a point to drag (or move with the arrow keys), joined by lines so its shape shows. */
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
