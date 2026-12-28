import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { api } from './api'
import { DEMO_USER, isDemo } from './demo'
import { useI18n } from './i18n'
import { isGuestId } from './shared/ids.ts'
import { guestsNow, onEntriesOf, onGuests } from './sync'

export interface Person {
  id: string
  name: string
}

/** Names of the people on this instance: fetched when first needed, and again when a sync brings somebody new. */
let people = new Map<string, string>()
const listeners = new Set<() => void>()
const peopleNow = () => people
const onPeople = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
/** The last fetch; the next one waits for it. */
let fetched: Promise<void> | null = null
/** Asked for and not known here, such as from an old backup: not asked for again. */
const strangers = new Set<string>()

async function fetchPeople() {
  // The demo asks no server: its two people are Ada (the one trying it) and Grace.
  const list = isDemo()
    ? [
        { id: DEMO_USER.id, name: DEMO_USER.name },
        { id: 'grace', name: 'Grace' },
      ]
    : await api<Person[]>('/api/users')
  people = new Map(list.map((p) => [p.id, p.name]))
  for (const fn of listeners) fn()
}

/** Somebody joined while this page is open, maybe a guest who has an account now. */
async function meet(ids: string[]) {
  const unknown = () => ids.filter((id) => !people.has(id) && !strangers.has(id) && !isGuestId(id))
  if (!unknown().length) return
  await fetchPeople()
  for (const id of unknown()) strangers.add(id)
}
onEntriesOf((ids) => {
  // Unanswered, the names known stay, and the next sync with one that is missing asks again.
  if (fetched) fetched = fetched.then(() => meet(ids)).catch(() => {})
})

/** Names for verdicts and duels: people on this instance, and guests, marked as such. */
export function useUsers(): Map<string, string> {
  const { m } = useI18n()
  const users = useSyncExternalStore(onPeople, peopleNow)
  const guests = useSyncExternalStore(onGuests, guestsNow)
  useEffect(() => {
    fetched ??= fetchPeople().catch(() => {})
  }, [])
  return useMemo(() => (guests.length ? new Map([...users, ...guests.map((g) => [g.id, m.guest.named(g.name)] as const)]) : users), [users, guests, m])
}
