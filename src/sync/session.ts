/**
 * Who is signed in, and the deck that is open: what it is and what the signed-in person may do
 * with it. No Firebase imports, so the main bundle can read it while Firebase loads (cloudSync.ts
 * fills it in).
 */
import { create } from 'zustand'
import type { AuthUser } from './firebase'
import type { DeckCard } from './schema'

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn' | 'unavailable'

/**
 * - loading: waiting for the deck's card
 * - ready: the card is here (the slides may still be loading; see syncStatus)
 * - missing: no deck has this id
 * - denied: the deck is private and the person is not its owner, an editor or a guest, or is signed out
 */
export type DeckStatus = 'idle' | 'loading' | 'ready' | 'missing' | 'denied' | 'error'

export type DeckRole = 'owner' | 'editor' | 'guest' | 'viewer'

interface SessionState {
  auth: AuthStatus
  user: AuthUser | null
  deckId: string | null
  deckStatus: DeckStatus
  card: DeckCard | null
  role: DeckRole
  deckProblem: string | null
}

export const useSession = create<SessionState>(() => ({
  auth: 'loading',
  user: null,
  deckId: null,
  deckStatus: 'idle',
  card: null,
  role: 'viewer',
  deckProblem: null,
}))
