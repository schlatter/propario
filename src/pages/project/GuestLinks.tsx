import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../../api'
import { useI18n } from '../../i18n'
import { pull } from '../../sync'
import { useConfirm, useToast } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { Field } from '../../ui/inputs'
import { InviteLink } from '../../ui/InviteLink'

interface Guest {
  id: string
  name: string
  expiresAt: number
  /** Whether the link still works. */
  open: boolean
}

/** Asks somebody without an account for their opinion: a link of their own per person (server/guests.ts). */
export function GuestLinks({ projectId }: { projectId: string }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const confirm = useConfirm()
  const [guests, setGuests] = useState<Guest[]>([])
  const [name, setName] = useState('')
  /** The link just made, and whose it is. */
  const [made, setMade] = useState<{ id: string; name: string; link: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const taken = guests.find((g) => g.name.toLowerCase() === name.trim().replace(/\s+/g, ' ').toLowerCase())
  const path = `/api/projects/${projectId}/guests`

  const load = useCallback(async () => setGuests(await api<Guest[]>(path)), [path])
  useEffect(() => {
    // Unanswered, the list must not look like nobody was asked.
    void load().catch(() => toast(m.auth.errors.generic))
  }, [load])
  /** The link is shown this one time, and on a phone a guest's row can be far from the button tapped. */
  const box = useRef<HTMLDivElement>(null)
  const seen = useRef('')
  useEffect(() => {
    if (!made || seen.current === made.link || !guests.some((g) => g.id === made.id)) return
    seen.current = made.link
    void box.current?.scrollIntoView({ block: 'nearest' })
  }, [made, guests])
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
      // Done is done, also when only the list does not come: tried again, there would be two.
      await load().catch(() => {})
      // Their name, or that they are gone, shows in the comparison right away.
      void pull().catch(() => {})
    } catch {
      toast(m.auth.errors.generic)
    } finally {
      setBusy(false)
    }
  }
  const newLink = (g: Guest) =>
    attempt(async () => {
      // The old link stops: asked first, while it still works.
      if (g.open && !(await confirm({ title: m.guest.renewTitle(g.name), text: m.guest.renewText, confirmLabel: m.guest.renew }))) return
      const { link } = await api<{ link: string }>(`${path}/${g.id}/link`, { method: 'POST', body: {} })
      setMade({ id: g.id, name: g.name, link })
    })
  const remove = (g: Guest) =>
    attempt(async () => {
      if (!(await confirm({ title: m.guest.removeTitle(g.name), text: m.guest.removeText, confirmLabel: m.common.remove, danger: true }))) return
      await api(`${path}/${g.id}`, { method: 'DELETE' })
      setMade((x) => (x?.id === g.id ? null : x))
    })

  const link = made && (
    <div ref={box} className="share-link">
      <InviteLink link={made.link} text={m.guest.created(made.name)} />
    </div>
  )

  return (
    <ShareWay title={guests.length ? `${m.guest.shareTitle} (${guests.length})` : m.guest.shareTitle} text={m.guest.shareText}>
      <p className="small">
        {m.guest.shareSees} <InfoTip text={m.guest.shareHint} />
      </p>
      <form
        className="row share-guest"
        onSubmit={(e) => {
          e.preventDefault()
          const who = name.trim()
          if (!who || busy || taken) return
          void attempt(async () => {
            const r = await api<{ id: string; link: string }>(path, { body: { name: who } })
            setMade({ ...r, name: who })
            setName('')
          })
        }}
      >
        <Field label={m.guest.nameLabel}>
          <input
            className="input"
            value={name}
            maxLength={60}
            required
            autoComplete="off"
            aria-invalid={!!taken}
            aria-describedby={taken ? 'guest-taken' : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <button type="submit" className="btn" disabled={busy || !!taken}>
          <Glyph name="plus" /> {m.guest.create}
        </button>
      </form>
      {taken && (
        <p id="guest-taken" className="small" role="status">
          {m.guest.taken(taken.name)}
        </p>
      )}
      {!guests.some((g) => g.id === made?.id) && link}
      {guests.length > 0 && (
        <ul className="plain-list">
          {guests.map((g) => (
            <li key={g.id} className="row">
              <span className="share-guest-name">
                {g.name} <span className="muted small">· {(g.open ? m.guest.until : m.guest.ended)(fmt.date(new Date(g.expiresAt).toISOString()))}</span>
              </span>
              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void newLink(g)} aria-label={`${m.guest.renew}: ${g.name}`}>
                {m.guest.renew}
              </button>
              <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void remove(g)} aria-label={`${m.common.remove}: ${g.name}`}>
                {m.common.remove}
              </button>
              {g.id === made?.id && link}
            </li>
          ))}
        </ul>
      )}
    </ShareWay>
  )
}

/** One way to let somebody in, folded: its name and what it means stand side by side with the other. */
export function ShareWay({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <details className="share-way">
      <summary>
        <span>
          <h3>{title}</h3>
          <span className="muted small">{text}</span>
        </span>
      </summary>
      <div className="stack">{children}</div>
    </details>
  )
}
