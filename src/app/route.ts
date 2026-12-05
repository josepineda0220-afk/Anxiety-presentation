/**
 * Which screen shows, from the address bar: `/` is the home screen (My decks) and `/d/{deckId}`
 * opens a deck, for anyone who has the link to edit. `?view=<slide id>` still picks the slide a deck
 * opens on. Guest links from before every link could edit, `/join#<deckId>.<inviteId>`, open their
 * deck. Firebase Hosting serves index.html for every path, so these addresses work when opened directly.
 */
import { create } from 'zustand'

export type Route = { name: 'home' } | { name: 'deck'; deckId: string; view: string | null }

const DECK_PATH = /^\/d\/([A-Za-z0-9_-]{1,64})\/?$/
const JOIN_PATH = /^\/join\/?$/
const JOIN_FRAGMENT = /^#([A-Za-z0-9_-]{1,64})\.[A-Za-z0-9_-]{1,64}$/

export function parseRoute(path: string, search = '', hash = ''): Route {
  if (JOIN_PATH.test(path)) {
    const join = JOIN_FRAGMENT.exec(hash)
    return join ? { name: 'deck', deckId: join[1], view: null } : { name: 'home' }
  }
  const match = DECK_PATH.exec(path)
  if (!match) return { name: 'home' }
  return { name: 'deck', deckId: match[1], view: new URLSearchParams(search).get('view') }
}

export function routePath(route: Route): string {
  return route.name === 'deck' ? `/d/${route.deckId}` : '/'
}

/** The full link to a deck, for sharing. */
export const deckLink = (deckId: string) => `${location.origin}/d/${deckId}`

interface RouteState {
  route: Route
}

/** The screen the address shows, with an old guest link rewritten to the deck's own address. */
function initialRoute(): Route {
  if (typeof location === 'undefined') return { name: 'home' }
  const route = parseRoute(location.pathname, location.search, location.hash)
  if (JOIN_PATH.test(location.pathname)) history.replaceState(null, '', routePath(route))
  return route
}

export const useRoute = create<RouteState>(() => ({ route: initialRoute() }))

/**
 * Shows another screen and adds it to the browser's history, so Back returns. With `replace`, it
 * takes the current entry's place instead.
 */
export function navigate(route: Route, { replace = false } = {}) {
  const path = routePath(route)
  if (replace) history.replaceState(null, '', path)
  else if (path !== location.pathname) history.pushState(null, '', path)
  useRoute.setState({ route })
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () =>
    useRoute.setState({ route: parseRoute(location.pathname, location.search, location.hash) }),
  )
}
