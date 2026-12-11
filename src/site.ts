/**
 * Where the app is served from. On an instance that is `/`; the website is built with
 * `npm run build:site` for `/propario/`: the start page and the demo – no server, no sign-in.
 */
export const BASE = import.meta.env.BASE_URL

/** A file from public/, under the app's base: asset('favicon.svg'). */
export const asset = (path: string) => BASE + path.replace(/^\//, '')

/** Built for the website (VITE_DEMO_ONLY=1): the start page and the demo are all there is. */
export const DEMO_ONLY = import.meta.env.VITE_DEMO_ONLY === '1'
