/**
 * The start page, the same everywhere: on an instance with the sign-in in its opening, on the
 * website (src/site.ts, DEMO_ONLY) with the demo and the way to one's own instance, and signed in
 * as "What Propario can do" in the menu. It tells the story as a chat – the usual way to a
 * purchase, then the same with Propario – and then says why, what it promises, how to find more,
 * answers questions and shows how to start. With Propario the story is
 * played, not told: a boxing match (./Ring.tsx). The page opens and closes on deep petrol bands, the
 * product beside the line. The texts are `overview` in src/i18n; the README tells the same story in
 * its words (tests/docs-consistency.test.ts). The pictures come from `npm run screenshots`.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { SOURCE_URL } from '../config'
import { isDemo, startDemo } from '../demo'
import { useI18n } from '../i18n'
import { SYMBOLS, type SymbolName } from '../shared/symbols.ts'
import { asset } from '../site'
import { Ring } from './Ring'
import { PageHeading } from '../ui/PageHeading'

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
const THEMES = ['light', 'dark'] as const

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
        <div className="landing-hero-text">
          <PageHeading id="overview-title" title={standalone ? '' : m.nav.overview}>
            {first}
            <em>{second}</em>
          </PageHeading>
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
            (demoButton || landing) && (
              <div className="row landing-cta">
                {demoButton}
                {landing && (
                  <a className="btn big" href={DOCS[1]}>
                    <GitHubMark />
                    {o.hostIt}
                  </a>
                )}
              </div>
            )
          )}
          {/* What the website's visitor wants to know before trying; on one's own instance it goes without saying. */}
          {landing && (
            <ul className="landing-proof">
              {o.proof.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <span className="landing-cue" aria-hidden="true">
            {o.storyCue} ↓
          </span>
        </div>
        {/* The product at first sight: the table with the swipe in its lens, and the details on a phone. */}
        <div className="landing-hero-shot" aria-hidden="true">
          {THEMES.map((theme) => (
            <span key={theme} className={`landing-pair ${theme}`}>
              {/* Lazy, so only the shown theme's pictures load. */}
              <img className="desk" src={asset(`landing/hero-${locale}-${theme}.jpg`)} alt="" width={1770} height={900} loading="lazy" />
              <img className="phone" src={asset(`landing/phone-${locale}-${theme}.jpg`)} alt="" width={390} height={844} loading="lazy" />
            </span>
          ))}
        </div>
      </section>

      <Chat />

      <section className="landing-beside">
        <div>
          <h2>{o.shotTitle}</h2>
          <p>{o.shotText}</p>
        </div>
        {/* Three products side by side; on a phone only their heads and prices, which still read. */}
        <span className="landing-shot">
          {THEMES.map((theme) => (
            <picture key={theme} className={theme}>
              <source media="(max-width: 760px)" srcSet={asset(`landing/compare-phone-${locale}-${theme}.jpg`)} width={887} height={336} />
              <img src={asset(`landing/compare-${locale}-${theme}.jpg`)} alt={o.shotAlt} width={1114} height={535} loading="lazy" />
            </picture>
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

      {/* The ending, the docs and the footer on one deep band. */}
      <div className="landing-finale">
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
            <a key={title} href={DOCS[i]} title={line}>
              <Symbol name={DOC_SYMBOLS[i]} />
              {title}
            </a>
          ))}
        </nav>
        <footer className="landing-foot">
          <span>{m.app.name} · AGPL-3.0</span>
        </footer>
      </div>
    </main>
  )
}

/** "Compare faster, decide better." – the second half set apart in petrol. */
function splitTitle(title: string): [string, string] {
  const at = title.indexOf(', ')
  return at < 0 ? [title, ''] : [title.slice(0, at + 2), title.slice(at + 2)]
}

/**
 * The story: days of messages without Propario, counted with the scroll, then the same decision in
 * a boxing match. The question sticks with the day beside the messages, so neither is lost.
 */
function Chat() {
  const { m } = useI18n()
  const o = m.overview
  const before = useRef<HTMLElement>(null)
  const [count, setCount] = useState({ seen: still() ? 99 : 0, day: still() ? 23 : 1 })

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
    // How far one has read: 0 while the first message is in the lower part of the screen, 1 when
    // the last one appears, so the days start at the top and end exactly with the conversation.
    const part = () => {
      const msgs = before.current?.querySelectorAll<HTMLElement>('[data-m]')
      if (!msgs?.length) return 0
      const first = msgs[0].getBoundingClientRect().top
      const last = msgs[msgs.length - 1].getBoundingClientRect().top
      const from = window.innerHeight * 0.4
      const line = window.innerHeight * 0.86
      // How far to scroll from the one to the other; a tall screen shows them nearly at once.
      const way = last - first - (line - from)
      if (way <= 0) return last <= line ? 1 : 0
      return Math.min(1, Math.max(0, (from - first) / way))
    }
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const day = 1 + Math.round(22 * part())
        setCount((c) => (c.day === day ? c : { ...c, day }))
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      io.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  return (
    <>
      <section className="landing-story" aria-labelledby="landing-chat">
        <section className="landing-chat" ref={before} aria-label={o.chatLabel}>
          <div className="landing-chat-side">
            <h2 id="landing-chat">{o.chatTitle}</h2>
            <p>{o.chatText}</p>
            <svg className="landing-arrow" viewBox="0 0 300 190" aria-hidden="true">
              <path d="M10 58C70 8 196 6 186 82c-6 48-70 46-58 6 14-42 134-26 110 86M214 152l24 24 18-30" />
            </svg>
            <div className="landing-count" aria-hidden="true">
              <small>{o.day}</small>
              {count.day}
            </div>
            <span className="sr-only">{o.day} 23</span>
          </div>
          <div className="landing-msgs">
            {o.chatBefore.map(([who, text, picture, gap, chip], i) => {
              const on = i < count.seen ? ' on' : ''
              return (
                <div key={i} className={`landing-line${who === 'Ada' ? ' me' : ''}${gap ? ' gap' : ''}`}>
                  <div data-m={i} className={`landing-msg${on}`}>
                    <small>{who}</small>
                    {text}
                    {picture && <img src={asset(`demo/sideboard-${picture}.svg`)} alt="" />}
                  </div>
                  {/* The clutter around the talk, beside it: only decoration. */}
                  {chip && (
                    <span className={`landing-chip${on}`} aria-hidden="true">
                      {/* A file name may break after its underscores, not inside a word. */}
                      {chip.replaceAll('_', '_\u200b')}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      </section>
      <section className="landing-turn" aria-labelledby="landing-turn">
        <h2 id="landing-turn">{o.turnTitle}</h2>
        <p>{o.turnText}</p>
        <Ring />
      </section>
    </>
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
      {/* Only on a phone, where the steps are a row to swipe. */}
      <p className="landing-swipe" aria-hidden="true">
        {o.stepsSwipe}
      </p>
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

/** "With or without AI", drawn: two questions to one's own AI and what it might answer. */
function FindMore() {
  const { m } = useI18n()
  const o = m.overview
  return (
    <section className="landing-ai" aria-labelledby="landing-ai">
      <div>
        <h2 id="landing-ai">{o.aiTitle}</h2>
        <p>{o.aiText}</p>
      </div>
      <div className="landing-panel">
        <b className="landing-panel-title">{m.ai.tabAi}</b>
        {o.aiQuestions.map((q) => (
          <span key={q} className="landing-asked">
            {q}
          </span>
        ))}
        <p className="landing-answer">
          <small>{o.aiWho}</small>
          {o.aiAnswer}
        </p>
      </div>
    </section>
  )
}

/**
 * A command that may wrap only at a space or after a slash: never at a hyphen, never inside
 * ">> .env". Every piece is unbreakable; the spaces between them stay real, so a copy by hand runs.
 */
function breakable(command: string): ReactNode[] {
  // ">>" stays with the file it writes to.
  const words = command.split(' ').reduce<string[]>((all, word) => (all.at(-1) === '>>' ? [...all.slice(0, -1), `>> ${word}`] : [...all, word]), [])
  return words.flatMap((word, w) => [
    ...(w ? [' '] : []),
    ...word.split('/').flatMap((part, i) => [
      ...(i ? [<wbr key={`${w}-${i}-wbr`} />] : []),
      <span key={`${w}-${i}`} className="nobr">
        {i ? `/${part}` : part}
      </span>,
    ]),
  ])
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
          <span key={c}>{breakable(c)}</span>
        ))}
      </pre>
      <p>{o.startText}</p>
    </div>
  )
}
