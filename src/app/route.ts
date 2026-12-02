/**
 * Which screen shows, from the address bar: `/` is the home screen (My decks) and `/d/{deckId}`
 * opens a deck. `?view=<slide id>` still picks the slide a deck opens on. Firebase Hosting serves
 * index.html for every path, so these addresses work when opened directly.
 */
import { create } from 'zustand'

export type Route = { name: 'home' } | { name: 'deck'; deckId: string; view: string | null }

const DECK_PATH = /^\/d\/([A-Za-z0-9_-]{1,64})\/?$/

export function parseRoute(path: string, search = ''): Route {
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

export const useRoute = create<RouteState>(() => ({
  route: typeof location === 'undefined' ? { name: 'home' } : parseRoute(location.pathname, location.search),
}))

/** Shows another screen and adds it to the browser's history, so Back returns. */
export function navigate(route: Route) {
  const path = routePath(route)
  if (path !== location.pathname) history.pushState(null, '', path)
  useRoute.setState({ route })
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () =>
    useRoute.setState({ route: parseRoute(location.pathname, location.search) }),
  )
}
