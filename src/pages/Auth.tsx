import { useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '../api'
import { useI18n } from '../i18n'
import { Field } from '../ui/inputs'
import { Overview } from './Overview'
import { register, signInWithPasskey, signInWithRecoveryKey, useSession } from '../session'
import { InfoTip } from '../ui/InfoTip'
import { PageHeading } from '../ui/PageHeading'

/** Turns a failed ceremony into a sentence. */
function useAuthError() {
  const { m } = useI18n()
  return (e: unknown): string => {
    const errors = m.auth.errors as Record<string, string>
    if (e instanceof ApiError) return errors[e.code] ?? m.auth.errors.generic
    const name = (e as Error)?.name
    if (name === 'NotAllowedError' || name === 'AbortError') return m.auth.errors.cancelled
    if (name === 'NotSupportedError' || name === 'SecurityError' || !window.isSecureContext) return m.auth.errors.unsupported
    return m.auth.errors.generic
  }
}

/** The sign-in as a card inside the start page (src/pages/Overview.tsx). */
function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-card stack">
      <h2>{title}</h2>
      {children}
    </div>
  )
}

function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main id="main" className="auth">
      <div className="auth-card stack">
        <PageHeading title={title} />
        {children}
      </div>
    </main>
  )
}

/** Shows a recovery key once, then continues. */
export function RecoveryKeyNotice({ recoveryKey, text, onDone }: { recoveryKey: string; text: string; onDone: () => void }) {
  const { m } = useI18n()
  return (
    <div className="stack">
      <p className="recovery-text">
        {text} <InfoTip text={m.auth.recoveryHint} />
      </p>
      <output className="recovery-key" aria-label={m.auth.recoveryTitle}>
        {recoveryKey}
      </output>
      <div className="row">
        <button type="button" className="btn ghost" onClick={() => void navigator.clipboard?.writeText(recoveryKey)}>
          {m.auth.copyRecoveryKey}
        </button>
        <button type="button" className="btn primary" onClick={onDone} autoFocus>
          {m.auth.recoverySaved}
        </button>
      </div>
    </div>
  )
}

/** Signed out: the overview of what Propario does, with the sign-in in its opening. */
export function SignInPage({ setupNeeded }: { setupNeeded: boolean }) {
  return <Overview signIn={<SignInCard setupNeeded={setupNeeded} />} />
}

function SignInCard({ setupNeeded }: { setupNeeded: boolean }) {
  const { m } = useI18n()
  const { refresh } = useSession()
  const navigate = useNavigate()
  const toMessage = useAuthError()
  const [mode, setMode] = useState<'passkey' | 'recovery'>('passkey')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** null: signed in, but the new key did not arrive. */
  const [newKey, setNewKey] = useState<string | null | undefined>(undefined)
  const toSettings = async () => {
    await refresh()
    navigate('/settings', { replace: true })
  }

  const attempt = async (job: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError(toMessage(e))
    } finally {
      setBusy(false)
    }
  }

  if (newKey) {
    return (
      <AuthCard title={m.auth.recoveryTitle}>
        <RecoveryKeyNotice recoveryKey={newKey} text={m.auth.recoveryAfterUse} onDone={toSettings} />
      </AuthCard>
    )
  }
  if (newKey === null) {
    return (
      <AuthCard title={m.auth.recoveryTitle}>
        <p role="alert">{m.auth.recoveryLost}</p>
        <button type="button" className="btn primary" onClick={toSettings}>
          {m.auth.toSettings}
        </button>
      </AuthCard>
    )
  }

  return (
    <AuthCard title={m.auth.signInTitle}>
      {setupNeeded ? (
        <p role="status">{m.auth.setupMissing}</p>
      ) : mode === 'passkey' ? (
        <>
          <p className="muted">{m.auth.signInText}</p>
          <button
            type="button"
            className="btn primary big"
            disabled={busy}
            onClick={() =>
              attempt(async () => {
                await signInWithPasskey()
                await refresh()
              })
            }
          >
            {m.auth.signIn}
          </button>
          <button type="button" className="link-btn" onClick={() => setMode('recovery')}>
            {m.auth.useRecovery}
          </button>
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void attempt(async () => setNewKey(await signInWithRecoveryKey(key)))
          }}
        >
          <Field label={m.auth.recoveryLabel}>
            <input className="input mono" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} required />
          </Field>
          <button type="submit" className="btn primary" disabled={busy || !key.trim()}>
            {m.auth.recoverySubmit}
          </button>
          <button type="button" className="link-btn" onClick={() => setMode('passkey')}>
            {m.auth.backToPasskey}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </AuthCard>
  )
}

export function JoinPage() {
  const { m } = useI18n()
  const { refresh } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const toMessage = useAuthError()
  const [params] = useSearchParams()
  const setup = params.get('setup') ?? undefined
  const invite = params.get('invite') ?? undefined
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [joined, setJoined] = useState<Awaited<ReturnType<typeof register>> | null>(null)

  if (joined) {
    return (
      <AuthFrame title={m.auth.recoveryTitle}>
        <RecoveryKeyNotice
          recoveryKey={joined.recoveryKey}
          text={m.auth.recoveryText}
          onDone={async () => {
            // Invited to a comparison: the app opens it once signed in (src/App.tsx).
            if (joined.projectId) navigate({ search: location.search }, { replace: true, state: { then: `/p/${joined.projectId}` } })
            await refresh()
          }}
        />
      </AuthFrame>
    )
  }

  return (
    <AuthFrame title={m.auth.joinTitle}>
      {!setup && !invite ? (
        <p role="status">{m.auth.joinNoGrant}</p>
      ) : (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError('')
            try {
              setJoined(await register(name.trim(), { setup, invite }))
            } catch (err) {
              setError(toMessage(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <p className="muted">{setup ? m.auth.joinSetup : params.has('guest') ? m.auth.joinGuest : m.auth.joinInvite}</p>
          <Field label={m.auth.yourName}>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="nickname" required autoFocus />
          </Field>
          <button type="submit" className="btn primary big" disabled={busy || !name.trim()}>
            {m.auth.createPasskey}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </AuthFrame>
  )
}
