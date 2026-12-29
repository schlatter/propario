/** Ids and timestamps shared by the browser and the server (plain, erasable TypeScript). */

/** Which account a tab was opened for: the browser's session may be another person's by now (server/app.ts). */
export const ACCOUNT_HEADER = 'propario-account'

export const nowIso = () => new Date().toISOString()

/** UUID v4. Falls back to getRandomValues because randomUUID needs a secure context. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function' && globalThis.isSecureContext !== false) {
    try {
      return crypto.randomUUID()
    } catch {
      /* fall through */
    }
  }
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * A guest's id (server/guests.ts) says by itself that it is one: UUID version 8, where accounts have
 * version 4. So the line-up, a copy and an old backup can tell a guest's entries from a person's,
 * also after the guest was removed and nobody has a list of them any more.
 */
export function newGuestId(): string {
  const id = newId()
  return `${id.slice(0, 14)}8${id.slice(15)}`
}
export const isGuestId = (id: string) => UUID.test(id) && id[14] === '8'

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
