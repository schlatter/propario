import { useEffect, useRef, useState, type ReactNode } from 'react'

import { useCanEdit } from '../../ui/canEdit'
import { useSave } from '../../ui/inputs'

export type EditorKind = 'text' | 'longtext' | 'number' | 'date' | 'url' | 'select'

/**
 * Click (or Enter) to edit, Enter/Tab/blur to save, Escape to cancel.
 * Shows `display` when not editing, and only that to somebody who may only view.
 */
export function EditableCell({
  saves,
  kind,
  value,
  display,
  spoken,
  onCommit,
  options,
  label,
  className = '',
  raw,
  placeholder,
}: {
  /** The value it edits, see `useSave`. */
  saves: string
  kind: EditorKind
  value: string
  display?: ReactNode
  /** What screen readers hear when `display` is more than text: it must contain what is shown. */
  spoken?: string
  onCommit: (v: string) => unknown
  options?: string[]
  label: string
  className?: string
  raw?: boolean
  /** Shown in the empty editor: what stands there while nothing is entered. */
  placeholder?: string
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement & HTMLSelectElement>(null)
  const cancelled = useRef(false)
  /** What the editing began with: somebody else may change the stored value meanwhile. */
  const from = useRef(value)
  const save = useSave(saves, onCommit)
  const canEdit = useCanEdit()

  useEffect(() => {
    if (editing) {
      ref.current?.focus()
      if (ref.current && 'select' in ref.current && kind !== 'select' && kind !== 'date') ref.current.select()
    }
  }, [editing, kind])

  const start = () => {
    setDraft(value)
    from.current = value
    cancelled.current = false
    setEditing(true)
  }
  const finish = () => {
    setEditing(false)
    if (!cancelled.current && draft !== from.current) void save(draft)
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      cancelled.current = true
      // Something is taken back: the details around the cell stay open, as with src/ui/inputs.tsx.
      if (draft !== from.current || (e.target as HTMLInputElement).validity.badInput) e.preventDefault()
      e.stopPropagation()
      ;(e.target as HTMLElement).blur()
    }
    if (e.key === 'Enter' && (kind !== 'longtext' || e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      ;(e.target as HTMLElement).blur()
    }
  }

  if (!canEdit)
    return (
      <span className={`cell static ${className}${raw ? ' raw' : ''}`} title={value || undefined}>
        {spoken ? (
          <>
            <span aria-hidden="true">{display ?? value}</span>
            <span className="sr-only">{spoken}</span>
          </>
        ) : (
          (display ?? value)
        )}
      </span>
    )
  if (!editing) {
    return (
      <button
        type="button"
        className={`cell ${className}${raw ? ' raw' : ''}`}
        onClick={start}
        // The name carries what is shown ("38 cm"), so voice control and screen readers match the screen.
        aria-label={`${label}: ${(spoken ?? (typeof display === 'string' ? display : value)) || '—'}`}
        title={value || undefined}
      >
        {display ?? value}
      </button>
    )
  }
  const common = { ref, className: 'cell-editor', 'aria-label': label, onBlur: finish, onKeyDown: keys }
  if (kind === 'longtext') return <textarea {...common} value={draft} onChange={(e) => setDraft(e.target.value)} />
  if (kind === 'select')
    return (
      <select {...common} value={draft} onChange={(e) => setDraft(e.target.value)}>
        <option value="" />
        {[...new Set([...(options ?? []), ...(draft ? [draft] : [])])].map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    )
  return (
    <input
      {...common}
      type={kind === 'date' ? 'date' : kind === 'url' ? 'url' : 'text'}
      inputMode={kind === 'number' ? 'decimal' : undefined}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
    />
  )
}
