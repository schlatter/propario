import { useState } from 'react'

/**
 * A choice of how a page looks (its order, its view), kept for this device in the browser's
 * storage, like the theme. Only one of `allowed` is ever taken back; nothing personal is in it.
 */
export function useStored<T extends string>(key: string, allowed: readonly T[], fallback: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const v = localStorage.getItem(key) as T | null
      return v && allowed.includes(v) ? v : fallback
    } catch {
      return fallback
    }
  })
  const set = (v: T) => {
    setValue(v)
    try {
      localStorage.setItem(key, v)
    } catch {
      // Without storage the choice lasts until the page is left.
    }
  }
  return [value, set]
}
