import { createContext, useContext } from 'react'

/**
 * Whether the person may change what is shown here. False for somebody who may only view a
 * comparison (src/pages/Project.tsx): fields, cells and menus then show without offering a change
 * the server would refuse (server/store.ts). One's own verdict, star and ranking are not meant.
 */
export const CanEdit = createContext(true)
export const useCanEdit = () => useContext(CanEdit)
