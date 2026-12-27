import { useState } from 'react'
import { EXPORT_FORMATS, type ExportFormat } from '../hooks'
import { useI18n } from '../i18n'
import { useToast } from './Dialog'
import { Glyph } from './Glyph'

/**
 * One "Export" entry in a menu. It opens the formats in place as one short row (.xlsx .ods .csv
 * .json), so the menu stays short. Each is named by its extension; its tooltip, which screen
 * readers announce as its description, says what it holds.
 */
export function ExportChoice({
  close,
  run,
  formats = EXPORT_FORMATS,
}: {
  close: () => void
  /** May say how many pictures the file lacks. */
  run: (format: ExportFormat) => Promise<number | void>
  /** Fewer where a format has nothing to hold (a list of purchases is no comparison to import). */
  formats?: readonly ExportFormat[]
}) {
  const { m } = useI18n()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Glyph name="download" /> {m.common.export}
        <Glyph name={open ? 'up' : 'down'} />
      </button>
      {open && (
        <div className="export-formats" role="group" aria-label={m.common.export}>
          {formats.map((f) => (
            <button
              key={f}
              type="button"
              title={m.common.formats[f]}
              onClick={() => {
                close()
                void run(f).then((unread) => unread && toast(m.backup.unreadPictures(unread)))
              }}
            >
              .{f}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
