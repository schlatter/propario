/**
 * A product's pictures, large: opens at a chosen picture, steps with ‹ ›, the arrow keys, a swipe
 * or the thumbnails. Every picture fits the stage whole, upright or wide. A tap on the picture
 * enlarges it around the tapped spot (also how a phone zooms in); the enlarged picture scrolls. The
 * thumbnails say what a picture is: a star the main one (always first), a ruler the dimension drawing
 * (always last), a cube one used in 3D. Where one may edit, the menu from the details sits at the
 * bottom, for the picture shown.
 */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { Modal } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { useI18n } from '../../i18n'
import type { Messages } from '../../i18n/en'
import type { PictureUse } from '../../ui/pictures'

export function Gallery({
  pictures,
  name,
  start,
  open,
  onClose,
  main = pictures[0],
  uses,
  menu,
  notes,
}: {
  pictures: string[]
  name: string
  start: number
  open: boolean
  onClose: () => void
  /** The main picture, the first by default; null while it is not known. */
  main?: string | null
  /** What a picture is used for. */
  uses?: (src: string) => PictureUse[]
  /** The menu for picture `i`; absent when one may not edit. */
  menu?: (i: number) => ReactNode
  /** What the menu's last job said. */
  notes?: ReactNode
}) {
  const { m } = useI18n()
  /**
   * By address, not position: a picture made the main one or the drawing moves, and stays in view.
   * null: at `start`, whatever is there – a guest's pictures come one after another.
   */
  const [shown, setShown] = useState<string | null>(null)
  const place = useRef(start)
  /** Enlarged: the picture's size on screen and the spot (0–1) to keep in the middle. */
  const [zoom, setZoom] = useState<{ width: number; height: number; x: number; y: number } | null>(null)
  const zoomed = zoom !== null
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) {
      setShown(menu ? pictures[start] : null)
      setZoom(null)
    }
  }, [open, start])
  const count = pictures.length
  // One that was removed leaves its place to the next.
  const found = shown === null ? start : pictures.indexOf(shown)
  const at = Math.max(0, Math.min(found >= 0 ? found : place.current, count - 1))
  useEffect(() => {
    place.current = at
    if (shown === null || pictures[at] === shown) return
    setShown(pictures[at] ?? null)
    setZoom(null)
  })
  const go = (delta: number) => {
    if (count < 2) return
    setShown(pictures[(at + delta + count) % count])
    setZoom(null)
  }

  // ← → step through the pictures while the gallery is open.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      // Not while a dialog opened from here sits on top (setting a picture's view uses the arrows).
      const from = e.target instanceof Element ? e.target.closest('dialog') : null
      if (from && from !== stage.current?.closest('dialog')) return
      e.preventDefault()
      e.stopPropagation()
      go(e.key === 'ArrowLeft' ? -1 : 1)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  // A swipe steps too – unless the picture is zoomed in, then the finger moves the picture.
  const touch = useRef<{ x: number; y: number } | null>(null)

  /** Enlarges to 2.5 times the fitted size around the tapped spot, or back to fitted. */
  const toggleZoom = (e: MouseEvent<HTMLButtonElement>) => {
    if (zoom) return setZoom(null)
    // Enlarging chooses it: another one arriving before it does not take its place.
    setShown(pictures[at])
    const img = e.currentTarget.querySelector('img')
    const box = stage.current
    if (!img?.naturalWidth || !box) return
    const fit = Math.min(box.clientWidth / img.naturalWidth, box.clientHeight / img.naturalHeight)
    const width = img.naturalWidth * fit
    const height = img.naturalHeight * fit
    const r = box.getBoundingClientRect()
    // A keyboard press has no position: then the middle.
    const spot = (at: number, start: number, size: number, drawn: number) =>
      e.detail === 0 ? 0.5 : Math.min(1, Math.max(0, (at - start - (size - drawn) / 2) / drawn))
    setZoom({ width: width * 2.5, height: height * 2.5, x: spot(e.clientX, r.left, r.width, width), y: spot(e.clientY, r.top, r.height, height) })
  }
  // Keep the tapped spot in the middle of the screen.
  useLayoutEffect(() => {
    const box = stage.current
    if (!zoom || !box) return
    box.scrollLeft = zoom.width * zoom.x - box.clientWidth / 2
    box.scrollTop = zoom.height * zoom.y - box.clientHeight / 2
  }, [zoom])

  // The thumbnail of the picture shown, in sight: the drawing stands last.
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) strip.current?.children[at]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [open, at, count])

  if (!count) return null
  return (
    <Modal open={open} onClose={onClose} className="gallery" labelledBy="gallery-title">
      <div
        className="gallery-inner"
        // The gallery sits inside the details: its swipes are its own, not a step to another product.
        onTouchStart={(e) => {
          e.stopPropagation()
          touch.current = e.touches.length === 1 && !zoomed ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
        }}
        onTouchEnd={(e) => {
          e.stopPropagation()
          const s = touch.current
          touch.current = null
          if (!s) return
          const dx = e.changedTouches[0].clientX - s.x
          const dy = e.changedTouches[0].clientY - s.y
          if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx < 0 ? 1 : -1)
        }}
      >
        <div className="gallery-head">
          <h2 id="gallery-title" className="gallery-title">
            {name}
          </h2>
          <span className="gallery-count" aria-live="polite">
            {m.gallery.position(at + 1, count)}
          </span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={m.common.close} title={m.common.close}>
            <Glyph name="close" />
          </button>
        </div>
        <div ref={stage} className={`gallery-stage${zoomed ? ' zoomed' : ''}`}>
          {count > 1 && (
            <button type="button" className="gallery-nav prev" onClick={() => go(-1)} aria-label={m.gallery.prev} title={`${m.gallery.prev} (←)`}>
              <Glyph name="chevronLeft" />
            </button>
          )}
          <button type="button" className="gallery-picture" onClick={toggleZoom} aria-label={zoomed ? m.gallery.fit : m.gallery.zoom}>
            <img
              src={pictures[at]}
              alt={m.gallery.alt(name, at + 1, count)}
              referrerPolicy="no-referrer"
              draggable={false}
              style={zoom ? { width: zoom.width, height: zoom.height } : undefined}
            />
          </button>
          {count > 1 && (
            <button type="button" className="gallery-nav next" onClick={() => go(1)} aria-label={m.gallery.next} title={`${m.gallery.next} (→)`}>
              <Glyph name="chevronRight" />
            </button>
          )}
        </div>
        {notes && <div className="gallery-notes">{notes}</div>}
        {(count > 1 || menu) && (
          <div className="gallery-foot">
            {count > 1 && (
              <div ref={strip} className="gallery-strip" role="group" aria-label={m.gallery.all}>
                {pictures.map((src, i) => {
                  const use = uses?.(src) ?? []
                  return (
                    <button
                      key={src}
                      type="button"
                      className={`gallery-thumb${i === at ? ' current' : ''}`}
                      aria-current={i === at}
                      aria-label={[m.gallery.alt(name, i + 1, count), ...pictureWords(m, src === main, use)].join(' – ')}
                      onClick={() => {
                        setShown(src)
                        setZoom(null)
                      }}
                    >
                      <img src={src} alt="" referrerPolicy="no-referrer" draggable={false} />
                      <PictureMarks main={src === main} uses={use} />
                    </button>
                  )
                })}
              </div>
            )}
            {menu && <div className="gallery-menu">{menu(at)}</div>}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** What a picture is, on its thumbnail; `pictureWords` says the same in its label. */
export function PictureMarks({ main, uses }: { main: boolean; uses: PictureUse[] }) {
  const glyphs = [...(main ? (['star'] as const) : []), ...uses.map((u) => (u === 'drawing' ? ('ruler' as const) : ('cube' as const)))]
  return (
    <span className="gallery-marks" aria-hidden="true">
      {glyphs.map((g) => (
        <span key={g} className={`gallery-mark ${g}`}>
          <Glyph name={g} />
        </span>
      ))}
    </span>
  )
}
export const pictureWords = (m: Messages, main: boolean, uses: PictureUse[]) => [...(main ? [m.gallery.isMain] : []), ...uses.map((u) => m.pictureView[u])]
