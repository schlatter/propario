/** A short rain of confetti for a winner: only decoration, and none where motion is unwanted. */
import { useEffect, useState, type CSSProperties } from 'react'

const PIECES = 70
/** As long as the slowest piece needs to fall. */
const DURATION = 3600

export function Confetti() {
  const [pieces] = useState(() =>
    Array.from({ length: PIECES }, (_, i) => ({
      left: `${Math.random() * 100}%`,
      animationDelay: `${Math.random() * 0.6}s`,
      animationDuration: `${1.8 + Math.random() * 1.2}s`,
      '--drift': `${Math.random() * 160 - 80}px`,
      '--turn': `${Math.random() * 900 - 450}deg`,
      '--hue': `var(--confetti-${i % 5})`,
    })),
  )
  const [over, setOver] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setOver(true), DURATION)
    return () => clearTimeout(t)
  }, [])
  if (over) return null
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((style, i) => (
        <i key={i} style={style as CSSProperties} />
      ))}
    </div>
  )
}
