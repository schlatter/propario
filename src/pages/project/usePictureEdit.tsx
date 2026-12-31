import { useEffect, useRef, useState, type ReactNode } from 'react'
import { updateProduct } from '../../db/repo'
import type { Drawing, Product, ShapePart } from '../../db/types'
import { filledLabels } from '../../domain/display'
import type { Size } from '../../domain/size'
import { safeHref } from '../../domain/values'
import { useI18n } from '../../i18n'
import {
  addPicture,
  fetchRemoteImage,
  ImageError,
  imageFromTransfer,
  isPicture,
  loadProductImage,
  makeMainPicture,
  removePicture,
  setDrawing,
  type ImageErrorCode,
} from '../../images'
import type { ProductFacts } from '../../shared/product-facts.ts'
import { MAX_PICTURES } from '../../shared/records.ts'
import { useConfirm, useToast } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { Menu } from '../../ui/Menu'
import { picturesOf, usedIn3D, usesOf } from '../../ui/pictures'
import { PictureViewDialog } from './PictureViewDialog'
import { drawingOf, formOf } from './useMeasured'

/**
 * Editing a product's pictures: the menu "Edit picture", its jobs and what they say, for the
 * details (ProductImage.tsx) and the large view from Side by side (src/pages/Compare.tsx).
 */
export function usePictureEdit(
  p: Product,
  {
    active,
    size,
    onEmpty,
  }: {
    /** Pasted and dropped pictures are taken: only where one may edit, and sees these pictures. */
    active: boolean
    size?: Size
    /** The last picture is about to go: nothing is left to show large. */
    onEmpty: () => void
  },
) {
  const { m, fmt } = useI18n()
  const confirm = useConfirm()
  const toast = useToast()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ImageErrorCode | null>(null)
  /** Whether that error is the shop page's, not a picture's. */
  const [pageError, setPageError] = useState(false)
  /** The price the shop page states, offered when it differs from the product's price. */
  const [pagePrice, setPagePrice] = useState<number | null>(null)
  /** What the last page read filled in, to say so. */
  const [filled, setFilled] = useState<string[] | null>(null)
  const stored = !!p.image
  const link = safeHref(p.url)
  const pictures = picturesOf(p)
  const further = (p.images ?? []).filter(isPicture)
  /** The picture whose side and part are being set (src/pages/project/PictureViewDialog.tsx). */
  const [marking, setMarking] = useState<string | null>(null)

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
    if (!active) return false
    const got = imageFromTransfer(dt)
    if (!got) return false
    void run(async () => addPicture(p, 'file' in got ? got.file : (await fetchRemoteImage(got.url)).blob))
    return true
  }
  const addFiles = (files: File[]) =>
    run(async () => {
      for (const f of files) await addPicture(p, f)
    })
  // Ctrl+V anywhere in the details or in the large view adds a picture – not only with the strip
  // focused (a click on it opens the gallery). Text fields keep their own paste.
  const takeRef = useRef(take)
  takeRef.current = take
  useEffect(() => {
    if (!active) return
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target
      if (t instanceof Element && t.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
      if (takeRef.current(e.clipboardData)) e.preventDefault()
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [active])

  /** Picture `i` becomes the main one; the former main one stays as a further picture. By path, not position: the list may have changed meanwhile. */
  const makeMain = (i: number) => void makeMainPicture(p, pictures[i])
  const remove = async (i: number) => {
    const path = pictures[i]
    if (!(await confirm({ title: m.image.removeAsk, confirmLabel: m.common.delete, danger: true }))) return
    // The last picture gone: nothing is left to show large.
    if (pictures.length === 1) onEmpty()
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
   * The menu for picture `i`, the same in the details and in every large view: what the picture is for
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
  /** What the last picture job said. `told`: a refused shop page is explained elsewhere already. */
  const notes = (told = false) => (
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
      {error && !(told && pageError && error === 'blocked') && (
        <p className="small pimg-error" role="alert">
          {m.image.error[error]}
        </p>
      )}
    </>
  )
  /** The same for the large view, with the word that a job runs; null when there is nothing to say. */
  const largeNotes: ReactNode =
    busy || filled || pagePrice !== null || error ? (
      <>
        {busy && (
          <p className="small" role="status">
            {m.image.working}
          </p>
        )}
        {notes()}
      </>
    ) : null
  /** Forgets what the last job said, but not a price still on offer; a job still running says its own when it is done. */
  const clearRead = () => {
    setError(null)
    setFilled(null)
  }
  const clearNotes = () => {
    clearRead()
    setPagePrice(null)
  }
  /** What "Add picture" opens; it stays on the page while the menu is used. */
  const fileInput = (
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
  )
  const viewDialog = marking && <PictureViewDialog product={p} src={marking} size={size} onClose={() => setMarking(null)} />

  return { busy, take, pictureMenu, notes, largeNotes, clearRead, clearNotes, fileInput, viewDialog }
}
