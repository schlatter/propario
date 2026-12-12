/**
 * The start page's duel, to play: four sideboards in a boxing ring, two semifinals and a final,
 * by price, width and depth. Only drawn from invented products, nothing is kept. The pick buttons
 * are the way in; the fighters themselves can be pressed too, by pointer.
 */
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { asset } from '../site'
import { Confetti } from '../ui/Confetti'

/** The demo's sideboards: the same names and measures as in the story above. */
const BOXERS = {
  arvika: { name: 'Nordhaus Arvika', short: 'Arvika', price: 329, width: 160, depth: 42 },
  kanto: { name: 'Fjell Kanto', short: 'Kanto', price: 149, width: 150, depth: 40 },
  linea: { name: 'Studio Verde Linea', short: 'Linea', price: 249, width: 170, depth: 38 },
  bo: { name: 'Lund & Co Bo', short: 'Bo', price: 499, width: 180, depth: 45 },
}
type Boxer = keyof typeof BOXERS

/** How long a knockout plays before the next fight, as long as its animations (app.css). */
const KNOCKOUT_MS = 1500

const still = () => typeof window.matchMedia !== 'function' || window.matchMedia('(prefers-reduced-motion: reduce)').matches

const pairOf = (wins: Boxer[]): [Boxer, Boxer] => (wins.length === 0 ? ['arvika', 'kanto'] : wins.length === 1 ? ['linea', 'bo'] : [wins[0], wins[1]])

/** Cut out, without the shop's white: they stand on the canvas (scripts/demo-pictures.ts). */
const picture = (b: Boxer) => asset(`demo/sideboard-${b}-cut.svg`)

function Glove({ back = false }: { back?: boolean }) {
  return (
    <svg className={`ring-glove${back ? ' back' : ''}`} viewBox="0 0 104 84" aria-hidden="true">
      <path className="cuff" d="M4 33 28 28 32 75 9 77Z" />
      <path className="leather" d="M28 30C30 8 56 1 76 7c22 7 28 33 20 51-7 16-28 20-46 19l-18-2Z" />
      <path className="shine" d="M40 36c-5-17 12-24 24-16s9 28-5 31c-11 2-16-4-19-15Z" />
      <path className="lace" d="m12 42 13-3M14 56l13-3" />
    </svg>
  )
}

export function Ring() {
  const { m, fmt } = useI18n()
  const o = m.overview
  const [wins, setWins] = useState<Boxer[]>([])
  const [pick, setPick] = useState<0 | 1 | null>(null)
  const [seconds, setSeconds] = useState(0)
  const started = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const againRef = useRef<HTMLButtonElement>(null)
  const firstPick = useRef<HTMLButtonElement>(null)
  const restarted = useRef(false)
  useEffect(() => () => clearTimeout(timer.current), [])

  const champion = wins.length === 3 ? wins[2] : null
  const pair = pairOf(wins.slice(0, 2))

  // The buttons that had the focus are gone: it goes where the story goes on.
  useEffect(() => {
    if (champion) againRef.current?.focus({ preventScroll: true })
    else if (restarted.current) firstPick.current?.focus({ preventScroll: true })
  }, [champion])

  const choose = (side: 0 | 1) => {
    if (pick !== null) return
    // The clock runs from the first pick: scrolling past the ring is not fighting.
    started.current ||= performance.now()
    setPick(side)
    const next = [...wins, pair[side]]
    timer.current = setTimeout(
      () => {
        setWins(next)
        setPick(null)
        if (next.length === 3) setSeconds(Math.max(1, Math.round((performance.now() - started.current) / 1000)))
      },
      still() ? 0 : KNOCKOUT_MS,
    )
  }

  const again = () => {
    restarted.current = true
    started.current = 0
    setWins([])
  }

  const rows = [
    { label: o.ringRows[0], values: pair.map((b) => BOXERS[b].price), show: (v: number) => fmt.money(v), lessWins: true },
    // A width fits or not; narrower is not better.
    { label: o.ringRows[1], values: pair.map((b) => BOXERS[b].width), show: (v: number) => `${v} cm`, lessWins: false },
    { label: o.ringRows[2], values: pair.map((b) => BOXERS[b].depth), show: (v: number) => `${v} cm`, lessWins: true },
  ]

  return (
    <div className="ring">
      <p className="sr-only" aria-live="polite">
        {champion ? o.ringWon(BOXERS[champion].name) : `${o.ringRounds[wins.length]} ${BOXERS[pair[0]].name}, ${BOXERS[pair[1]].name}`}
      </p>
      {champion ? (
        <div className="ring-champion">
          <div className="ring-winner">
            <Glove />
            <img src={picture(champion)} alt="" />
            <Glove />
            <svg className="ring-belt" viewBox="0 0 400 130" aria-hidden="true">
              <path className="strap" d="M4 38q196 44 392 0v46q-196 44-392 0Z" />
              <ellipse className="plate" cx="200" cy="72" rx="72" ry="56" />
              <ellipse className="rim" cx="200" cy="72" rx="58" ry="43" />
              <text x="200" y="95" textAnchor="middle">
                1
              </text>
            </svg>
          </div>
          <div>
            <h3>{o.ringWon(BOXERS[champion].name)}</h3>
            <p>{o.ringScore(seconds)}</p>
            <button ref={againRef} type="button" className="btn big" onClick={again}>
              {o.ringAgain}
            </button>
          </div>
          {!still() && <Confetti />}
        </div>
      ) : (
        <>
          <p className="ring-round">{o.ringRounds[wins.length]}</p>
          <div className="ring-names">
            {pair.map((b, i) => (
              <div key={b} className={`side${i}`}>
                <b>{BOXERS[b].name}</b>
                {/* Strength left: empty once the other one is picked. */}
                <i className={pick !== null && pick !== i ? 'out' : undefined} aria-hidden="true" />
              </div>
            ))}
            <span aria-hidden="true">VS</span>
          </div>
          {/* A new key each round, so that both walk in again. */}
          <div key={wins.length} className={`ring-floor${pick === null ? '' : ' hit'}`}>
            <svg className="ring-ropes" viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true">
              <path className="canvas" d="M110 262H890L1060 400H-60Z" />
              <path className="rope" d="M-20 62 110 88H890L1020 62" />
              <path className="rope mid" d="M-20 140 110 146H890L1020 140" />
              <path className="rope" d="M-20 218 110 204H890L1020 218" />
              <path className="post" d="M110 58V266M890 58V266" />
            </svg>
            {pair.map((b, i) => (
              // Only for the pointer: the pick buttons below are the named way, and keep the focus.
              <div
                key={b}
                className={`ring-boxer side${i}${pick === null ? '' : pick === i ? ' hits' : ' down'}`}
                onClick={() => choose(i as 0 | 1)}
                aria-hidden="true"
              >
                <Glove back />
                <img src={picture(b)} alt="" />
                <Glove />
              </div>
            ))}
            {pick !== null && <b className={`ring-bang side${pick}`}>{o.ringKo}</b>}
          </div>
          <div className="ring-apron">
            {pair.map((b, i) => (
              <button key={i} ref={i === 0 ? firstPick : undefined} type="button" className={`btn big ring-pick side${i}`} onClick={() => choose(i as 0 | 1)}>
                {o.ringWins(BOXERS[b].short)}
              </button>
            ))}
            <table>
              <thead className="sr-only">
                <tr>
                  <th scope="col">{BOXERS[pair[0]].name}</th>
                  <td />
                  <th scope="col">{BOXERS[pair[1]].name}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ label, values: [left, right], show, lessWins }) => (
                  <tr key={label}>
                    <td className={lessWins && left < right ? 'best' : undefined}>{show(left)}</td>
                    <th scope="row">{label}</th>
                    <td className={lessWins && right < left ? 'best' : undefined}>{show(right)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
