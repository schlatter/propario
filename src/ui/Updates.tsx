import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { db, getSettings, saveSettings } from '../db/db'
import { useI18n } from '../i18n'
import { notesFor, releaseOf } from '../releases'
import { Modal } from './Dialog'

const RUNNING = __APP_VERSION__

/** The server runs a newer build than this page: offer a reload. */
export function UpdateNotice() {
  const { m } = useI18n()
  const server = useLiveQuery(async () => (await db.meta.get('serverVersion'))?.value as string | undefined, [])
  if (!server || server === RUNNING) return null
  return (
    <div className="update-notice" role="status">
      <span>{m.updates.available}</span>
      <button type="button" className="btn sm primary" onClick={() => location.reload()}>
        {m.updates.reload}
      </button>
    </div>
  )
}

/**
 * "What's new", once per person and device after a release, unless turned off in Settings.
 * That it was seen is kept on this device first (it cannot depend on the server answering), then
 * for the person's other devices in the settings, best effort.
 */
export function WhatsNew() {
  const { m, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const release = releaseOf(RUNNING)
  const notes = notesFor(RUNNING)
  // undefined while the cache is read: deciding on defaults would flash the dialog or skip it.
  const state = useLiveQuery(async () => {
    const [settings, here] = await Promise.all([getSettings(), db.meta.get('seenRelease')])
    return { settings, here: here?.value as string | undefined }
  }, [])

  const markSeen = () => {
    void db.meta.put({ key: 'seenRelease', value: release }).catch(() => {})
    void saveSettings({ seenRelease: release }).catch(() => {})
  }

  // Decided once per page load. Later changes of the cache (the settings arriving from the server,
  // the write below) must not open the dialog again after it was closed.
  const decided = useRef(false)

  useEffect(() => {
    if (!state || decided.current) return
    decided.current = true
    const { settings, here } = state
    if (here === release || (!here && settings.seenRelease === release)) return
    // A new account starts at the current release; notes are for updates only.
    if (!settings.seenRelease || settings.whatsNew === false || !notes) {
      markSeen()
      return
    }
    setOpen(true)
  }, [state, release, notes])

  const close = () => {
    setOpen(false)
    markSeen()
  }

  return (
    <Modal open={open && !!notes} onClose={close} labelledBy="whats-new-title">
      <div className="dialog">
        <h2 id="whats-new-title">{m.updates.whatsNew(release)}</h2>
        <ul>
          {notes?.notes[locale].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <div className="dialog-actions">
          <button type="button" className="btn primary" onClick={close} autoFocus>
            {m.common.close}
          </button>
        </div>
      </div>
    </Modal>
  )
}
