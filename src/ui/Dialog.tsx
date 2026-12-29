import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { Glyph } from './Glyph'

/** Native <dialog> as modal: focus handling and Escape come from the browser. */
export function Modal({
  open,
  onClose,
  children,
  className,
  labelledBy,
  mustDecide,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
  className?: string
  labelledBy?: string
  /** Only its buttons close it, not Escape or a tap beside it. */
  mustDecide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  // Taken off the page while open: closed first, so the browser gives the focus back.
  useLayoutEffect(() => {
    const d = ref.current
    return () => {
      if (d?.open) d.close()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={labelledBy}
      {...(mustDecide && { closedby: 'none' })}
      onCancel={(e) => {
        // React hands a nested dialog's Escape on to the outer one too; only its own counts.
        if (e.target !== ref.current) return
        e.preventDefault()
        if (!mustDecide) onClose()
      }}
      onMouseDown={(e) => {
        // Click on the backdrop closes the dialog.
        if (e.target === ref.current && !mustDecide) onClose()
      }}
    >
      {open && children}
    </dialog>
  )
}

/** The ✕ at the end of a dialog's title row, for one that is only looked at: nothing to save, nothing to answer. */
export function CloseButton({ onClose, autoFocus }: { onClose: () => void; autoFocus?: boolean }) {
  const { m } = useI18n()
  return (
    <button type="button" className="icon-btn dialog-close" onClick={onClose} aria-label={m.common.close} title={m.common.close} autoFocus={autoFocus}>
      <Glyph name="close" />
    </button>
  )
}

interface ConfirmOptions {
  title: string
  text?: string
  /** A list shown below the text, e.g. what an update would change. */
  items?: string[]
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  /** It opens by itself, maybe while someone types: no stray key or tap may dismiss it. */
  mustDecide?: boolean
}

type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>
const ConfirmCtx = createContext<ConfirmFn | null>(null)

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { m } = useI18n()
  // One after another: a question that comes while another is open waits for its answer.
  const [queue, setQueue] = useState<(ConfirmOptions & { id: number; resolve: (v: boolean) => void })[]>([])
  const state = queue[0]
  const asked = useRef(0)
  const confirmButton = useRef<HTMLButtonElement>(null)
  // After the modal has opened: the browser itself focuses the first button.
  useEffect(() => {
    if (state?.mustDecide) confirmButton.current?.focus()
  }, [state])
  const confirm = useCallback<ConfirmFn>((o) => {
    const id = ++asked.current
    return new Promise((resolve) => setQueue((q) => [...q, { ...o, id, resolve }]))
  }, [])
  const done = (v: boolean) => {
    state?.resolve(v)
    setQueue((q) => q.slice(1))
  }
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal open={!!state} onClose={() => done(false)} labelledBy="confirm-title" mustDecide={state?.mustDecide}>
        {state && (
          <div key={state.id} className="dialog" role="alertdialog" aria-describedby={state.text ? 'confirm-text' : undefined}>
            <h2 id="confirm-title">{state.title}</h2>
            {(state.text || state.items) && (
              <div id="confirm-text">
                {state.text && <p>{state.text}</p>}
                {state.items && (
                  <ul className="confirm-list">
                    {state.items.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="dialog-actions">
              <button className="btn" onClick={() => done(false)} autoFocus>
                {state.cancelLabel ?? m.common.cancel}
              </button>
              <button ref={confirmButton} className={`btn ${state.danger ? 'danger' : 'primary'}`} onClick={() => done(true)}>
                {state.confirmLabel ?? m.common.confirm}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </ConfirmCtx.Provider>
  )
}

export function useConfirm(): ConfirmFn {
  const c = useContext(ConfirmCtx)
  if (!c) throw new Error('useConfirm outside ConfirmProvider')
  return c
}

// ---------- toast ----------

const ToastCtx = createContext<(msg: string) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const box = useRef<HTMLDivElement>(null)
  // As a popover it lies above an open dialog such as the details; shown anew, also above a later one.
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el?.showPopover) return
    if (el.matches(':popover-open')) el.hidePopover()
    el.showPopover()
  }, [shown])
  const show = useCallback((text: string) => {
    setMsg(text)
    setShown((n) => n + 1)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 3200)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div aria-live="polite" role="status">
        {msg && (
          <div ref={box} popover="manual" className="toast">
            {msg}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)
