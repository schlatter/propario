import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../api'
import { isDemo } from '../demo'
import { useSettings } from '../hooks'
import { useI18n } from '../i18n'
import { aiMessage, type AiSettings } from '../pages/AiSettings'
import { AI_CHATS, copyForChat, readChat, saveChat, type Chat } from '../pages/project/ai-chat'
import { useToast } from './Dialog'
import { Glyph } from './Glyph'
import { InfoTip } from './InfoTip'

/**
 * Asking one's own AI about what a page shows, bottom right as in a comparison ("Find and ask"),
 * for pages whose data an AI can only talk about, not change. `handover` turns the question into
 * the text the AI gets. It is copied for the AI one uses elsewhere, or, once connected in
 * Settings, sent from here when asked. The answer is only read; nothing is taken from it.
 */
export function AskAi({ handover, hint }: { handover: (question: string) => string; hint: string }) {
  const { m } = useI18n()
  const toast = useToast()
  const useAi = useSettings().useAi === true
  const [open, setOpen] = useState(false)
  /** One's own AI, if connected (undefined: not asked yet). */
  const [ai, setAi] = useState<AiSettings | undefined>(isDemo() ? null : undefined)
  const [aiOff, setAiOff] = useState(false)
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<{ text: string } | { problem: string } | null>(null)
  const [question, setQuestion] = useState('')
  const [chat, setChat] = useState<Chat>(readChat)
  const toggle = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLTextAreaElement>(null)
  const id = useId()

  const show = () => {
    setOpen(true)
    if (!useAi) setAi(null)
    else if (!isDemo())
      api<AiSettings>('/api/me/ai')
        .then(setAi)
        .catch((e) => {
          setAi(null)
          setAiOff(e instanceof ApiError && e.code === 'disabled')
        })
  }
  const hide = () => {
    setOpen(false)
    toggle.current?.focus()
  }
  useEffect(() => {
    if (open) first.current?.focus()
  }, [open])

  const send = async () => {
    setAsking(true)
    setAnswer(null)
    try {
      const r = await api<{ answer: string }>('/api/ai/ask', { body: { text: handover(question), search: false }, timeoutMs: 240_000 })
      setAnswer({ text: r.answer })
    } catch (e) {
      setAnswer({ problem: aiMessage(e, m.ai.problem) })
    } finally {
      setAsking(false)
    }
  }

  return (
    <div className="find-ask">
      {open && (
        <div
          className="find-ask-panel"
          role="dialog"
          aria-labelledby={`${id}-title`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              hide()
            }
          }}
        >
          <div className="find-ask-head">
            <h2 id={`${id}-title`}>{m.ai.tabAi}</h2>
            <InfoTip text={hint} />
            <button type="button" className="icon-btn" onClick={hide} aria-label={m.common.close} title={m.common.close}>
              <Glyph name="close" />
            </button>
          </div>
          <section>
            {ai ? (
              <p className="muted small">{m.ai.withAiDirect(m.ai.settings.providers[ai.provider])}</p>
            ) : (
              <label className="open-in-label">
                <span className="small muted">{m.ai.openIn}</span>
                <select
                  className="select"
                  value={chat}
                  onChange={(e) => {
                    setChat(e.target.value as Chat)
                    saveChat(e.target.value as Chat)
                  }}
                >
                  {AI_CHATS.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  <option value="">{m.ai.openNothing}</option>
                </select>
              </label>
            )}
            <label className="field">
              <span>{m.ai.question}</span>
              <textarea ref={first} className="textarea" rows={2} value={question} maxLength={2000} onChange={(e) => setQuestion(e.target.value)} />
            </label>
            <div className="row find-ask-actions">
              {ai && (
                <button type="button" className="btn primary" disabled={asking} onClick={() => void send()}>
                  {m.ai.ask}
                </button>
              )}
              <button type="button" className="btn" onClick={() => void copyForChat(handover(question), chat, m, toast)}>
                <Glyph name="copy" /> {m.ai.copy}
              </button>
            </div>
            {ai === null && useAi && !aiOff && !isDemo() && (
              <p className="small">
                {m.ai.connectHint} <Link to="/settings">{m.ai.settings.title}</Link>
              </p>
            )}
            <div aria-live="polite" className="find-ask-answer-wrap">
              {asking && <p className="muted small">{m.ai.asking}</p>}
              {answer && 'problem' in answer && (
                <p className="small pimg-error" role="alert">
                  {answer.problem}
                </p>
              )}
              {answer && 'text' in answer && (
                <div className="find-ask-answer">
                  <h3>{m.ai.answer}</h3>
                  <p className="find-ask-text">{answer.text.replace(/\*\*(.+?)\*\*/g, '$1').trim()}</p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
      <button
        ref={toggle}
        type="button"
        className="find-ask-toggle"
        aria-expanded={open}
        aria-label={m.ai.tabAi}
        title={m.ai.tabAi}
        onClick={() => (open ? hide() : show())}
      >
        <img className="find-ask-logo" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={24} height={24} />
        <span className="hide-narrow" aria-hidden="true">
          {m.ai.tabAi}
        </span>
      </button>
    </div>
  )
}
