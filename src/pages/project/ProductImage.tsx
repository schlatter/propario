import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { updateProduct } from '../../db/repo'
import type { Drawing, Product, ShapePart } from '../../db/types'
import type { Size } from '../../domain/size'
import { hostOf, safeHref } from '../../domain/values'
import { useI18n } from '../../i18n'
import {
  addPicture,
  fetchRemoteImage,
  ImageError,
  imageFromTransfer,
  isPicture,
  loadProductImage,
  makeMainPicture,
  pageState,
  productImage,
  removePicture,
  setDrawing,
  watchPages,
  type ImageErrorCode,
} from '../../images'
import { isDemo } from '../../demo'
import { MAX_PICTURES } from '../../shared/records.ts'
import type { ProductFacts } from '../../shared/product-facts.ts'
import { Glyph } from '../../ui/Glyph'
import { filledLabels } from '../../domain/display'
import { useConfirm, useToast } from '../../ui/Dialog'
import { picturesOf, usedIn3D, usesOf } from '../../ui/pictures'
import { Gallery } from './Gallery'
import { Menu } from '../../ui/Menu'
import { viewsOf } from '../../domain/pictures'
import { BookmarkSetup, PageStep } from './PageStep'
import { PictureViewDialog } from './PictureViewDialog'
import { drawingOf, formOf } from './useMeasured'

/**
 * Pictures in the product drawer: a strip as wide as the drawer that a finger swipes through
 * (a swipe here changes the picture, never the product), dots below, a tap opens the gallery.
 * One menu says what the picture is for, loads, adds or deletes pictures – the same in the gallery. Ctrl+V anywhere in the details (outside a text field)
 * or dropping on the strip adds a picture; a new picture never replaces one (src/images.ts).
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
  const { m, fmt } = useI18n()
  const confirm = useConfirm()
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ImageErrorCode | null>(null)
  /** Whether that error is the shop page's, not a picture's. */
  const [pageError, setPageError] = useState(false)
  const [over, setOver] = useState(false)
  /** The price the shop page states, offered when it differs from the product's price. */
  const [pagePrice, setPagePrice] = useState<number | null>(null)
  /** What the last page read filled in, to say so. */
  const [filled, setFilled] = useState<string[] | null>(null)
  const src = productImage(p)
  const stored = !!p.image
  const link = safeHref(p.url)
  const page = useSyncExternalStore(watchPages, () => pageState(p))
  // Neither picture nor price: the server could not read the page, the person's browser can. With
  // a price the page was read or is not needed, and a picture can still be pasted.
  const [setup, setSetup] = useState(false)
  const ask = canEdit && !!link && !src && p.price === null && page !== 'reading' && !busy && !isDemo()

  /** How many picture jobs run; several may, they are queued in src/images.ts. */
  const jobs = useRef(0)
  const run = async (job: () => Promise<{ facts: ProductFacts; filled: string[] } | void>, readsPage = false) => {
    jobs.current++
    setBusy(true)
    setError(null)
    setPagePrice(null)
    setFilled(null)
    try {
      const got = await job()
      if (got) setFilled(got.filled)
      // An empty price was filled already; a different one is only offered.
      if (got && got.facts.price !== undefined && p.price !== null && got.facts.price !== p.price) setPagePrice(got.facts.price)
    } catch (e) {
      setError(e instanceof ImageError ? e.code : 'failed')
      setPageError(readsPage)
      if (e instanceof ImageError && e.filled) setFilled(e.filled)
    } finally {
      if (--jobs.current === 0) setBusy(false)
    }
  }
  /** A pasted or dropped picture is always added – the first one becomes the main picture. */
  const take = (dt: DataTransfer | null) => {
    const got = imageFromTransfer(dt)
    if (!got) return false
    void run(async () => addPicture(p, 'file' in got ? got.file : (await fetchRemoteImage(got.url)).blob))
    return true
  }
  const addFiles = (files: File[]) =>
    run(async () => {
      for (const f of files) await addPicture(p, f)
    })
  // Ctrl+V anywhere in the details adds a picture – not only with the strip focused (a click on
  // it opens the gallery). Text fields keep their own paste.
  const takeRef = useRef(take)
  takeRef.current = take
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target
      if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      if (takeRef.current(e.clipboardData)) e.preventDefault()
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [])
  const further = (p.images ?? []).filter(isPicture)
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
  const [gallery, setGallery] = useState<number | null>(null)
  /** The picture whose side and part are being set (src/pages/project/PictureViewDialog.tsx). */
  const [marking, setMarking] = useState<string | null>(null)
  /** Picture `i` becomes the main one; the former main one stays as a further picture. By path, not position: the list may have changed meanwhile. */
  const makeMain = (i: number) => void makeMainPicture(p, pictures[i])
  const remove = async (i: number) => {
    const path = pictures[i]
    if (!(await confirm({ title: m.image.removeAsk, confirmLabel: m.common.delete, danger: true }))) return
    // The last picture gone: nothing is left to show large.
    if (pictures.length === 1) setGallery(null)
    await removePicture(p, path)
  }
  const read = useRef(0)
  /** Picture `i` becomes the dimension drawing, its front and side view found in it – or is none any more. */
  const toggleDrawing = async (i: number) => {
    const path = pictures[i]
    if (p.drawing?.src === path) {
      await setDrawing(p, null)
      return
    }
    const reading = ++read.current
    let drawing: Drawing | undefined
    let form: ShapePart[] = []
    await run(async () => {
      drawing = await drawingOf(path)
      form = await formOf(drawing, size)
    })
    // Another picture was marked meanwhile: that one counts.
    if (!drawing || reading !== read.current || !(await setDrawing(p, drawing, form))) return
    toast(m.pictureView.marked[drawing.side ? 'both' : drawing.front ? 'front' : 'none'])
  }
  /**
   * The menu for picture `i`, the same in the drawer and in the gallery: what the picture is for
   * (a tick says what it is already), then loading, adding and deleting.
   */
  const pictureMenu = (i: number) => (
    <Menu
      label={m.image.menu}
      className="btn sm"
      listClassName="picture-menu"
      floating
      trigger={
        <>
          <Glyph name="image" /> <span className="hide-narrow">{m.image.menu}</span>
        </>
      }
    >
      {(close) => {
        const act = (job: () => void) => () => {
          close()
          job()
        }
        const uses = stored ? usesOf(p, pictures[i]) : []
        const tick = (title?: string) => (
          <span className="tick">
            <Glyph name="check" title={title} />
          </span>
        )
        return (
          <>
            {stored && (
              <>
                <p className="menu-head">{m.pictureView.use}</p>
                <button type="button" aria-pressed={i === 0} onClick={act(() => i > 0 && makeMain(i))}>
                  <Glyph name="mainPicture" /> {m.gallery.isMain} {i === 0 && tick()}
                </button>
                <button type="button" aria-pressed={uses.includes('drawing')} onClick={act(() => void toggleDrawing(i))}>
                  <Glyph name="ruler" /> {m.pictureView.drawing} {uses.includes('drawing') && tick()}
                </button>
                <button type="button" aria-haspopup="dialog" onClick={act(() => setMarking(pictures[i]))}>
                  <Glyph name="cube" /> {m.pictureView.modelOpen} {usedIn3D(p, pictures[i]) && tick(m.pictureView.inUse)}
                </button>
                <hr />
              </>
            )}
            {/* Choosing never replaces: without a picture it becomes the main one, otherwise it is added. */}
            {(!stored || further.length < MAX_PICTURES) && (
              <button type="button" title={m.image.addFurtherHint} onClick={act(() => file.current?.click())}>
                <Glyph name={stored ? 'plus' : 'upload'} /> {stored ? m.image.addFurther : m.image.chooseFile}
              </button>
            )}
            {link && (
              <button type="button" disabled={busy} onClick={act(() => void run(() => loadProductImage(p, link), true))}>
                <Glyph name="refresh" /> {stored ? m.image.reload : m.image.fromLink}
              </button>
            )}
            {stored ? (
              <>
                <hr />
                <button type="button" className="danger" onClick={act(() => void remove(i))}>
                  <Glyph name="trash" /> {m.image.remove}
                </button>
              </>
            ) : (
              <p className="menu-note">{m.image.pasteHint}</p>
            )}
          </>
        )
      }}
    </Menu>
  )
  /** What the last picture job said: in the drawer and in the gallery, where it was started. */
  const notes = (
    <>
      {filled && (
        <p className="small" role="status">
          {filled.length ? m.pageImport.filled(filledLabels(filled, m)) : m.pageImport.nothing}
        </p>
      )}
      {pagePrice !== null && (
        <p className="small row" role="status">
          {m.image.pagePrice(fmt.money(pagePrice))}
          <button
            type="button"
            className="btn sm"
            onClick={async () => {
              await updateProduct(p, { price: pagePrice })
              setPagePrice(null)
            }}
          >
            {m.image.takePrice}
          </button>
        </p>
      )}
      {/* The step in the picture's place says it already. */}
      {error && !(ask && pageError && error === 'blocked') && (
        <p className="small pimg-error" role="alert">
          {m.image.error[error]}
        </p>
      )}
    </>
  )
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
        aria-label={src ? m.image.openGallery(pictures.length) : m.image.dropLabel}
        aria-busy={busy || page === 'reading'}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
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
        ) : (
          <span className="pimg-hint">{m.image.dropHint}</span>
        )}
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
        <input
          ref={file}
          type="file"
          accept="image/*"
          multiple
          hidden
          data-pick="add"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            void addFiles(files)
          }}
        />
      </div>
      {/* Said once, where the person is: in the gallery while it is open. */}
      {gallery === null && notes}
      {link && <BookmarkSetup href={link} open={setup} onClose={() => setSetup(false)} />}
      {marking && <PictureViewDialog product={p} src={marking} size={size} onClose={() => setMarking(null)} />}
      <Gallery
        pictures={pictures}
        name={name}
        start={gallery ?? 0}
        open={gallery !== null && pictures.length > 0}
        onClose={() => setGallery(null)}
        uses={(x) => usesOf(p, x)}
        menu={canEdit ? pictureMenu : undefined}
        notes={
          (busy || filled || pagePrice !== null || error) && (
            <>
              {busy && (
                <p className="small" role="status">
                  {m.image.working}
                </p>
              )}
              {notes}
            </>
          )
        }
      />
    </div>
  )
}
