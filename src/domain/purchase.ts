/**
 * Dates after a purchase. The usual deadlines are suggested from the day the thing arrived – or,
 * until that is known, from the purchase date (in a shop both are the same day): 14 days to
 * return (the statutory right of withdrawal for online purchases in the EU, counted from
 * receipt) and 2 years of statutory warranty (counted from delivery). A deadline someone typed
 * stays; one that is still the suggestion moves along when the dates change.
 */
import type { Product, Purchase } from '../db/types'
import { daysSince, shiftDate } from './values'

const RETURN = { days: 14 }
const WARRANTY = { years: 2 }

/** The day the deadlines count from: receipt, else the purchase. */
const startOf = (p: Purchase) => p.receivedOn || p.date

function withDates(purchase: Purchase, next: Purchase): Purchase {
  const from = startOf(purchase)
  const to = startOf(next)
  const follow = (current: string | undefined, span: Parameters<typeof shiftDate>[1]) =>
    !current || (from && current === shiftDate(from, span)) ? (to ? shiftDate(to, span) : current || '') : current
  return { ...next, returnUntil: follow(purchase.returnUntil, RETURN), warrantyUntil: follow(purchase.warrantyUntil, WARRANTY) }
}

export const withPurchaseDate = (purchase: Purchase, date: string): Purchase => withDates(purchase, { ...purchase, date })

export const withReceivedOn = (purchase: Purchase, receivedOn: string): Purchase => withDates(purchase, { ...purchase, receivedOn })

/** In use: bought and not retired. */
export const inUse = (p: Product) => p.purchase.status === 'purchased' && !p.purchase.retiredOn

/** Bought products whose return deadline is today or later, soonest first. */
export function openReturns(products: Product[], now = new Date()): { product: Product; until: string }[] {
  return products
    .filter((p) => p.purchase.status !== 'none' && p.purchase.returnUntil && (daysSince(p.purchase.returnUntil, now) ?? 1) <= 0)
    .map((p) => ({ product: p, until: p.purchase.returnUntil! }))
    .sort((a, b) => a.until.localeCompare(b.until))
}
