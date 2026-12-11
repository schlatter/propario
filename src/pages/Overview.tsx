/**
 * The start page, the same everywhere: on an instance with the sign-in in its opening, on the
 * website (src/site.ts, DEMO_ONLY) with the demo and the way to one's own instance, and signed in
 * as "What Propario can do" in the menu. It tells the story as a chat – the usual way to a
 * purchase, then the same with Propario – and then says why, what it promises, how to find more,
 * answers questions and shows how to start. The texts are `overview` in src/i18n; the README tells
 * the same story in its words (tests/docs-consistency.test.ts).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { SOURCE_URL } from '../config'
import { isDemo, startDemo } from '../demo'
import { useI18n } from '../i18n'
import { SYMBOLS, type SymbolName } from '../shared/symbols.ts'
import { asset } from '../site'

const DOCS = [
  `${SOURCE_URL}/blob/main/docs/user-guide.md`,
  `${SOURCE_URL}/blob/main/docs/self-hosting.md`,
  `${SOURCE_URL}/blob/main/CONTRIBUTING.md`,
  `${SOURCE_URL}/releases`,
]
const COMMANDS = [
  `git clone ${SOURCE_URL}.git`,
  'cd propario',
  'echo "DATA_KEY=$(openssl rand -base64 32)" >> .env',
  'docker compose up -d',
  'docker compose logs app',
]

const TRUST: SymbolName[] = ['server', 'fingerprint', 'lock', 'shield', 'heartHands']
const DOC_SYMBOLS: SymbolName[] = ['book', 'server', 'code', 'tag']
const STEP_SYMBOLS: SymbolName[] = ['link', 'checks', 'columns', 'thumbs', 'swords', 'people']

function Symbol({ name, size = 24 }: { name: SymbolName; size?: number }) {
  return (
    <svg className="landing-symbol" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d={SYMBOLS[name]} />
    </svg>
  )
}

/**
 * GitHub's mark, next to the links that lead there: the mark-github path from Octicons,
 * Copyright (c) GitHub Inc., MIT License (https://github.com/primer/octicons/blob/main/LICENSE).
 */
function GitHubMark() {
  return (
    <svg className="landing-gh" viewBox="0 0 16 16" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        d="M8 0c4.42 0 8 3.58 8 8a8.01 8.01 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82a7.5 7.5 0 0 0-4 0c-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A8 8 0 0 1 0 8c0-4.42 3.58-8 8-8Z"
      />
    </svg>
  )
}

const still = () => typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** True once the element has come into view; at once where nothing should move. */
function useSeen(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(() => still() || typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (seen || !ref.current) return
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: '0px 0px -25% 0px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [ref, seen])
  return seen
}

export function Overview({ signIn, landing = false }: { signIn?: ReactNode; landing?: boolean }) {
  const { m, locale, setLocale } = useI18n()
  const o = m.overview
  const demo = isDemo()
  const standalone = landing || Boolean(signIn)
  const [first, second] = splitTitle(o.title)
  const demoButton = !demo && (
    <button type="button" className="btn primary big" onClick={startDemo}>
      {o.tryDemo}
    </button>
  )

  return (
    <main id="main" className={`overview${standalone ? ' landing' : ''}`}>
      {standalone && (
        <header className="landing-top">
          <span className="brand">
            <img className="brand-mark" src={asset('favicon.svg')} alt="" width={28} height={28} />
            <span className="brand-text">{m.app.name}</span>
          </span>
          <div className="row">
            <div className="row" role="group" aria-label={m.nav.language}>
              {(['de', 'en'] as const).map((l) => (
                <button
                  key={l}
                  type="button"
                  className="link-btn landing-lang"
                  aria-pressed={locale === l}
                  lang={l}
                  aria-label={l === 'de' ? 'DE, Deutsch' : 'EN, English'}
                  onClick={() => setLocale(l)}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <a className="btn landing-gh-link" href={SOURCE_URL} aria-label="GitHub" title="GitHub">
              <GitHubMark />
              <span>GitHub</span>
            </a>
          </div>
        </header>
      )}

      <section className="landing-hero" aria-labelledby="overview-title">
        <h1 id="overview-title">
          {first}
          <em>{second}</em>
        </h1>
        <p className="landing-lead">{o.lead}</p>
        {signIn ? (
          <div className="landing-signin">
            {signIn}
            {!demo && (
              <button type="button" className="btn big" onClick={startDemo}>
                {o.tryDemo}
              </button>
            )}
          </div>
        ) : (
          <div className="row landing-cta">
            {demoButton}
            {landing && (
              <a className="btn big" href={DOCS[1]}>
                <GitHubMark />
                {o.hostIt}
              </a>
            )}
          </div>
        )}
        <span className="landing-cue" aria-hidden="true">
          {o.storyCue} ↓
        </span>
      </section>

      <Chat />

      <section className="landing-beside">
        <div>
          <h2>{o.shotTitle}</h2>
          <p>{o.shotText}</p>
        </div>
        <span className="landing-shot">
          {(['light', 'dark'] as const).map((theme) => (
            <img key={theme} className={theme} src={asset(`landing/hero-${locale}-${theme}.jpg`)} alt={o.shotAlt} width={1770} height={900} loading="lazy" />
          ))}
        </span>
      </section>

      <Steps />

      <Why />

      <section className="landing-trust" aria-labelledby="landing-trust">
        <h2 id="landing-trust">{o.trustTitle}</h2>
        <ul>
          {o.trust.map(([title, line], i) => (
            <li key={title}>
              <span className="landing-tile">
                <Symbol name={TRUST[i]} size={32} />
              </span>
              <div>
                <b>{title}</b>
                <p>{line}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <FindMore />

      <section className="landing-faq" aria-labelledby="landing-faq">
        <h2 id="landing-faq">{o.faqTitle}</h2>
        <div>
          {o.faq.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="landing-end" aria-labelledby="landing-end">
        <div>
          <h2 id="landing-end">{o.closingTitle}</h2>
          <p>{o.closingText}</p>
          {demoButton}
        </div>
        <Start />
      </section>

      <nav className="landing-docs" aria-label={o.docsLabel}>
        {o.docs.map(([title, line], i) => (
          <a key={title} href={DOCS[i]}>
            <Symbol name={DOC_SYMBOLS[i]} />
            <span>
              <b>{title}</b>
              <small>{line}</small>
            </span>
            <span aria-hidden="true">→</span>
          </a>
        ))}
      </nav>
      <footer className="landing-foot">
        <span>{m.app.name} · AGPL-3.0</span>
      </footer>
    </main>
  )
}

/** "Compare faster, decide better." – the second half set apart in petrol. */
function splitTitle(title: string): [string, string] {
  const at = title.indexOf(', ')
  return at < 0 ? [title, ''] : [title.slice(0, at + 2), title.slice(at + 2)]
}

/** The story: days of messages without Propario, then the same in minutes with it. */
function Chat() {
  const { m } = useI18n()
  const o = m.overview
  const before = useRef<HTMLElement>(null)
  const after = useRef<HTMLElement>(null)
  const [count, setCount] = useState({ seen: still() ? 99 : 0, day: still() ? 23 : 1, minutes: still() ? 22 : 1 })

  useEffect(() => {
    if (still() || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        const top = Math.max(-1, ...entries.filter((e) => e.isIntersecting).map((e) => Number((e.target as HTMLElement).dataset.m)))
        if (top >= 0) setCount((c) => (top + 1 > c.seen ? { ...c, seen: top + 1 } : c))
      },
      { rootMargin: '0px 0px -14% 0px' },
    )
    for (const el of document.querySelectorAll('[data-m]')) io.observe(el)
    // How far the messages of each half have come: 0 when its first one appears, 1 when its last
    // one does, so the days and minutes end exactly with the conversation, however long it is.
    const part = (el: HTMLElement | null) => {
      const msgs = el?.querySelectorAll<HTMLElement>('[data-m]')
      if (!msgs?.length) return 0
      const first = msgs[0].getBoundingClientRect().top
      const last = msgs[msgs.length - 1].getBoundingClientRect().top
      const line = window.innerHeight * 0.86
      return last <= first ? 1 : Math.min(1, Math.max(0, (line - first) / (last - first)))
    }
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const day = 1 + Math.round(22 * part(before.current))
        const minutes = Math.max(1, Math.round(22 * part(after.current)))
        setCount((c) => (c.day === day && c.minutes === minutes ? c : { ...c, day, minutes }))
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      io.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  let n = 0
  const messages = (list: string[][]) =>
    list.map(([who, text, picture, gap]) => {
      const i = n++
      const swipe = !who && text === 'swipe'
      const cls = ['landing-msg', who === 'Ada' && 'me', !who && !swipe && 'sys', swipe && 'swipe', gap && 'gap', i < count.seen && 'on']
        .filter(Boolean)
        .join(' ')
      return (
        <div key={i} data-m={i} className={cls}>
          {swipe ? (
            <SwipeDeck />
          ) : (
            <>
              {who && <small>{who}</small>}
              {text}
              {picture && <img src={asset(`demo/sideboard-${picture}.svg`)} alt="" />}
            </>
          )}
        </div>
      )
    })

  return (
    <>
      <section className="landing-chat" ref={before} aria-labelledby="landing-chat">
        <div className="landing-chat-side">
          <h2 id="landing-chat">{o.chatTitle}</h2>
          <div className="landing-count" aria-hidden="true">
            <small>{o.day}</small>
            {count.day}
          </div>
          <span className="sr-only">{o.day} 23</span>
          <p>{o.chatText}</p>
        </div>
        <div className="landing-msgs">{messages(o.chatBefore)}</div>
      </section>
      <section className="landing-chat turn" ref={after} aria-labelledby="landing-turn">
        <div className="landing-chat-side">
          <h2 id="landing-turn">{o.turnTitle}</h2>
          <div className="landing-count" aria-hidden="true">
            {count.minutes}
            <small>{o.minutes}</small>
          </div>
          <span className="sr-only">22 {o.minutes}</span>
          <p>{o.turnText}</p>
        </div>
        <div className="landing-msgs">{messages(o.chatAfter)}</div>
      </section>
    </>
  )
}

/** Swiping, shown: Kanto and Bo go left, Arvika right. Only drawn, nothing to press. */
function SwipeDeck() {
  const { m, fmt } = useI18n()
  const cards = [
    { file: 'kanto', name: 'Fjell Kanto', price: 149 },
    { file: 'bo', name: 'Lund & Co Bo', price: 499 },
    { file: 'arvika', name: 'Nordhaus Arvika', price: 329 },
  ]
  return (
    <div className="landing-deck" role="img" aria-label={m.overview.swipeLabel}>
      <div className="landing-cards">
        {cards.map((c, i) => (
          <div key={c.file} className={`landing-card c${i}`}>
            <img src={asset(`demo/sideboard-${c.file}.svg`)} alt="" />
            <i className={i === 2 ? 'yes' : 'no'}>
              <Symbol name="thumbs" size={28} />
            </i>
            <b>{c.name}</b>
            <span>{fmt.money(c.price)}</span>
          </div>
        ))}
        <i className="landing-finger" />
      </div>
      <div className="landing-votes">
        <i className="no">
          <Symbol name="thumbs" size={26} />
        </i>
        <i className="yes">
          <Symbol name="thumbs" size={26} />
        </i>
      </div>
    </div>
  )
}

/** The six steps of the README's "How it works": stations on one line; on a phone a row to swipe. */
function Steps() {
  const { m } = useI18n()
  const o = m.overview
  const ref = useRef<HTMLOListElement>(null)
  const [reached, setReached] = useState(still() ? o.steps.length : 0)

  // The stations turn petrol with the scroll, one by one: no faster than the person reads on.
  useEffect(() => {
    if (still()) return
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = ref.current?.getBoundingClientRect()
        if (!r) return
        const h = window.innerHeight
        const part = Math.min(1, Math.max(0, (h * 0.9 - r.top) / (h * 0.8)))
        const next = Math.round(part * o.steps.length)
        setReached((n) => (n === next ? n : next))
      })
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [o.steps.length])

  return (
    <section className="landing-steps" aria-labelledby="landing-steps">
      <h2 id="landing-steps">{o.stepsTitle}</h2>
      <p id="landing-steps-text">{o.stepsText}</p>
      {/* Focusable, because on a phone the row scrolls sideways. */}
      <ol className="landing-path" ref={ref} tabIndex={0} aria-labelledby="landing-steps-text">
        {o.steps.map(([title, text], i) => (
          <li key={title} className={[i < reached && 'done', i + 1 < reached && 'to'].filter(Boolean).join(' ')}>
            <span className="landing-station" aria-hidden="true">
              <Symbol name={STEP_SYMBOLS[i]} size={26} />
              <b>{i + 1}</b>
            </span>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** The comparison with a spreadsheet and open tabs; Propario's column checks in one by one. */
function Why() {
  const { m } = useI18n()
  const o = m.overview
  const ref = useRef<HTMLDivElement>(null)
  const seen = useSeen(ref)
  return (
    <section className="landing-why" aria-labelledby="landing-why">
      <h2 id="landing-why">{o.whyTitle}</h2>
      <div className={`landing-why-scroll${seen ? ' on' : ''}`} ref={ref}>
        {/* The roles stay when a phone lays the rows out as a grid. */}
        <table role="table">
          <thead role="rowgroup">
            <tr role="row">
              <td role="cell" />
              <th scope="col" role="columnheader">
                {o.whyColumns[0]}
              </th>
              <th scope="col" role="columnheader">
                {o.whyColumns[1]}
              </th>
              <th scope="col" role="columnheader" className="me">
                <img src={asset('favicon.svg')} alt="" width={24} height={24} />
                {m.app.name}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {o.why.map(([label, sheet, tabs], i) => (
              <tr key={label} role="row">
                <th scope="row" role="rowheader">
                  {label}
                </th>
                <td role="cell" className={sheet === '–' ? 'none' : 'hand'}>
                  {sheet}
                </td>
                <td role="cell" className={tabs === '–' ? 'none' : 'hand'}>
                  {tabs}
                </td>
                <td role="cell" className="me">
                  <span className="landing-yes" style={{ '--i': i } as CSSProperties} role="img" aria-label={o.whyYes}>
                    <Symbol name="check" size={22} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** "Find and ask", drawn: a search, where it looks, and two products it brings back. */
function FindMore() {
  const { m, fmt } = useI18n()
  const o = m.overview
  const ref = useRef<HTMLDivElement>(null)
  const seen = useSeen(ref)
  return (
    <section className="landing-ai" aria-labelledby="landing-ai">
      <div>
        <h2 id="landing-ai">{o.aiTitle}</h2>
        <p>{o.aiText}</p>
      </div>
      <div className={`landing-panel${seen ? ' on' : ''}`} ref={ref} aria-hidden="true">
        <b className="landing-panel-title">{m.ai.open}</b>
        <div className="landing-query">
          <Symbol name="search" size={20} />
          <span>{o.aiQuery}</span>
        </div>
        <div className="landing-sources">
          {o.aiSources.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
        {o.aiFound.map(([name, where], i) => (
          <div key={name} className="landing-found" style={{ '--i': i } as CSSProperties}>
            <img src={asset(`demo/sideboard-${['linea', 'arvika-low'][i]}.svg`)} alt="" />
            <span>
              <b>{name}</b>
              <small>
                {fmt.money([249, 379][i])} · {where}
              </small>
            </span>
            <em>{o.aiNew}</em>
            <span className="btn sm">{o.aiAdd}</span>
          </div>
        ))}
        <p className="landing-note">{o.aiNote}</p>
      </div>
    </section>
  )
}

/** The commands to run one's own instance, with a button that copies them. */
function Start() {
  const { m } = useI18n()
  const o = m.overview
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = () => {
    const done = (v: 'yes' | 'no') => {
      setCopied(v)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(''), 2200)
    }
    if (!navigator.clipboard) return done('no')
    navigator.clipboard.writeText(COMMANDS.join('\n')).then(
      () => done('yes'),
      () => done('no'),
    )
  }
  return (
    <div className="landing-start">
      <div className="landing-start-head">
        <h3>{o.startTitle}</h3>
        <button type="button" className="btn landing-copy" onClick={copy} title={o.copy} aria-label={o.copy}>
          <Symbol name={copied === 'yes' ? 'check' : 'copy'} size={20} />
        </button>
      </div>
      <p className="landing-copied" aria-live="polite">
        {copied === 'yes' ? o.copied : copied === 'no' ? o.copyFailed : ''}
      </p>
      <pre tabIndex={0} aria-label={o.startTitle}>
        {COMMANDS.map((c) => (
          <span key={c}>{c}</span>
        ))}
      </pre>
      <p>{o.startText}</p>
    </div>
  )
}
