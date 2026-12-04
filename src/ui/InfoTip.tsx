/**
 * A quiet ⓘ that shows a short explanation on hover or keyboard focus, and on a tap, which also
 * closes it again (a phone has no hover). Escape closes it. Next to a heading it is a button of
 * its own (named by its text); inside a field's label it is not focusable, and the field's
 * control is described by the text instead (src/ui/inputs.tsx).
 */
import { useState } from 'react'
import { Glyph } from './Glyph'

export function InfoTip({ text, id, inLabel = false }: { text: string; id?: string; inLabel?: boolean }) {
  /** Opened or closed on purpose (tap, Enter, Escape); null: as hover and focus have it. */
  const [shown, setShown] = useState<boolean | null>(null)
  if (inLabel)
    return (
      <span className="info-tip" aria-hidden="true">
        <Glyph name="info" />
        <span className="tip-text" id={id}>
          {text}
        </span>
      </span>
    )
  return (
    <button
      type="button"
      className={`info-tip${shown === true ? ' open' : shown === false ? ' shut' : ''}`}
      aria-label={text}
      onClick={() => setShown(shown !== true)}
      onKeyDown={(e) => {
        // Only an open text is closed here; otherwise Escape is left to the dialog or drawer around it.
        if (e.key === 'Escape' && (shown === true || (shown === null && e.currentTarget.matches(':hover, :focus-visible')))) {
          e.preventDefault()
          e.stopPropagation()
          setShown(false)
        }
      }}
      onBlur={() => setShown(null)}
      onMouseLeave={() => shown === false && setShown(null)}
    >
      <Glyph name="info" />
      <span className="tip-text" aria-hidden="true">
        {text}
      </span>
    </button>
  )
}
