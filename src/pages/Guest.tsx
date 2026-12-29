import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { ApiError } from '../api'
import type { Product } from '../db/types'
import { displayName } from '../domain/display'
import { aliveIds, tournament } from '../domain/duel'
import { asComparison, loadGuest, loadGuestPicture, saveGuest, withChange, type GuestChange, type GuestView } from '../guest'
import { useI18n } from '../i18n'
import { asset } from '../site'
import { setSaving } from '../sync'
import { useToast } from '../ui/Dialog'
import { Glyph } from '../ui/Glyph'
import { InfoTip } from '../ui/InfoTip'
import { PageHeading } from '../ui/PageHeading'
import { PictureSource } from '../ui/pictures'
import { Comparison } from './Compare'
import { useShown } from './project/useProjectData'
import { VOTE_GLYPH } from './project/Verdict'
import { Deck } from './Swipe'

/**
 * What somebody sees who was asked for their opinion with a guest link: open it, swipe, duel, done.
 * The cards and duels are everyone's (Swipe.tsx, Compare.tsx); this page brings them the data and
 * the way to save. It keeps nothing in the browser (src/guest.ts).
 */
export function GuestPage() {
  // Another link opened in the same tab changes only what stands after the #: a guest of its own.
  const token = useLocation().hash.slice(1)
  const { m } = useI18n()
  return (
    <div className="shell guest">
      <header className="topbar">
        <span className="brand">
          <img className="brand-mark" src={asset('favicon.svg')} alt="" width={24} height={24} />
          <span className="brand-text">{m.app.name}</span>
        </span>
      </header>
      <Guest key={token} token={token} />
    </div>
  )
}

type Problem = 'gone' | 'offline' | 'busy' | 'failed'
const problemOf = (e: unknown): Problem => {
  if (!(e instanceof ApiError)) return 'failed'
  // 'http-404' is not from our server but, for example, from a proxy.
  return e.code === 'not-found' ? 'gone' : e.code === 'offline' ? 'offline' : e.status === 429 ? 'busy' : 'failed'
}

/**
 * The guest's data: what the server said last, with the changes still on their way on top. One that
 * could not be saved falls away again, and what came after it stays.
 */
function useGuest(token: string) {
  const { m } = useI18n()
  const toast = useToast()
  const [view, setView] = useState<GuestView | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const server = useRef<GuestView | null>(null)
  const waiting = useRef<GuestChange[]>([])
  const changes = useRef(0)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  /** Everything on screen is saved. */
  const [saved, setSaved] = useState(true)
  const show = () => {
    setView(server.current && waiting.current.reduce(withChange, server.current))
    setSaved(!waiting.current.length)
  }

  const load = useCallback(async () => {
    try {
      let next: GuestView
      let at: number
      do {
        // Asked only once everything is saved, and again when something was judged meanwhile:
        // otherwise the answer may be from before that.
        while (waiting.current.length) await queue.current
        at = changes.current
        next = await loadGuest(token)
      } while (at !== changes.current)
      server.current = next
      setProblem(null)
      show()
    } catch (e) {
      const why = problemOf(e)
      // What is on screen stays usable while the connection blinks; a link that ended does not.
      if (why === 'gone' || !server.current) setProblem(why)
    }
  }, [token])

  /** One after the other, so the server ends up with the last one. */
  const save = (change: GuestChange): Promise<void> => {
    changes.current++
    waiting.current.push(change)
    setSaving(1)
    show()
    const sent = queue.current.then(async () => {
      try {
        await saveGuest(token, change)
        server.current = server.current && withChange(server.current, change)
      } finally {
        waiting.current = waiting.current.filter((x) => x !== change)
        setSaving(-1)
        show()
      }
    })
    queue.current = sent.catch(() => {})
    return sent.catch(async (e: unknown) => {
      if (problemOf(e) === 'gone') return setProblem('gone')
      if (e instanceof ApiError && e.code === 'changed') {
        toast(m.guest.changed)
        return load()
      }
      throw e // the card comes back, and the app says why (src/App.tsx, SaveErrors)
    })
  }

  useEffect(() => {
    void load()
    // Somebody comes back to the open tab to see whether the duel is ready.
    const onVisible = () => document.visibilityState === 'visible' && void load()
    // Closed while something is still on its way: the browser asks first.
    const onLeave = (e: BeforeUnloadEvent) => waiting.current.length && e.preventDefault()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('beforeunload', onLeave)
    }
  }, [load])

  return { view, saved, problem, load, save }
}

/** Pictures come with the token in a header, so an <img> cannot fetch them; each is loaded once and let go at the end. */
function useGuestPictures(token: string) {
  const urls = useRef(new Map<string, Promise<string | null>>())
  useEffect(() => {
    const all = urls.current
    return () => {
      for (const url of all.values()) void url.then((x) => x && URL.revokeObjectURL(x))
      all.clear()
    }
  }, [])
  return useCallback(
    (path: string) => {
      let url = urls.current.get(path)
      if (!url) {
        url = loadGuestPicture(token, path.slice(path.lastIndexOf('/') + 1)).then(URL.createObjectURL, () => {
          urls.current.delete(path) // tried again the next time it is needed
          return null
        })
        urls.current.set(path, url)
      }
      return url
    },
    [token],
  )
}

function Guest({ token }: { token: string }) {
  const { m, fmt } = useI18n()
  const { view, saved, problem, load, save } = useGuest(token)
  const pictures = useGuestPictures(token)
  const data = useShown(useMemo(() => view && asComparison(view), [view]))
  /** Chosen on this visit; before that, what is said once: whose verdicts these are and who sees them. */
  const [mode, setMode] = useState<'swipe' | 'duel' | null>(null)
  const over = !!view?.duel && tournament(view.duel, aliveIds(data?.products ?? [])).finished
  // Each step replaces the last one; its heading takes the focus, as after moving to another page.
  useEffect(() => {
    if (mode) document.querySelector('h1')?.focus({ preventScroll: true })
  }, [mode, over])

  if (problem) return <Problem problem={problem} retry={() => void load()} />
  if (!view || !data) return <main aria-busy="true" />

  const until = fmt.date(new Date(view.expiresAt).toISOString())
  const known = Object.keys(view.votes).length > 0 || view.duel !== null
  if (!mode && !known)
    return (
      <main className="auth">
        <div className="auth-card stack">
          <PageHeading title={m.guest.welcome(view.name)} of={view.comparison} />
          <p>{m.guest.asked(view.comparison, data.products.length)}</p>
          <p>
            {m.guest.seen(view.name)} <InfoTip text={m.guest.seenHint(until)} />
          </p>
          {data.products.length > 0 ? (
            <button type="button" className="btn primary" onClick={() => setMode('swipe')}>
              <Glyph name="swipe" /> {m.guest.start}
            </button>
          ) : (
            <p>{m.guest.empty}</p>
          )}
        </div>
      </main>
    )

  const duelReady = view.duel !== null || view.lineUp.length > 1
  const duelling = mode === 'duel' && duelReady
  const judged = data.products.every((p) => view.votes[p.id])
  /** One thing at a time: from the duels back to the verdicts, and from new cards to a duel under way. */
  const other = duelling ? (judged ? m.guest.own : m.swipe.open) : view.duel && !judged ? m.duel.open : null
  const top = (
    <div className="guest-top">
      <span className="guest-name">{view.comparison}</span>
      <InfoTip text={`${m.guest.seen(view.name)} ${m.guest.seenHint(until)}`} />
      <span className="spacer" />
      {other && (
        <button type="button" className="btn sm" onClick={() => setMode(duelling ? 'swipe' : 'duel')}>
          <Glyph name={duelling ? 'swipe' : 'duel'} /> {other}
        </button>
      )}
    </div>
  )
  return (
    <PictureSource.Provider value={pictures}>
      {duelling ? (
        <Comparison
          data={data}
          meId={view.id}
          duelMode
          saveDuel={({ seeds, results }) => save({ duel: { seeds, results } })}
          guest={{ lineUp: view.lineUp, top, done: saved && judged }}
        />
      ) : (
        <Deck
          data={data}
          meId={view.id}
          vote={(p, vote) => save({ product: p.id, vote })}
          top={top}
          after={(takeBack) => <Done view={view} products={data.products} takeBack={takeBack} load={load} toDuel={duelReady ? () => setMode('duel') : null} />}
        />
      )}
    </PictureSource.Provider>
  )
}

/** All judged: on to the duels as soon as there are any, and one's verdicts to look at and take back. */
function Done({
  view,
  products,
  takeBack,
  load,
  toDuel,
}: {
  view: GuestView
  products: Product[]
  takeBack: (p: Product) => void
  load: () => Promise<void>
  toDuel: (() => void) | null
}) {
  const { m, fmt } = useI18n()
  // Swiping takes a while: the others may have brought products into the duels since.
  useEffect(() => void load(), [load])
  const n = view.lineUp.length
  const played = view.duel && tournament(view.duel, aliveIds(products)).finished
  if (!products.length) return <p className="empty">{m.guest.empty}</p>
  return (
    <div className="stack">
      <div className="empty stack guest-done">
        <h2>{m.swipe.doneTitle}</h2>
        <p>
          {played
            ? m.guest.thanks
            : !toDuel
              ? m.guest.later(fmt.date(new Date(view.expiresAt).toISOString()))
              : view.duel
                ? m.guest.goOn
                : m.guest.ahead(n, n - 1 + (n > 3 ? 1 : 0))}
        </p>
        {toDuel && (
          <button type="button" className={played ? 'btn' : 'btn primary'} onClick={toDuel}>
            <Glyph name="duel" /> {played ? m.duel.resultTitle : m.swipe.toDuel}
          </button>
        )}
      </div>
      <section aria-labelledby="own-verdicts">
        <h2 id="own-verdicts" className="guest-own">
          {m.guest.own}
        </h2>
        <ul className="plain-list">
          {products.map((p) => {
            const vote = view.votes[p.id]
            const name = displayName(p, m)
            return (
              vote && (
                <li key={p.id} className="row guest-verdict">
                  <span className={`guest-vote ${vote}`} role="img" aria-label={m.verdict[vote]} title={m.verdict[vote]}>
                    <Glyph name={VOTE_GLYPH[vote]} />
                  </span>
                  <span className="guest-product">{name}</span>
                  <button type="button" className="icon-btn" onClick={() => takeBack(p)} aria-label={`${m.swipe.undo}: ${name}`} title={m.swipe.undo}>
                    <Glyph name="undo" />
                  </button>
                </li>
              )
            )
          })}
        </ul>
      </section>
    </div>
  )
}

function Problem({ problem, retry }: { problem: Problem; retry: () => void }) {
  const { m } = useI18n()
  const text: Record<Problem, [string, ReactNode]> = {
    gone: [m.guest.goneTitle, m.guest.gone],
    offline: [m.start.offlineTitle, m.guest.offline],
    busy: [m.start.failedTitle, m.auth.errors['rate-limited']],
    failed: [m.start.failedTitle, m.auth.errors.generic],
  }
  return (
    <main className="auth">
      <div className="auth-card stack" role="alert">
        <PageHeading title={text[problem][0]} />
        <p>{text[problem][1]}</p>
        {problem !== 'gone' && (
          <button type="button" className="btn primary" onClick={retry}>
            {m.start.reload}
          </button>
        )}
      </div>
    </main>
  )
}
