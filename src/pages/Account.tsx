import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { api, ApiError } from '../api'
import { db } from '../db/db'
import { useI18n } from '../i18n'
import { confirmed, addPasskey, renewRecoveryKey, useMe, useSession } from '../session'
import { allSettled } from '../sync'
import { useConfirm, useToast } from '../ui/Dialog'
import { Glyph } from '../ui/Glyph'
import { CommitInput, Field } from '../ui/inputs'
import { InfoTip } from '../ui/InfoTip'
import { InviteLink } from '../ui/InviteLink'
import { useUsers } from '../users'
import { RecoveryKeyNotice } from './Auth'

const iso = (ms: number) => new Date(ms).toISOString()

interface Passkey {
  id: string
  createdAt: number
  lastUsedAt: number | null
}

export function AccountSection() {
  const { m, fmt } = useI18n()
  const me = useMe()
  const { refresh, signOut } = useSession()
  const confirm = useConfirm()
  const toast = useToast()
  const [passkeys, setPasskeys] = useState<Passkey[]>([])
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null)
  const [confirmName, setConfirmName] = useState('')
  const [error, setError] = useState('')
  const [recoveryError, setRecoveryError] = useState('')

  const loadPasskeys = () => api<Passkey[]>('/api/passkeys').then(setPasskeys)
  useEffect(() => {
    void loadPasskeys()
  }, [])

  const explain = (e: unknown): string => {
    const name = (e as Error)?.name
    const code = e instanceof ApiError ? e.code : ''
    if (code === 'not-confirmed') return m.account.notConfirmed
    if (code === 'renew-unknown') return m.account.renewUnknown
    if (code === 'passkey-failed' || code === 'rate-limited') return m.auth.errors[code]
    if (name === 'NotAllowedError' || name === 'AbortError') return m.auth.errors.cancelled
    return name === 'InvalidStateError' ? m.account.passkeyExists : m.auth.errors.generic
  }

  return (
    <>
      <section className="panel stack" aria-labelledby="account-title">
        <h2 id="account-title">{m.account.title}</h2>
        <Field label={m.account.name}>
          <CommitInput
            className="input"
            style={{ maxWidth: 320 }}
            value={me.name}
            maxLength={60}
            onCommit={async (v) => {
              if (!v.trim() || v.trim() === me.name) return
              await api('/api/me', { method: 'PATCH', body: { name: v.trim() } })
              await refresh()
            }}
          />
        </Field>
        <p className="muted small">{m.account.nameHint}</p>

        <div className="title-row">
          <h3>{m.account.passkeys}</h3>
          <InfoTip text={m.account.passkeysWhyHint} />
        </div>
        <p className="muted small">{m.account.passkeysHint}</p>
        <ul className="plain-list">
          {passkeys.map((p, i) => (
            <li key={p.id} className="row">
              <span>
                <Glyph name="check" /> {m.account.passkeyLabel(i + 1)} · {m.account.passkeyAdded(fmt.date(iso(p.createdAt)))}
                {p.lastUsedAt && <span className="muted"> · {m.account.passkeyUsed(fmt.date(iso(p.lastUsedAt)))}</span>}
              </span>
              <span className="spacer" />
              {passkeys.length > 1 && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`${m.account.removePasskey}: ${m.account.passkeyLabel(i + 1)}`}
                  title={m.account.removePasskey}
                  onClick={async () => {
                    const ok = await confirm({
                      title: m.account.removePasskey,
                      text: m.account.removePasskeyText(`${m.account.passkeyLabel(i + 1)} (${m.account.passkeyAdded(fmt.date(iso(p.createdAt)))})`),
                      confirmLabel: m.common.remove,
                      danger: true,
                    })
                    if (!ok) return
                    await api(`/api/passkeys/${encodeURIComponent(p.id)}`, { method: 'DELETE' })
                    await loadPasskeys()
                  }}
                >
                  <Glyph name="trash" />
                </button>
              )}
            </li>
          ))}
        </ul>
        <div>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              setError('')
              try {
                const ready = () => confirm({ title: m.account.confirmedTitle, text: m.account.confirmedText, confirmLabel: m.account.createPasskey })
                if (!(await addPasskey(ready))) return
                toast(m.account.passkeyDone)
                await loadPasskeys()
              } catch (e) {
                setError(explain(e))
              }
            }}
          >
            <Glyph name="plus" /> {m.account.addPasskey}
          </button>
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        <h3>{m.account.recovery}</h3>
        <p className="muted small">{m.account.recoveryHint}</p>
        {recoveryKey ? (
          <RecoveryKeyNotice recoveryKey={recoveryKey} text={m.auth.recoveryText} onDone={() => setRecoveryKey(null)} />
        ) : (
          <div>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (!(await confirm({ title: m.account.newRecovery, text: m.account.newRecoveryConfirm, confirmLabel: m.account.newRecovery }))) return
                setRecoveryError('')
                await renewRecoveryKey().then(setRecoveryKey, (e: unknown) => setRecoveryError(explain(e)))
              }}
            >
              {m.account.newRecovery}
            </button>
          </div>
        )}
        {recoveryError && (
          <p role="alert" className="form-error">
            {recoveryError}
          </p>
        )}

        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="btn" onClick={() => signOut().catch(() => setError(m.account.signOutFailed))}>
            {m.account.signOut}
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={async () => {
              if (!(await allSettled())) return
              confirmed(await api('/api/me/sign-out-everywhere', { method: 'POST', body: {} }))
              await signOut(true)
            }}
          >
            {m.account.signOutEverywhere}
          </button>
        </div>
      </section>

      <section className="panel stack" aria-labelledby="delete-title">
        <h2 id="delete-title">{m.account.deleteTitle}</h2>
        <p className="muted small">{m.account.deleteHint}</p>
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault()
            confirmed(await api('/api/me', { method: 'DELETE', body: { confirm: confirmName } }))
            await signOut(true)
          }}
        >
          <Field label={m.account.deleteConfirmLabel(me.name)}>
            <input className="input" style={{ maxWidth: 260 }} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} autoComplete="off" />
          </Field>
          <button type="submit" className="btn danger" disabled={confirmName !== me.name} style={{ alignSelf: 'flex-end' }}>
            {m.account.deleteButton}
          </button>
        </form>
      </section>
    </>
  )
}

interface Member {
  id: string
  name: string
  isAdmin: boolean
}
interface Invite {
  id: string
  label: string
  expiresAt: number
  projectId: string | null
  /** The guest it is meant for: their name comes from the guest list, as far as this person has it. */
  guestId: string | null
}

/** Administrators invite people and remove accounts. */
export function MembersSection() {
  const { m, fmt } = useI18n()
  const me = useMe()
  const confirm = useConfirm()
  const toast = useToast()
  const [people, setPeople] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const names = useUsers()
  const [label, setLabel] = useState('')
  const [link, setLink] = useState<string | null>(null)
  // Names of the comparisons invitations take along, as far as this person has them.
  const comparisons = useLiveQuery(async () => Object.fromEntries((await db.projects.toArray()).map((p) => [p.id, p.name])), [])

  const load = () =>
    Promise.all([api<Member[]>('/api/users'), api<Invite[]>('/api/invites')]).then(([u, i]) => {
      setPeople(u)
      setInvites(i)
    })
  useEffect(() => {
    void load()
  }, [])

  return (
    <section className="panel stack" aria-labelledby="members-title">
      <h2 id="members-title">{m.members.title}</h2>
      <p className="muted small">{m.members.hint}</p>
      <ul className="plain-list">
        {people.map((p) => (
          <li key={p.id} className="row">
            <span>
              {p.name}
              {p.isAdmin && <span className="muted"> · {m.members.admin}</span>}
              {p.id === me.id && <span className="muted"> · {m.members.you}</span>}
            </span>
            <span className="spacer" />
            {p.id !== me.id && (
              <button
                type="button"
                className="icon-btn"
                aria-label={`${m.members.remove}: ${p.name}`}
                title={m.members.remove}
                onClick={async () => {
                  if (!(await confirm({ title: m.members.remove, text: m.members.removeConfirm(p.name), confirmLabel: m.members.remove, danger: true }))) return
                  await api(`/api/users/${p.id}`, { method: 'DELETE' })
                  await load()
                }}
              >
                <Glyph name="trash" />
              </button>
            )}
          </li>
        ))}
      </ul>

      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault()
          try {
            const r = await api<{ link: string }>('/api/invites', { body: { label } })
            setLink(r.link)
            setLabel('')
            await load()
          } catch (err) {
            if (err instanceof ApiError) toast(m.auth.errors.generic)
          }
        }}
      >
        <Field label={m.members.inviteLabel}>
          <input className="input" style={{ maxWidth: 240 }} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <button type="submit" className="btn primary" style={{ alignSelf: 'flex-end' }}>
          <Glyph name="plus" /> {m.members.invite}
        </button>
      </form>
      {link && <InviteLink link={link} />}
      {invites.length > 0 && (
        <>
          <h3>{m.members.openInvites}</h3>
          <ul className="plain-list">
            {invites.map((i) => (
              <li key={i.id} className="row">
                <span>
                  {i.label || (i.guestId && names.get(i.guestId)) || '—'}{' '}
                  <span className="muted">
                    {i.projectId && comparisons?.[i.projectId] && `· ${comparisons[i.projectId]} `}· {m.members.expires(fmt.date(iso(i.expiresAt)))}
                  </span>
                </span>
                <span className="spacer" />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={[m.members.revoke, i.label || (i.guestId && names.get(i.guestId))].filter(Boolean).join(': ')}
                  title={m.members.revoke}
                  onClick={async () => {
                    if (
                      !(await confirm({
                        title: m.members.revokeTitle(i.label || (i.guestId && names.get(i.guestId)) || ''),
                        text: m.members.revokeText,
                        confirmLabel: m.members.revoke,
                      }))
                    )
                      return
                    await api(`/api/invites/${i.id}`, { method: 'DELETE' })
                    await load()
                  }}
                >
                  <Glyph name="trash" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
