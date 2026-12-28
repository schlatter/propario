import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api'
import { useI18n } from '../../i18n'
import { useMe } from '../../session'
import { Modal, useToast } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { Field } from '../../ui/inputs'
import { InviteLink } from '../../ui/InviteLink'
import { GuestLinks, ShareWay } from './GuestLinks'

type Access = 'none' | 'viewer' | 'editor'

/** The owner chooses who sees a comparison and who may change it. */
export function ShareDialog({ projectId, open, onClose }: { projectId: string; open: boolean; onClose: () => void }) {
  const { m } = useI18n()
  const me = useMe()
  const [people, setPeople] = useState<{ id: string; name: string }[]>([])
  const [access, setAccess] = useState<Record<string, Access>>({})

  useEffect(() => {
    if (!open) return
    void Promise.all([
      api<{ id: string; name: string }[]>('/api/users'),
      api<{ userId: string; role: 'owner' | 'viewer' | 'editor' }[]>(`/api/projects/${projectId}/members`),
    ]).then(([users, members]) => {
      setPeople(users.filter((u) => u.id !== me.id))
      setAccess(Object.fromEntries(members.filter((x) => x.role !== 'owner').map((x) => [x.userId, x.role as Access])))
    })
  }, [open, projectId, me.id])
  // The browser would focus the first button, the title's ⓘ, whose text then covers the dialog.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (open) title.current?.focus()
  }, [open])

  const change = async (userId: string, value: Access) => {
    await api(`/api/projects/${projectId}/members`, { method: 'PUT', body: { userId, role: value === 'none' ? null : value } })
    setAccess((a) => ({ ...a, [userId]: value }))
  }

  return (
    <Modal open={open} onClose={onClose} labelledBy="share-title">
      <div className="dialog">
        <div className="title-row">
          <h2 id="share-title" ref={title} tabIndex={-1}>
            {m.share.title}
          </h2>
          {/* What each role may: a viewer judges for themselves, an editor changes the contents too. */}
          <InfoTip text={m.share.rolesHint} />
        </div>
        <p className="muted small">{m.share.hint}</p>
        {people.length === 0 ? (
          !me.isAdmin && <p>{m.share.nobody}</p>
        ) : (
          <ul className="plain-list">
            {people.map((p) => (
              <li key={p.id} className="row">
                <label htmlFor={`share-${p.id}`} style={{ flex: 1 }}>
                  {p.name}
                </label>
                <select id={`share-${p.id}`} className="select" value={access[p.id] ?? 'none'} onChange={(e) => void change(p.id, e.target.value as Access)}>
                  <option value="none">{m.share.none}</option>
                  <option value="viewer">{m.share.viewer}</option>
                  <option value="editor">{m.share.editor}</option>
                </select>
              </li>
            ))}
          </ul>
        )}
        {open && <GuestLinks projectId={projectId} />}
        {/* New accounts are the instance's matter: only who looks after it can invite. */}
        {me.isAdmin && open && <InviteSomeone projectId={projectId} />}
        <div className="dialog-actions">
          <button type="button" className="btn primary" onClick={onClose}>
            {m.common.close}
          </button>
        </div>
      </div>
    </Modal>
  )
}

interface Invite {
  id: string
  label: string
  expiresAt: number
  projectId: string | null
  role: 'viewer' | 'editor' | null
}

/** A link for someone without an account: they join and have this comparison right away. */
function InviteSomeone({ projectId }: { projectId: string }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const [invites, setInvites] = useState<Invite[]>([])
  const [label, setLabel] = useState('')
  const [role, setRole] = useState<'viewer' | 'editor'>('viewer')
  const [link, setLink] = useState<string | null>(null)

  const load = useCallback(async () => setInvites((await api<Invite[]>('/api/invites')).filter((i) => i.projectId === projectId)), [projectId])
  const attempt = (work: () => Promise<void>) => work().catch(() => toast(m.auth.errors.generic))
  useEffect(() => {
    void load().catch(() => {})
  }, [load])

  return (
    <ShareWay title={m.share.inviteTitle} text={m.share.inviteText}>
      <p className="small">{m.share.inviteOnce}</p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          void attempt(async () => {
            const r = await api<{ link: string }>('/api/invites', { body: { label, projectId, role } })
            setLink(r.link)
            setLabel('')
            await load()
          })
        }}
      >
        <Field label={m.members.inviteLabel}>
          <input className="input" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <div className="row">
          <Field label={m.share.inviteAccess}>
            <select className="select" value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')}>
              <option value="viewer">{m.share.viewer}</option>
              <option value="editor">{m.share.editor}</option>
            </select>
          </Field>
          <button type="submit" className="btn" style={{ alignSelf: 'flex-end' }}>
            <Glyph name="plus" /> {m.members.invite}
          </button>
        </div>
      </form>
      {link && <InviteLink link={link} />}
      {invites.length > 0 && (
        <>
          <h4>{m.members.openInvites}</h4>
          <ul className="plain-list">
            {invites.map((i) => (
              <li key={i.id} className="row">
                <span style={{ flex: 1 }}>
                  {i.label || '—'}{' '}
                  <span className="muted small">
                    · {i.role && m.share[i.role]} · {m.members.expires(fmt.date(new Date(i.expiresAt).toISOString()))}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() =>
                    void attempt(async () => {
                      await api(`/api/invites/${i.id}`, { method: 'DELETE' })
                      setLink(null)
                      await load()
                    })
                  }
                >
                  {m.members.revoke}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </ShareWay>
  )
}
