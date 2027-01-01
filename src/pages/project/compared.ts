/**
 * The products last side by side, by comparison: back in the table they are selected again,
 * whichever way somebody left. Only in memory, for the person who chose them, and only until the
 * table has taken them.
 */
const compared = new Map<string, string[]>()
const keyOf = (meId: string, projectId: string) => `${meId} ${projectId}`

export const keepCompared = (meId: string, projectId: string, ids: string[]) => void compared.set(keyOf(meId, projectId), ids)
export const comparedIn = (meId: string, projectId: string) => compared.get(keyOf(meId, projectId)) ?? []
export const forgetCompared = (meId: string, projectId: string) => void compared.delete(keyOf(meId, projectId))
