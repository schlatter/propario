import type { Formula, PropertyType, PropertyValue, Ranking, Vote } from '../db/types.ts'

/** The header a guest's token travels in: never in an address, which servers and proxies log. */
export const GUEST_HEADER = 'propario-guest'

/**
 * All a guest gets to see (server/guests.ts), agreed on by server and browser. A new field here is
 * a decision about privacy: SECURITY.md lists them.
 */
export interface GuestView {
  /** The guest themselves. */
  id: string
  name: string
  /** When the link ends. */
  expiresAt: number
  comparison: string
  fields: { id: string; name: string; type: PropertyType; unit: string; formula: Formula | null }[]
  /** Those not excluded, in table order. `pictures`: ids for /api/guest/images/…, the main one first. */
  products: { id: string; brand: string; model: string; price: number | null; pictures: string[]; values: Record<string, PropertyValue> }[]
  /** Which products are in the duels, in table order: not why. */
  lineUp: string[]
  /** Their own verdicts and duel, nobody else's. */
  votes: Record<string, Vote>
  duel: Pick<Ranking, 'seeds' | 'results'> | null
}

/** What a guest saves: one verdict (null takes it back), or their duel as it stands. */
export type GuestChange = { product: string; vote: Vote | null } | { duel: Pick<Ranking, 'seeds' | 'results'> }
