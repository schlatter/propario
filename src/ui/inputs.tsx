import { cloneElement, type InputHTMLAttributes, isValidElement, type TextareaHTMLAttributes, useEffect, useId, useRef, useState } from 'react'

import { mayPass } from '../api'
import { db } from '../db/db'
import { useI18n } from '../i18n'
import { useCanEdit } from './canEdit'
import { InfoTip } from './InfoTip'

/** The newest text typed for each value, in whichever field, until it is saved: an older one is not sent again over it. */
const newest = new Map<string, object>()

/**
 * Saves what was typed into a field. When that fails and may work in a moment, the error carries a
 * `retry` that saves it the same way again, on top of what is stored by then; SaveErrors
 * (src/App.tsx) offers it, also when the field itself is gone. Only the newest text is sent again.
 * `saves` names the value, `<record's id>.<field>`: the same name wherever it can be typed, such as
 * in the table and in the details.
 */
export function useSave(saves: string, onCommit: (v: string) => unknown, settled?: (failed: object | null) => void) {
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
      const saving = commit.current(text)
      if (saving) newest.set(saves, mine) // an emptied name is not saved, so it replaces nothing
      await saving
      if (newest.get(saves) === mine) newest.delete(saves)
      if (latest.current === mine) settled?.(null)
    } catch (e) {
      if (latest.current === mine) settled?.(mine)
      const still = () => newest.get(saves) === mine && account === db
      if (mayPass(e) && still()) e.retry = async () => (still() ? save(text) : undefined)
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
function useDraft(saves: string, value: string, onCommit: (v: string) => unknown, className?: string) {
  const { m } = useI18n()
  const [draft, setDraft] = useState(value)
  const [failed, setFailed] = useState<object | null>(null)
  const sent = useRef<{ from: string; text: string } | null>(null)
  const typed = useRef(false)
  const settle = () => {
    sent.current = null
    setFailed(null)
  }
  const save = useSave(saves, onCommit, (failed) => (failed ? setFailed(failed) : settle()))
  useEffect(() => {
    typed.current = false
    setDraft(sent.current?.from === value ? sent.current.text : value)
  }, [value])
  const type = (text: string) => {
    typed.current = true
    setDraft(text)
  }

  const commit = () => {
    // The same text still on its way stays remembered.
    if (draft === value && sent.current?.text === draft) return
    // Typed back to what is stored: only to be saved over an older text that is not saved yet.
    if (draft === value && !(typed.current && newest.has(saves))) return settle()
    typed.current = false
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
    typed.current = false
    if (newest.get(saves) === failed) newest.delete(saves) // not one on its way
    settle()
    setDraft(value)
  }
  const unsaved = failed && draft !== value
  const mark = unsaved ? { className: `${className ?? ''} unsaved`, 'aria-invalid': true, title: m.errors.notSaved } : {}
  return { draft, type, commit, reset, mark }
}

/** What a field holds, as text: for somebody who may only view (src/ui/canEdit.ts). */
function FieldValue({ value, type, className = '' }: { value: string; type?: string; className?: string }) {
  const { m, fmt } = useI18n()
  const look = className.split(' ').filter((c) => c !== 'input' && c !== 'textarea')
  return <span className={['field-value', ...look].join(' ')}>{(type === 'date' && value ? fmt.date(value) : value) || m.common.none}</span>
}

type CommitInputProps = { saves: string; value: string; onCommit: (v: string) => unknown } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>
type CommitTextareaProps = { saves: string; value: string; onCommit: (v: string) => unknown } & Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'onChange'
>

/**
 * Text input that keeps its own draft and commits on blur or Enter.
 * Escape restores the stored value, and only that: a dialog around it stays open, so nobody loses
 * what they typed without seeing it. Avoids a database write per keystroke.
 */
export function CommitInput(props: CommitInputProps) {
  return useCanEdit() ? <DraftInput {...props} /> : <FieldValue value={props.value} type={props.type} className={props.className} />
}

function DraftInput({ saves, value, onCommit, ...rest }: CommitInputProps) {
  const { draft, type, commit, reset, mark } = useDraft(saves, value, onCommit, rest.className)
  return (
    <input
      {...rest}
      {...mark}
      value={draft}
      onChange={(e) => type(e.target.value)}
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

function DraftTextarea({ saves, value, onCommit, ...rest }: CommitTextareaProps) {
  const { draft, type, commit, reset, mark } = useDraft(saves, value, onCommit, rest.className)
  return (
    <textarea
      {...rest}
      {...mark}
      value={draft}
      onChange={(e) => type(e.target.value)}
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
