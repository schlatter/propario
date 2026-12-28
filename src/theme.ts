export type Theme = 'system' | 'light' | 'dark'
const KEY = 'pv.theme'

export function readTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY)
    if (t === 'light' || t === 'dark') return t
  } catch {
    /* storage unavailable */
  }
  return 'system'
}

/** Shows a theme without keeping it: opening the app stores nothing. */
export function showTheme(t: Theme) {
  if (t === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', t)
}

/** Shows a theme and keeps the choice for this browser. */
export function applyTheme(t: Theme) {
  showTheme(t)
  try {
    localStorage.setItem(KEY, t)
  } catch {
    /* ignore */
  }
}
