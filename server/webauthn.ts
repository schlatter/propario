import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { tx, type DB } from './db.ts'
import { hashToken, safeEqual } from './crypto.ts'
import { guestJoined } from './guests.ts'
import { changeMember, projectRole } from './store.ts'
import { newId } from '../src/shared/ids.ts'
import {
  consumeInviteHash,
  countUsers,
  createUser,
  getPasskey,
  insertPasskey,
  inviteHashValid,
  inviteShare,
  listPasskeys,
  saveChallenge,
  sessionUser,
  takeChallenge,
  touchPasskey,
  type InviteShare,
  type User,
} from './users.ts'

/**
 * Passkey-only sign-in. Every ceremony requires user verification (biometrics or device PIN),
 * so a passkey is possession plus a second factor in one step.
 */

/** The relying party: passkeys are bound to this origin and nothing else. */
export interface RelyingParty {
  id: string
  origin: string
  name: string
}

export const relyingParty = (origin: string): RelyingParty => ({ id: new URL(origin).hostname, origin, name: 'Propario' })

/** How a visitor proves they may create an account: the setup link (first account) or an invitation. */
export interface Grant {
  setup?: string
  invite?: string
}

/**
 * - No account yet: only the holder of the one-time setup link (printed to the server log)
 *   may register, and becomes the administrator.
 * - Otherwise: only with an unused, unexpired invitation.
 */
export function registrationGrant(db: DB, setupToken: string | null, grant: Grant): { allowed: boolean; isAdmin: boolean } {
  return hashedGrantAllows(db, setupToken, hashGrant(grant))
}

/** A grant as a started registration keeps it: hashes only, so no copy of the database holds a usable token. */
const hashGrant = (grant: Grant): Grant => ({
  setup: typeof grant.setup === 'string' ? hashToken(grant.setup) : undefined,
  invite: typeof grant.invite === 'string' ? hashToken(grant.invite) : undefined,
})

function hashedGrantAllows(db: DB, setupToken: string | null, hashed: Grant): { allowed: boolean; isAdmin: boolean } {
  if (countUsers(db) === 0) {
    const allowed = !!setupToken && typeof hashed.setup === 'string' && safeEqual(hashed.setup, hashToken(setupToken))
    return { allowed, isAdmin: allowed }
  }
  return { allowed: typeof hashed.invite === 'string' && inviteHashValid(db, hashed.invite), isAdmin: false }
}

const SELECTION = { residentKey: 'required', userVerification: 'required' } as const

export async function beginRegistration(
  db: DB,
  rp: RelyingParty,
  setupToken: string | null,
  input: { name: string; grant: Grant },
): Promise<{ options: PublicKeyCredentialCreationOptionsJSON; challengeId: string } | null> {
  if (!registrationGrant(db, setupToken, input.grant).allowed) return null
  const userId = newId()
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: input.name,
    userDisplayName: input.name,
    userID: new TextEncoder().encode(userId),
    attestationType: 'none',
    authenticatorSelection: SELECTION,
  })
  const challengeId = saveChallenge(db, 'register', options.challenge, { userId, name: input.name, grant: hashGrant(input.grant) })
  return { options, challengeId }
}

export async function finishRegistration(
  db: DB,
  rp: RelyingParty,
  setupToken: string | null,
  challengeId: unknown,
  response: RegistrationResponseJSON,
): Promise<{ userId: string; recoveryKey: string; isAdmin: boolean; joined: InviteShare | null } | null> {
  const pending = takeChallenge(db, challengeId, 'register')
  if (!pending) return null
  const { userId, name, grant } = pending.payload as { userId: string; name: string; grant: Grant }
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
  }).catch(() => null)
  if (!verification?.verified) return null
  const { credential } = verification.registrationInfo
  // The grant is checked again inside the transaction: two people racing for the setup link
  // must not both become administrator, and an invitation works once.
  return tx(db, () => {
    const { allowed, isAdmin } = hashedGrantAllows(db, setupToken, grant)
    if (!allowed) return null
    if (getPasskey(db, credential.id)) return null
    if (!isAdmin && !consumeInviteHash(db, grant.invite!)) return null
    const { recoveryKey } = createUser(db, { id: userId, name, isAdmin })
    insertPasskey(db, { id: credential.id, userId, publicKey: credential.publicKey, counter: credential.counter, transports: credential.transports ?? [] })
    return { userId, recoveryKey, isAdmin, joined: isAdmin ? null : joinShared(db, grant.invite!, userId) }
  })
}

/**
 * Gives a new account the comparison its invitation takes along, if the inviter still owns it, and what
 * they said there as a guest. Call inside the account's transaction.
 */
export function joinShared(db: DB, inviteHash: string, userId: string): InviteShare | null {
  const share = inviteShare(db, inviteHash)
  if (!share || projectRole(db, share.projectId, share.createdBy) !== 'owner') return null
  changeMember(db, share.createdBy, share.projectId, userId, share.role)
  if (share.guestId) guestJoined(db, share.projectId, share.guestId, userId)
  return share
}

/** No user name is asked for: the browser offers the passkeys it holds for this site. */
export async function beginLogin(db: DB, rp: RelyingParty): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }> {
  const options = await generateAuthenticationOptions({ rpID: rp.id, userVerification: 'required' })
  return { options, challengeId: saveChallenge(db, 'login', options.challenge, {}) }
}

export async function finishLogin(db: DB, rp: RelyingParty, challengeId: unknown, response: AuthenticationResponseJSON): Promise<string | null> {
  const pending = takeChallenge(db, challengeId, 'login')
  return pending && passkeyHolder(db, rp, pending.challenge, response)
}

/** Whose passkey answered the challenge; null when the answer is not valid, or not from `only`. */
async function passkeyHolder(db: DB, rp: RelyingParty, challenge: string, response: AuthenticationResponseJSON, only?: string): Promise<string | null> {
  if (typeof response?.id !== 'string') return null
  const passkey = getPasskey(db, response.id)
  if (!passkey || (only && passkey.userId !== only)) return null
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
    credential: {
      id: passkey.id,
      publicKey: passkey.publicKey as Uint8Array<ArrayBuffer>,
      counter: passkey.counter,
      transports: passkey.transports as AuthenticatorTransport[],
    },
  }).catch(() => null)
  if (!verification?.verified) return null
  return touchPasskey(db, passkey.id, verification.authenticationInfo.newCounter) ? passkey.userId : null
}

// ---------- it is really you ----------

/**
 * A new passkey or recovery key outlives the session it was made in. So a session alone is not
 * enough: an existing passkey confirms each one, once, and nothing stays unlocked afterwards.
 * What one session begins, only that session finishes, and only while it lasts.
 */
interface Begun {
  userId: string
  /** The session's hash. */
  session: string
  /** Begun without a proof, right after signing in with the recovery key. */
  recovered?: boolean
}

function takeBegun(db: DB, id: unknown, kind: 'confirm' | 'add', user: User, token: string): { challenge: string; begun: Begun } | null {
  const pending = takeChallenge(db, id, kind)
  const begun = pending?.payload as Begun | undefined
  return pending && begun?.userId === user.id && begun.session === hashToken(token) ? { challenge: pending.challenge, begun } : null
}

/** Asked again after every wait: the person may have signed out everywhere in the meantime. */
const stillSignedIn = (db: DB, user: User, token: string): boolean => sessionUser(db, token)?.id === user.id

export async function beginConfirm(
  db: DB,
  rp: RelyingParty,
  user: User,
  token: string,
): Promise<{ options: PublicKeyCredentialRequestOptionsJSON; challengeId: string }> {
  const options = await generateAuthenticationOptions({
    rpID: rp.id,
    userVerification: 'required',
    allowCredentials: listPasskeys(db, user.id).map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransport[] })),
  })
  return { options, challengeId: saveChallenge(db, 'confirm', options.challenge, { userId: user.id, session: hashToken(token) } satisfies Begun) }
}

export async function finishConfirm(db: DB, rp: RelyingParty, user: User, token: string, proof: unknown): Promise<boolean> {
  const { challengeId, response } = (proof ?? {}) as { challengeId?: unknown; response?: AuthenticationResponseJSON }
  const pending = takeBegun(db, challengeId, 'confirm', user, token)
  if (!pending) return false
  const holder = await passkeyHolder(db, rp, pending.challenge, response as AuthenticationResponseJSON, user.id)
  return holder === user.id && stillSignedIn(db, user, token)
}

/**
 * Sessions started with the recovery key: whoever lost every passkey has none to confirm with, so
 * such a session may add one passkey without. In memory only: after a restart of the server the
 * person signs in with the (new) recovery key again.
 */
const RECOVERED_MS = 15 * 60_000
const recovered = new Map<string, number>()

export function markRecovered(token: string, now = Date.now()): void {
  for (const [hash, until] of recovered) if (until < now) recovered.delete(hash)
  recovered.set(hashToken(token), now + RECOVERED_MS)
}

export const isRecovered = (token: string, now = Date.now()): boolean => (recovered.get(hashToken(token)) ?? 0) > now

/** Another passkey for a signed-in account (a second device, or after using the recovery key). */
export async function beginAddPasskey(
  db: DB,
  rp: RelyingParty,
  user: User,
  token: string,
  withoutProof: boolean,
): Promise<{ options: PublicKeyCredentialCreationOptionsJSON; challengeId: string }> {
  const options = await generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: user.name,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: listPasskeys(db, user.id).map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransport[] })),
    authenticatorSelection: SELECTION,
  })
  return {
    options,
    challengeId: saveChallenge(db, 'add', options.challenge, { userId: user.id, session: hashToken(token), recovered: withoutProof } satisfies Begun),
  }
}

export async function finishAddPasskey(
  db: DB,
  rp: RelyingParty,
  user: User,
  token: string,
  challengeId: unknown,
  response: RegistrationResponseJSON,
): Promise<boolean> {
  const pending = takeBegun(db, challengeId, 'add', user, token)
  if (!pending) return false
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: pending.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
  }).catch(() => null)
  if (!verification?.verified) return false
  const { credential } = verification.registrationInfo
  // Nothing waits from here on, so of two finished at the same moment only one uses up the exception.
  if (!stillSignedIn(db, user, token) || getPasskey(db, credential.id)) return false
  if (pending.begun.recovered && !isRecovered(token)) return false
  insertPasskey(db, {
    id: credential.id,
    userId: user.id,
    publicKey: credential.publicKey,
    counter: credential.counter,
    transports: credential.transports ?? [],
  })
  recovered.delete(hashToken(token)) // used up only now, by the first passkey that is really made
  return true
}
