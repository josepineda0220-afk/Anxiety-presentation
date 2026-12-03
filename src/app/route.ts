/**
 * Which screen shows, from the address bar: `/` is the home screen (My decks) and `/d/{deckId}`
 * opens a deck. `?view=<slide id>` still picks the slide a deck opens on. `/join#<deckId>.<inviteId>`
 * is a deck's guest link; the part after # never reaches a server, and the password is never in it.
 * Firebase Hosting serves index.html for every path, so these addresses work when opened directly.
 */
import { create } from 'zustand'
import { parseInviteFragment } from '../sync/inviteCode'

export type Route =
  | { name: 'home' }
  | { name: 'deck'; deckId: string; view: string | null }
  | { name: 'join'; invite: { deckId: string; inviteId: string } | null }

const DECK_PATH = /^\/d\/([A-Za-z0-9_-]{1,64})\/?$/
const JOIN_PATH = /^\/join\/?$/

export function parseRoute(path: string, search = '', hash = ''): Route {
  if (JOIN_PATH.test(path)) return { name: 'join', invite: parseInviteFragment(hash) }
  const match = DECK_PATH.exec(path)
  if (!match) return { name: 'home' }
  return { name: 'deck', deckId: match[1], view: new URLSearchParams(search).get('view') }
}

export function routePath(route: Route): string {
  if (route.name === 'deck') return `/d/${route.deckId}`
  return route.name === 'join' ? '/join' : '/'
}

/** The full link to a deck, for sharing. */
export const deckLink = (deckId: string) => `${location.origin}/d/${deckId}`

interface RouteState {
  route: Route
}

export const useRoute = create<RouteState>(() => ({
  route:
    typeof location === 'undefined' ? { name: 'home' } : parseRoute(location.pathname, location.search, location.hash),
}))

/**
 * Shows another screen and adds it to the browser's history, so Back returns. With `replace`, it
 * takes the current entry's place instead, as after a guest joins: Back doesn't lead to the join screen.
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
