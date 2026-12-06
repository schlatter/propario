import { useEffect, useState } from 'react'
import { api } from './api'
import { DEMO_USER, isDemo } from './demo'

export interface Person {
  id: string
  name: string
}

let cache: Promise<Person[]> | null = null

/** People on this instance (names for votes); fetched once per page load. */
export function useUsers(): Map<string, string> {
  const [users, setUsers] = useState<Map<string, string>>(new Map())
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
  return users
}
