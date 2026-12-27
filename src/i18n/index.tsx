import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { decimalOf, type Decimal } from '../domain/values'
import { type Messages } from './en'
import { initialLocale, LOCALES, STORAGE_KEY, type Locale } from './active'

export { LOCALES, type Locale }
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', de: 'Deutsch' }

interface I18n {
  locale: Locale
  setLocale: (l: Locale) => void
  m: Messages
  fmt: Formatters
}

export interface Formatters {
  money: (n: number | null | undefined) => string
  /** A price as typed into a field: the language's decimal sign, no thousands separator, no €. */
  amount: (n: number | null | undefined) => string
  number: (n: number) => string
  /** The language's decimal sign, for reading and writing what is typed (src/domain/values.ts). */
  decimal: Decimal
  date: (iso: string) => string
  dateTime: (iso: string) => string
  relative: (iso: string) => string
  bytes: (n: number) => string
}

export function makeFormatters(tag: string): Formatters {
  // Cents always as two digits ("1.279,90 €", never "1.279,9 €"); whole euros without them.
  const cents = { minimumFractionDigits: 2, maximumFractionDigits: 2, trailingZeroDisplay: 'stripIfInteger' } as const
  const money = new Intl.NumberFormat(tag, { style: 'currency', currency: 'EUR', ...cents })
  const amount = new Intl.NumberFormat(tag, { useGrouping: false, ...cents })
  const num = new Intl.NumberFormat(tag, { maximumFractionDigits: 3 })
  const small = new Intl.NumberFormat(tag, { maximumSignificantDigits: 3 })
  const date = new Intl.DateTimeFormat(tag, { day: '2-digit', month: '2-digit', year: 'numeric' })
  const dateTime = new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeStyle: 'short' })
  const rel = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' })
  return {
    money: (n) => (n === null || n === undefined ? '' : money.format(n)),
    amount: (n) => (n === null || n === undefined ? '' : amount.format(n)),
    // Below 1 the digits that count, so 0.0046 is not shown as 0.005 while a rule checks 0.0046.
    number: (n) => (n !== 0 && Math.abs(n) < 1 ? small : num).format(n),
    decimal: decimalOf(tag),
    date: (iso) => {
      const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00`) : new Date(iso)
      return isNaN(d.getTime()) ? iso : date.format(d)
    },
    dateTime: (iso) => {
      const d = new Date(iso)
      return isNaN(d.getTime()) ? iso : dateTime.format(d)
    },
    relative: (iso) => {
      const diff = (new Date(iso).getTime() - Date.now()) / 1000
      if (isNaN(diff)) return iso
      const abs = Math.abs(diff)
      if (abs < 60) return rel.format(Math.round(diff), 'second')
      if (abs < 3600) return rel.format(Math.round(diff / 60), 'minute')
      if (abs < 86400) return rel.format(Math.round(diff / 3600), 'hour')
      if (abs < 86400 * 30) return rel.format(Math.round(diff / 86400), 'day')
      return date.format(new Date(iso))
    },
    bytes: (n) => {
      const units = ['B', 'KB', 'MB', 'GB']
      let i = 0
      while (n >= 1024 && i < units.length - 1) {
        n /= 1024
        i++
      }
      return `${num.format(Math.round(n * 10) / 10)} ${units[i]}`
    },
  }
}

const Ctx = createContext<I18n | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initialLocale)
  const value = useMemo<I18n>(() => {
    const m = LOCALES[locale]
    return {
      locale,
      m,
      fmt: makeFormatters(m.locale),
      setLocale: (l) => {
        setLocaleState(l)
        try {
          localStorage.setItem(STORAGE_KEY, l)
        } catch {
          /* ignore */
        }
      },
    }
  }, [locale])
  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useI18n(): I18n {
  const v = useContext(Ctx)
  if (!v) throw new Error('useI18n outside I18nProvider')
  return v
}
