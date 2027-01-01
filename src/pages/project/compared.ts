/**
 * The products last side by side, by comparison: back in the table they are selected again,
 * whichever way somebody left. Only in memory, and only until the table has taken them.
 */
const compared = new Map<string, string[]>()

export const keepCompared = (projectId: string, ids: string[]) => void compared.set(projectId, ids)
export const comparedIn = (projectId: string) => compared.get(projectId) ?? []
export const forgetCompared = (projectId: string) => void compared.delete(projectId)
