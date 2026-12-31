import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Product } from '../../db/types'
import { isDemo } from '../../demo'
import { viewsOf } from '../../domain/pictures'
import type { Size } from '../../domain/size'
import { hostOf, safeHref } from '../../domain/values'
import { useI18n } from '../../i18n'
import { pageState, productImage, watchPages } from '../../images'
import { Glyph } from '../../ui/Glyph'
import { picturesOf, usesOf } from '../../ui/pictures'
import { Gallery } from './Gallery'
import { BookmarkSetup, PageStep } from './PageStep'
import { usePictureEdit } from './usePictureEdit'

/**
 * Pictures in the product drawer: a strip as wide as the drawer that a finger swipes through
 * (a swipe here changes the picture, never the product), dots below, a tap opens the gallery.
 * One menu says what the picture is for, loads, adds or deletes pictures – the same in the gallery
 * (usePictureEdit.tsx). Ctrl+V anywhere in the details (outside a text field) or dropping on the
 * strip adds a picture; a new picture never replaces one (src/images.ts).
 */
export function ProductImage({
  product: p,
  name,
  canEdit,
  actions,
  size,
  onBrickset,
}: {
  product: Product
  name: string
  canEdit: boolean
  actions?: ReactNode
  size?: Size
  /** Fills a LEGO set from Brickset; absent for anything else. */
  onBrickset?: () => void
}) {
  const { m } = useI18n()
  const track = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)
  /** Where the gallery opened; null while it is closed. */
  const [gallery, setGallery] = useState<number | null>(null)
  const { busy, take, pictureMenu, notes, largeNotes, fileInput, viewDialog } = usePictureEdit(p, { active: canEdit, size, onEmpty: () => setGallery(null) })
  const src = productImage(p)
  const link = safeHref(p.url)
  const page = useSyncExternalStore(watchPages, () => pageState(p))
  // Neither picture nor price: the server could not read the page, the person's browser can. With
  // a price the page was read or is not needed, and a picture can still be pasted.
  const [setup, setSetup] = useState(false)
  const ask = canEdit && !!link && !src && p.price === null && page !== 'reading' && !busy && !isDemo()

  /** All pictures: the main one first, the dimension drawing last. */
  const pictures = picturesOf(p)
  /** The picture in view: follows the strip's scroll position. */
  const [shownAt, setShownAt] = useState(0)
  const at = Math.min(shownAt, Math.max(0, pictures.length - 1))
  /** Set while the strip scrolls to a chosen picture: its passing positions are not choices. */
  const heading = useRef<number | null>(null)
  const show = (i: number) => {
    const t = track.current
    heading.current = t && Math.round(t.scrollLeft / t.clientWidth) !== i ? i : null
    if (t) t.scrollTo({ left: i * t.clientWidth })
    setShownAt(i)
  }
  const onTrackScroll = (t: HTMLDivElement) => {
    const i = Math.round(t.scrollLeft / t.clientWidth)
    if (heading.current !== null) {
      if (i !== heading.current) return
      heading.current = null
    }
    setShownAt(i)
  }
  // Made the main picture or the drawing, a picture changes its place: the strip goes with it.
  const inView = useRef({ order: '', src: '' })
  const order = pictures.join()
  useLayoutEffect(() => {
    const before = inView.current
    const now = pictures.indexOf(before.src)
    if (before.order !== order && now >= 0 && now !== at) {
      inView.current = { order, src: before.src }
      show(now)
    } else inView.current = { order, src: pictures[at] ?? '' }
  }, [order, at])
  const openGallery = () => {
    if (!src) return
    setGallery(at)
  }

  return (
    <div className="pimg">
      <div
        className={`pimg-stage${over ? ' over' : ''}${src ? ' zoomable' : ' empty'}${ask ? ' ask' : ''}`}
        tabIndex={0}
        // A tap opens the gallery; a swipe scrolls the strip and is no tap.
        onClick={openGallery}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return
          if ((e.key === 'Enter' || e.key === ' ') && src) {
            e.preventDefault()
            openGallery()
          } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && pictures.length > 1) {
            e.preventDefault()
            show(Math.min(pictures.length - 1, Math.max(0, at + (e.key === 'ArrowLeft' ? -1 : 1))))
          }
        }}
        role="group"
        aria-roledescription={pictures.length > 1 ? 'carousel' : undefined}
        aria-label={src ? (canEdit ? m.image.openGallery(pictures.length) : m.image.openGalleryViewOnly(pictures.length)) : canEdit ? m.image.dropLabel : name}
        aria-busy={busy || page === 'reading'}
        onDragOver={(e) => {
          e.preventDefault()
          if (canEdit) setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          take(e.dataTransfer)
        }}
      >
        {src ? (
          <div ref={track} className="pimg-track" onPointerDown={() => (heading.current = null)} onScroll={(e) => onTrackScroll(e.currentTarget)}>
            {pictures.map((pic, i) => (
              <div className="pimg-slide" key={pic} aria-hidden={i !== at}>
                <img src={pic} alt={i === 0 ? name : m.gallery.alt(name, i + 1, pictures.length)} referrerPolicy="no-referrer" draggable={false} />
                {(p.drawing?.src === pic || viewsOf(p.views, pic).length > 0) && (
                  <span className="pimg-view">
                    {[...(p.drawing?.src === pic ? [m.pictureView.drawing] : []), ...viewsOf(p.views, pic).map((v) => m.pictureView.views[v])].join(' · ')}
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : ask ? (
          <PageStep href={link} refused={page === 'refused'} onSetup={() => setSetup(true)} onBrickset={onBrickset} />
        ) : canEdit ? (
          <span className="pimg-hint">{m.image.dropHint}</span>
        ) : null}
        {/* With a mouse: quiet arrows at the edges; a finger swipes, the keyboard uses ← →. */}
        {pictures.length > 1 && (
          <>
            <button
              type="button"
              className="pimg-nav prev"
              tabIndex={-1}
              hidden={at === 0}
              aria-label={m.gallery.prev}
              title={m.gallery.prev}
              onClick={(e) => {
                e.stopPropagation()
                show(at - 1)
              }}
            >
              <span>
                <Glyph name="chevronLeft" />
              </span>
            </button>
            <button
              type="button"
              className="pimg-nav next"
              tabIndex={-1}
              hidden={at === pictures.length - 1}
              aria-label={m.gallery.next}
              title={m.gallery.next}
              onClick={(e) => {
                e.stopPropagation()
                show(at + 1)
              }}
            >
              <span>
                <Glyph name="chevronRight" />
              </span>
            </button>
          </>
        )}
        {(busy || page === 'reading') && <span className="pimg-busy">{m.image.working}</span>}
      </div>
      <div className="pimg-bar">
        {pictures.length > 1 && (
          <div className="pimg-dots" role="group" aria-label={m.gallery.all}>
            {pictures.map((pic, i) => (
              <button key={pic} type="button" aria-label={m.image.view(i + 1)} aria-current={i === at} onClick={() => show(i)}>
                <span />
              </button>
            ))}
          </div>
        )}
        <span className="spacer" />
        {actions}
        {canEdit && pictureMenu(at)}
        {link && !ask && (
          // The shop page, at hand: it is where the product is bought and checked.
          <a className="btn sm primary product-link" href={link} target="_blank" rel="noopener noreferrer">
            <Glyph name="out" /> {hostOf(p.url) || m.common.openLink}
          </a>
        )}
        {fileInput}
      </div>
      {/* Said once, where the person is: in the gallery while it is open. */}
      {/* A refused page is said by the step in the picture's place. */}
      {gallery === null && notes(ask)}
      {link && <BookmarkSetup href={link} open={setup} onClose={() => setSetup(false)} />}
      {viewDialog}
      <Gallery
        pictures={pictures}
        name={name}
        start={gallery ?? 0}
        open={gallery !== null && pictures.length > 0}
        onClose={() => setGallery(null)}
        uses={(x) => usesOf(p, x)}
        menu={canEdit ? pictureMenu : undefined}
        notes={largeNotes}
      />
    </div>
  )
}
