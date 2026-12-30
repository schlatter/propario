import { useEffect, useId, useState } from 'react'
import { api } from '../../api'
import { isDemo } from '../../demo'
import { splitAnswer, startForAi } from '../../domain/ai-export'
import { useSettings } from '../../hooks'
import { useI18n } from '../../i18n'
import { useToast } from '../../ui/Dialog'
import { Glyph } from '../../ui/Glyph'
import { InfoTip } from '../../ui/InfoTip'
import { aiMessage, type AiSettings } from '../AiSettings'
import { copyForChat, readChat } from './ai-chat'
import { TakeAnswer } from './TakeAnswer'
import type { ProjectData } from './useProjectData'

/**
 * The start with one's own AI, optional: what the person wrote, a name is enough, becomes one
 * request for requirements and candidates (`startForAi`). Sent to the AI connected in Settings when
 * asked, or copied for the chat one uses; the answer comes back through `TakeAnswer`, so its
 * tables are seen in the preview (src/pages/Merge.tsx) before anything is saved. `latest`: the
 * comparison as it stands in the card's fields at the moment of the click.
 */
export function StartWithAi({ data, latest }: { data: ProjectData; latest: () => ProjectData }) {
  const { m, fmt } = useI18n()
  const toast = useToast()
  const id = useId()
  const useAi = useSettings().useAi === true
  /** One's own AI, if connected (undefined: not asked yet). */
  const [ai, setAi] = useState<AiSettings | undefined>(undefined)
  /** The chat chosen in Find and ask opens after copying; none is the default. */
  const chat = readChat()
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<{ text: string } | { problem: string } | null>(null)
  const [pasted, setPasted] = useState('')
  /** The field for the answer shows once the request was copied: then it is needed. */
  const [copied, setCopied] = useState(false)

  // Whether it is used is known a moment after the card is shown, so it is asked when that says so.
  useEffect(() => {
    if (!useAi || isDemo()) return setAi(null)
    let left = false
    api<AiSettings>('/api/me/ai')
      .then((found) => !left && setAi(found))
      .catch(() => !left && setAi(null))
    return () => {
      left = true
    }
  }, [useAi])

  const request = () => startForAi(latest(), m, fmt)
  const copy = (to: typeof chat) => {
    void copyForChat(request(), to, m, toast).then((done) => done && setCopied(true))
  }
  const send = async () => {
    setAsking(true)
    setAnswer(null)
    try {
      const r = await api<{ answer: string }>('/api/ai/ask', { body: { text: request(), search: true }, timeoutMs: 240_000 })
      setAnswer({ text: r.answer })
    } catch (e) {
      setAnswer({ problem: aiMessage(e, m.ai.problem) })
    } finally {
      setAsking(false)
    }
  }
  const prose = answer && 'text' in answer ? splitAnswer(answer.text).prose : ''

  return (
    <section className="start-ai" aria-labelledby={`${id}-title`}>
      <div className="start-links">
        <h4 id={`${id}-title`}>{m.firstSteps.aiTitle}</h4>
        <InfoTip text={m.firstSteps.aiHint} />
        {ai ? (
          <>
            <button type="button" className="btn sm" disabled={asking} onClick={() => void send()}>
              <Glyph name="search" /> {m.firstSteps.aiAsk(m.ai.settings.providers[ai.provider])}
            </button>
            {/* Copying stays: for another AI, or when the API account has no credit. */}
            <button type="button" className="icon-btn" aria-label={m.firstSteps.aiCopy} title={m.firstSteps.aiCopy} onClick={() => copy('')}>
              <Glyph name="copy" />
            </button>
          </>
        ) : (
          <button type="button" className="btn sm" onClick={() => copy(chat)}>
            <Glyph name="copy" /> {m.firstSteps.aiCopy}
          </button>
        )}
      </div>
      <p className="muted small">{m.firstSteps.aiSends}</p>
      <div aria-live="polite">
        {asking && <p className="muted small">{m.ai.asking}</p>}
        {answer && 'problem' in answer && (
          <p className="small pimg-error" role="alert">
            {answer.problem}
          </p>
        )}
        {answer && 'text' in answer && (
          <div className="find-ask-answer">
            {prose && <p className="find-ask-text">{prose}</p>}
            <TakeAnswer data={data} text={answer.text} canEdit />
          </div>
        )}
      </div>
      {(copied || pasted) && (
        <>
          <label className="field">
            <span>{m.firstSteps.aiAnswer}</span>
            <textarea className="textarea" rows={2} value={pasted} spellCheck={false} onChange={(e) => setPasted(e.target.value)} />
          </label>
          <TakeAnswer data={data} text={pasted} canEdit pasted />
        </>
      )}
    </section>
  )
}
