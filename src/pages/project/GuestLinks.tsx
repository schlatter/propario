import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../../api'
import { useI18n } from '../../i18n'
import { useMe } from '../../session'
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

export type InviteRole = 'viewer' | 'editor'
export interface Invite {
  id: string
  label: string
  expiresAt: number
  projectId: string | null
  role: InviteRole | null
  /** The guest it is meant for: what they said comes along. */
  guestId: string | null
}

/**
 * Asks somebody without an account for their opinion: a link of their own per person (server/guests.ts).
 * Who also looks after the instance can invite a guest to join, and their verdicts and duel come along.
 */
export function GuestLinks({ projectId }: { projectId: string }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const confirm = useConfirm()
  const { isAdmin } = useMe()
  const [guests, setGuests] = useState<Guest[]>([])
  const [name, setName] = useState('')
  /** Open invitations meant for a guest. */
  const [invites, setInvites] = useState<Invite[]>([])
  /** Whose invitation is being made, and with which access. */
  const [inviting, setInviting] = useState<string | null>(null)
  const [role, setRole] = useState<InviteRole>('viewer')
  /** The link just made, and whose it is: a guest link, or an invitation to join. */
  const [made, setMade] = useState<{ id: string; name: string; link: string; invite?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const taken = guests.find((g) => g.name.toLowerCase() === name.trim().replace(/\s+/g, ' ').toLowerCase())
  const path = `/api/projects/${projectId}/guests`

  const load = useCallback(async () => {
    const [asked, open] = await Promise.all([api<Guest[]>(path), isAdmin ? api<Invite[]>('/api/invites') : []])
    setGuests(asked)
    setInvites(open.filter((i) => i.guestId))
  }, [path, isAdmin])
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
  /** What gets the focus when the button just used is gone: a selector in the list. */
  const list = useRef<HTMLUListElement>(null)
  const focusNext = useRef('')
  useEffect(() => {
    if (busy || !focusNext.current) return
    list.current?.querySelector<HTMLElement>(focusNext.current)?.focus()
    focusNext.current = ''
  }, [busy])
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
      // Maybe the guest has joined or was removed meanwhile: their row must not stay.
      await load().catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  // Asked before `attempt` disables the buttons, so the focus finds its way back to the one tapped.
  const newLink = async (g: Guest) => {
    // The old link stops: asked first, while it still works.
    if (g.open && !(await confirm({ title: m.guest.renewTitle(g.name), text: m.guest.renewText, confirmLabel: m.guest.renew }))) return
    await attempt(async () => {
      const { link } = await api<{ link: string }>(`${path}/${g.id}/link`, { method: 'POST', body: {} })
      setMade({ id: g.id, name: g.name, link })
    })
  }
  const invite = (g: Guest) =>
    attempt(async () => {
      const r = await api<{ id: string; link: string }>('/api/invites', { body: { projectId, role, guestId: g.id } })
      setMade({ id: g.id, name: g.name, link: r.link, invite: r.id })
      setInviting(null)
      focusNext.current = '.share-link .invite-box button'
    })
  const revoke = async (i: Invite, name: string) => {
    if (!(await confirm({ title: m.members.revokeTitle(name), text: m.members.revokeText, confirmLabel: m.members.revoke }))) return
    await attempt(async () => {
      await api(`/api/invites/${i.id}`, { method: 'DELETE' })
      setMade((x) => (x?.invite === i.id ? null : x))
      focusNext.current = `#join-${i.guestId}`
    })
  }
  const remove = async (g: Guest) => {
    if (!(await confirm({ title: m.guest.removeTitle(g.name), text: m.guest.removeText, confirmLabel: m.common.remove, danger: true }))) return
    await attempt(async () => {
      await api(`${path}/${g.id}`, { method: 'DELETE' })
      setMade((x) => (x?.id === g.id ? null : x))
    })
  }

  const link = made && (
    <div ref={box} className="share-link">
      <InviteLink link={made.link} text={(made.invite ? m.guest.joinCreated : m.guest.created)(made.name)} />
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
        <ul ref={list} className="plain-list">
          {guests.map((g) => {
            const invited = invites.find((i) => i.guestId === g.id)
            return (
              <li key={g.id} className="row">
                <span className="share-guest-name">
                  {g.name} <span className="muted small">· {(g.open ? m.guest.until : m.guest.ended)(fmt.date(new Date(g.expiresAt).toISOString()))}</span>
                </span>
                <span className="row">
                  <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void newLink(g)} aria-label={`${m.guest.renew}: ${g.name}`}>
                    {m.guest.renew}
                  </button>
                  {isAdmin && !invited && (
                    <button
                      type="button"
                      className="btn sm ghost"
                      disabled={busy}
                      id={`join-${g.id}`}
                      aria-expanded={inviting === g.id}
                      onClick={() => {
                        setRole('viewer')
                        setInviting(inviting === g.id ? null : g.id)
                      }}
                      aria-label={`${m.guest.join}: ${g.name}`}
                    >
                      {m.guest.join}
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy}
                    onClick={() => void remove(g)}
                    aria-label={`${m.common.remove}: ${g.name}`}
                    title={m.common.remove}
                  >
                    <Glyph name="trash" />
                  </button>
                </span>
                {!invited && inviting === g.id && (
                  <form
                    className="share-link invite-box stack"
                    aria-label={`${m.guest.join}: ${g.name}`}
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!busy) void invite(g)
                    }}
                  >
                    <p className="small">
                      {m.guest.joinText} <InfoTip text={m.guest.joinHint} />
                    </p>
                    <div className="row">
                      <AccessField role={role} onChange={setRole} />
                      <button type="submit" className="btn" disabled={busy} style={{ alignSelf: 'flex-end' }}>
                        <Glyph name="plus" /> {m.members.invite}
                      </button>
                    </div>
                  </form>
                )}
                {invited && (
                  <div className="share-link row">
                    <span className="share-guest-name muted small">
                      {m.guest.invited} · {invited.role && m.share[invited.role]} · {m.members.expires(fmt.date(new Date(invited.expiresAt).toISOString()))}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      disabled={busy}
                      onClick={() => void revoke(invited, g.name)}
                      aria-label={`${m.members.revoke}: ${g.name}`}
                      title={m.members.revoke}
                    >
                      <Glyph name="trash" />
                    </button>
                  </div>
                )}
                {g.id === made?.id && link}
              </li>
            )
          })}
        </ul>
      )}
    </ShareWay>
  )
}

/** What a new account may do in the comparison its invitation takes along. */
export function AccessField({ role, onChange }: { role: InviteRole; onChange: (role: InviteRole) => void }) {
  const { m } = useI18n()
  return (
    <Field label={m.share.inviteAccess}>
      <select className="select" value={role} onChange={(e) => onChange(e.target.value as InviteRole)}>
        <option value="viewer">{m.share.viewer}</option>
        <option value="editor">{m.share.editor}</option>
      </select>
    </Field>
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
