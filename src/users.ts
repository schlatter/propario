import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { api } from './api'
import { DEMO_USER, isDemo } from './demo'
import { useI18n } from './i18n'
import { guestsNow, onGuests } from './sync'

export interface Person {
  id: string
  name: string
}

let cache: Promise<Person[]> | null = null

/** Names for verdicts and duels: people on this instance, fetched once per page load, and guests, marked as such. */
export function useUsers(): Map<string, string> {
  const { m } = useI18n()
  const [users, setUsers] = useState<Map<string, string>>(new Map())
  const guests = useSyncExternalStore(onGuests, guestsNow)
  useEffect(() => {
    // The demo asks no server: its two people are Ada (the one trying it) and Grace.
    cache ??= isDemo()
      ? Promise.resolve([
          { id: DEMO_USER.id, name: DEMO_USER.name },
          { id: 'grace', name: 'Grace' },
        ])
      : api<Person[]>('/api/users').catch(() => [])
    void cache.then((list) => setUsers(new Map(list.map((u) => [u.id, u.name]))))
  }, [])
  return useMemo(() => (guests.length ? new Map([...users, ...guests.map((g) => [g.id, m.guest.named(g.name)] as const)]) : users), [users, guests, m])
}
