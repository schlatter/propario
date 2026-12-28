/**
 * A guest's side of a link (server/guests.ts): somebody asked for their opinion on one comparison,
 * without an account. The token stands after the # of the address, which browsers send to no
 * server, and travels in a header of its own. Nothing is kept in this browser, and none of the
 * signed-in app's requests, session or cache is used.
 */
import { ApiError } from './api'
import { makeProduct, makeProject, makeProperty } from './db/factories'
import { GUEST_HEADER, type GuestChange, type GuestView } from './shared/guest-view.ts'
import { DEMO_ONLY } from './site'
import type { Comparison } from './pages/project/useProjectData'

export type { GuestChange, GuestView }

const GUEST_PATH = '/guest'
/** Whether this page was opened with a guest's link. The website has no server to ask. */
export const isGuestPage = () => !DEMO_ONLY && location.pathname === GUEST_PATH

async function ask(token: string, path = '', change?: GuestChange): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`/api/guest${path}`, {
      method: change ? 'PUT' : 'GET',
      headers: { [GUEST_HEADER]: token, ...(change && { 'Content-Type': 'application/json' }) },
      body: change && JSON.stringify(change),
      // The link is the only key: whoever is signed in here has nothing to do with it.
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new ApiError(0, 'offline')
  }
  if (res.ok) return res
  const { error } = (await res.json().catch(() => ({}))) as { error?: string }
  throw new ApiError(res.status, error ?? `http-${res.status}`)
}

/** Only this server's own answer counts, not a page that a proxy sends in its place. */
async function answer<T extends object>(res: Response, has: keyof T): Promise<T> {
  const data = (await res.json().catch(() => null)) as T | null
  if (!data || !(has in data)) throw new ApiError(502, 'no-answer')
  return data
}

export const loadGuest = async (token: string) => answer<GuestView>(await ask(token), 'lineUp')
export async function saveGuest(token: string, change: GuestChange): Promise<void> {
  await answer<{ ok: true }>(await ask(token, '', change), 'ok')
}
export const loadGuestPicture = async (token: string, id: string) => (await ask(token, `/images/${id}`)).blob()

/** What the guest sees after a change, before the server has answered. */
export function withChange(view: GuestView, change: GuestChange): GuestView {
  if ('duel' in change) return { ...view, duel: change.duel.results.length ? change.duel : null }
  const { [change.product]: _before, ...votes } = view.votes
  return { ...view, votes: change.vote ? { ...votes, [change.product]: change.vote } : votes }
}

/** The view as a comparison, so a guest swipes and duels on the same screens as everyone. */
export function asComparison(view: GuestView): Comparison {
  const project = makeProject({ name: view.comparison, rankings: view.duel ? { [view.id]: view.duel } : {} })
  return {
    project,
    properties: view.fields.map((f, order) => ({ ...makeProperty(project.id), ...f, order })),
    products: view.products.map(({ pictures, ...p }, order) => {
      const [image = '', ...images] = pictures.map((id) => `/api/images/${id}`)
      const vote = view.votes[p.id]
      return makeProduct(project.id, { ...p, order, image, images, votes: vote ? { [view.id]: vote } : {} })
    }),
    requirements: [],
  }
}
