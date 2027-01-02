import { cloneElement, type InputHTMLAttributes, isValidElement, type TextareaHTMLAttributes, useEffect, useId, useRef, useState } from 'react'

import { mayPass } from '../api'
import { db } from '../db/db'
import { useI18n } from '../i18n'
import { useCanEdit } from './canEdit'
import { InfoTip } from './InfoTip'

/**
 * Saves what was typed into a field. When that fails and may work in a moment, the error carries a
 * `retry` that saves it the same way again, on top of what is stored by then; SaveErrors
 * (src/App.tsx) offers it, also when the field itself is gone. Only the latest text is sent again.
 */
export function useSave(onCommit: (v: string) => unknown, settled?: (saved: boolean) => void) {
  const commit = useRef(onCommit)
  useEffect(() => {
    commit.current = onCommit
  })
  const latest = useRef<object | null>(null)
  const save = async (text: string): Promise<void> => {
    const mine = {}
    const account = db // each account has its own cache
    latest.current = mine
    try {
      await commit.current(text)
      if (latest.current === mine) settled?.(true)
    } catch (e) {
      if (latest.current === mine) {
        settled?.(false)
        if (mayPass(e) && account === db) e.retry = async () => (latest.current === mine && account === db ? save(text) : undefined)
      }
      throw e
    }
  }
  return save
}

/**
 * The draft of a field that saves when it is left. If saving fails, the stored value comes back
 * (src/sync.ts) but the typed text stays, marked as not saved: leaving the field sends it again,
 * Escape gives it up.
 */
function useDraft(value: string, onCommit: (v: string) => unknown, className?: string) {
  const { m } = useI18n()
  const [draft, setDraft] = useState(value)
  const [failed, setFailed] = useState(false)
  const sent = useRef<{ from: string; text: string } | null>(null)
  const settle = () => {
    sent.current = null
    setFailed(false)
  }
  const save = useSave(onCommit, (saved) => (saved ? settle() : setFailed(true)))
  useEffect(() => setDraft(sent.current?.from === value ? sent.current.text : value), [value])

  const commit = () => {
    if (draft === value) {
      // Typed back to what is stored; the same text still on its way stays remembered.
      if (sent.current?.text !== draft) settle()
      return
    }
    sent.current = { from: value, text: draft }
    void save(draft)
  }
  // Removed while someone still types in it (Back, a swipe to the next product): no blur comes.
  const leave = useRef(commit)
  useEffect(() => {
    leave.current = () => draft !== sent.current?.text && commit()
  })
  useEffect(() => () => leave.current(), [])

  const reset = () => {
    settle()
    setDraft(value)
  }
  const unsaved = failed && draft !== value
  const mark = unsaved ? { className: `${className ?? ''} unsaved`, 'aria-invalid': true, title: m.errors.notSaved } : {}
  return { draft, setDraft, commit, reset, mark }
}

/** What a field holds, as text: for somebody who may only view (src/ui/canEdit.ts). */
function FieldValue({ value, type, className = '' }: { value: string; type?: string; className?: string }) {
  const { m, fmt } = useI18n()
  const look = className.split(' ').filter((c) => c !== 'input' && c !== 'textarea')
  return <span className={['field-value', ...look].join(' ')}>{(type === 'date' && value ? fmt.date(value) : value) || m.common.none}</span>
}

type CommitInputProps = { value: string; onCommit: (v: string) => unknown } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>
type CommitTextareaProps = { value: string; onCommit: (v: string) => unknown } & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'>

/**
 * Text input that keeps its own draft and commits on blur or Enter.
 * Escape restores the stored value, and only that: a dialog around it stays open, so nobody loses
 * what they typed without seeing it. Avoids a database write per keystroke.
 */
export function CommitInput(props: CommitInputProps) {
  return useCanEdit() ? <DraftInput {...props} /> : <FieldValue value={props.value} type={props.type} className={props.className} />
}

function DraftInput({ value, onCommit, ...rest }: CommitInputProps) {
  const { draft, setDraft, commit, reset, mark } = useDraft(value, onCommit, rest.className)
  return (
    <input
      {...rest}
      {...mark}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        commit()
        rest.onBlur?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          // A half-typed date: the browser gives it as empty, and only the field itself can clear it.
          const half = e.currentTarget.validity.badInput
          if (draft !== value || half) e.preventDefault()
          if (half) e.currentTarget.value = value
          reset()
          e.stopPropagation()
        }
        rest.onKeyDown?.(e)
      }}
    />
  )
}

/** As CommitInput, for longer texts. */
export function CommitTextarea(props: CommitTextareaProps) {
  return useCanEdit() ? <DraftTextarea {...props} /> : <FieldValue value={props.value} className={props.className} />
}

function DraftTextarea({ value, onCommit, ...rest }: CommitTextareaProps) {
  const { draft, setDraft, commit, reset, mark } = useDraft(value, onCommit, rest.className)
  return (
    <textarea
      {...rest}
      {...mark}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (draft !== value) e.preventDefault()
          reset()
          e.stopPropagation()
        }
      }}
    />
  )
}

/**
 * A labelled control. `hint` says in a few words what belongs in it: behind a quiet ⓘ next to
 * the label (on hover, or while the control has focus), and read out as its description.
 * Whoever may only view types nothing and gets no hint.
 */
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: React.ReactNode; className?: string }) {
  const id = useId()
  const canEdit = useCanEdit()
  const control = hint && isValidElement<{ 'aria-describedby'?: string }>(children) ? cloneElement(children, { 'aria-describedby': id }) : children
  return (
    <label className={`field${className ? ` ${className}` : ''}`}>
      <span className="field-label-row">
        {label}
        {/* Not part of the control's name (it sits inside the label), but its description. */}
        {hint && canEdit && <InfoTip text={hint} id={id} inLabel />}
      </span>
      {control}
    </label>
  )
}
