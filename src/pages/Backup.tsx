import { useState } from 'react'
import {
  downloadJson,
  exportAll,
  fileStamp,
  markBackupDone,
  parseBackup,
  restoreMerge,
  restoreReplace,
  RestoreError,
  whatIsReplaced,
  type Restored,
} from '../db/backup'
import { unreadPictures } from '../images'
import type { BackupFile } from '../db/types'
import { useSettings } from '../hooks'
import { useI18n } from '../i18n'
import { useConfirm, useToast } from '../ui/Dialog'
import { Glyph } from '../ui/Glyph'
import { PageHeading } from '../ui/PageHeading'
import { RestoreChoice } from '../ui/RestoreChoice'

export function BackupPage() {
  const { m, fmt } = useI18n()
  const settings = useSettings()
  const confirm = useConfirm()
  const toast = useToast()
  const [file, setFile] = useState<BackupFile | null>(null)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    try {
      await job()
    } finally {
      setBusy(false)
    }
  }

  const doExport = () =>
    run(async () => {
      const data = await exportAll()
      const unread = unreadPictures(data.products)
      downloadJson(data, `propario-backup-${fileStamp()}.json`)
      setExportError(unread ? m.backup.unreadPictures(unread) : '')
      if (!unread) await markBackupDone()
    })

  /** Restores and says what became of it, here and to who went on to another page meanwhile. */
  const restore = (job: () => Promise<Restored & { oldKept?: boolean }>, done: (n: number) => string) =>
    run(async () => {
      setError('')
      try {
        const r = await job()
        setFile(null)
        const problem = [r.lostPictures && m.backup.lostPictures(r.lostPictures), r.oldKept && m.backup.oldKept].filter(Boolean).join(' ')
        toast(problem || done(r.added.length))
        setError(problem)
      } catch (e) {
        if (!(e instanceof RestoreError)) throw e
        console.error(e)
        const text = e.leftover ? m.backup.failedLeftover : m.backup.failed
        toast(text)
        setError(text)
      }
    })

  const pick = async (f: File) => {
    setError('')
    setFile(null)
    const res = parseBackup(await f.text())
    if (!res.ok) setError(res.error === 'newer' ? m.backup.newerVersion : m.backup.invalid)
    else setFile(res.file)
  }

  return (
    <main style={{ maxWidth: 860 }}>
      <div className="page-head">
        <PageHeading title={m.backup.title} />
      </div>

      <p className="muted">{m.backup.intro}</p>
      {busy && (
        <p role="status" className="muted small">
          {m.backup.working}
        </p>
      )}

      <section className="panel stack">
        <h2>{m.backup.exportTitle}</h2>
        <p>{m.backup.exportText}</p>
        <div className="row">
          <button className="btn primary" onClick={doExport} disabled={busy}>
            <Glyph name="download" /> {m.backup.exportButton}
          </button>
          <span className="muted small">{settings.lastBackupAt ? m.backup.lastBackup(fmt.dateTime(settings.lastBackupAt)) : m.backup.neverBackedUp}</span>
        </div>
        {exportError && (
          <p role="alert" style={{ color: 'var(--fail)' }}>
            {exportError}
          </p>
        )}
      </section>

      <section className="panel stack">
        <h2>{m.backup.restoreTitle}</h2>
        <p>{m.backup.restoreText}</p>
        <div>
          <label className="btn">
            <Glyph name="upload" /> {m.backup.chooseFile}
            <input
              type="file"
              accept="application/json,.json"
              disabled={busy}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void pick(f)
                e.target.value = ''
              }}
            />
          </label>
        </div>
        {error && (
          <p role="alert" style={{ color: 'var(--fail)' }}>
            {error}
          </p>
        )}
        {file && (
          <div className="stack" style={{ gap: 10 }}>
            <p>
              <b>{m.backup.fileSummary(file.projects.length, file.products.length, file.exportedAt ? fmt.dateTime(file.exportedAt) : '?')}</b>
            </p>
            <div className="grid-2" style={{ alignItems: 'start' }}>
              <div className="panel stack" style={{ padding: 16 }}>
                <RestoreChoice file={file} busy={busy} onAdd={(chosen) => restore(() => restoreMerge(file, chosen), m.backup.restored)} />
              </div>
              {file.kind === 'full' && (
                <div className="panel stack" style={{ padding: 16, marginTop: 0 }}>
                  <button
                    className="btn danger"
                    disabled={busy}
                    onClick={async () => {
                      setError('')
                      let old = { ids: [] as string[], shared: [] as string[] }
                      try {
                        await run(async () => void (old = await whatIsReplaced()))
                      } catch (e) {
                        // Without an answer nobody is told who loses access, so nothing is replaced.
                        console.error(e)
                        return setError(m.backup.failed)
                      }
                      const ok = await confirm({
                        title: m.backup.replaceConfirmTitle,
                        text: [m.backup.replaceConfirmText(old.ids.length), old.shared.length > 0 && m.backup.replaceEndsSharing].filter(Boolean).join(' '),
                        items: old.shared,
                        confirmLabel: m.backup.replace,
                        danger: true,
                      })
                      if (!ok) return
                      await restore(() => restoreReplace(file, old.ids), m.backup.restored)
                    }}
                  >
                    {m.backup.replace}
                  </button>
                  <span className="muted small">{m.backup.replaceHint}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </main>
  )
}
