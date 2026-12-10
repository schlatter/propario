/**
 * Dates after a purchase. The usual deadlines are suggested from the day the thing arrived – or,
 * until that is known, from the purchase date (in a shop both are the same day): 14 days to
 * return (the statutory right of withdrawal for online purchases in the EU, counted from
 * receipt) and 2 years of statutory warranty (counted from delivery). A deadline someone typed
 * stays; one that is still the suggestion moves along when the dates change. A purchase from a
 * private person (eBay, Kleinanzeigen, a flea market) usually has neither a right of return nor a
 * warranty, so neither is suggested; a manufacturer's guarantee that still runs is typed.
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
  const follow = (current: string | undefined, span: Parameters<typeof shiftDate>[1]) => {
    const suggested = !!from && current === shiftDate(from, span)
    // Bought privately, nothing is suggested. A suggestion goes on ticking: later, the same day can only have been typed.
    if (next.privateSale) return suggested && !purchase.privateSale ? '' : current
    return !current || suggested ? (to ? shiftDate(to, span) : current || '') : current
  }
  return { ...next, returnUntil: follow(purchase.returnUntil, RETURN), warrantyUntil: follow(purchase.warrantyUntil, WARRANTY) }
}

export const withPurchaseDate = (purchase: Purchase, date: string): Purchase => withDates(purchase, { ...purchase, date })

/** What has arrived is no longer only ordered. */
export const withReceivedOn = (purchase: Purchase, receivedOn: string): Purchase =>
  withDates(purchase, { ...purchase, receivedOn, status: receivedOn && purchase.status === 'ordered' ? 'purchased' : purchase.status })

export const withPrivateSale = (purchase: Purchase, privateSale: boolean): Purchase => withDates(purchase, { ...purchase, privateSale })

/** In use: bought and not retired. */
export const inUse = (p: Product) => p.purchase.status === 'purchased' && !p.purchase.retiredOn

/** Bought products whose return deadline is today or later, soonest first. */
export function openReturns(products: Product[], now = new Date()): { product: Product; until: string }[] {
  return products
    .filter((p) => p.purchase.status !== 'none' && p.purchase.returnUntil && (daysSince(p.purchase.returnUntil, now) ?? 1) <= 0)
    .map((p) => ({ product: p, until: p.purchase.returnUntil! }))
    .sort((a, b) => a.until.localeCompare(b.until))
}
