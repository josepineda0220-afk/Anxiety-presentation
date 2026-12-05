import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app'
import { ReCaptchaEnterpriseProvider, initializeAppCheck } from 'firebase/app-check'
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
} from 'firebase/auth'
import { connectFirestoreEmulator, initializeFirestore, type Firestore } from 'firebase/firestore'
import { USE_EMULATORS, appCheckSiteKey, readFirebaseConfig } from './config'
declare global {
  // Read by App Check: `true` prints a debug token to the console; a string uses that token.
  var FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string | undefined
}

interface FirebaseHandles {
  app: FirebaseApp
  auth: Auth
  db: Firestore
}

let handles: FirebaseHandles | null | undefined

/**
 * The Firebase app, auth and database (this module is loaded on demand), or null when the
 * VITE_FIREBASE_* settings are missing.
 */
export function getFirebase(): FirebaseHandles | null {
  if (handles !== undefined) return handles
  const config = readFirebaseConfig()
  if (!config) return (handles = null)
  const app = getApps().length ? getApp() : initializeApp(config)

  // App Check comes first, so every Firestore and Auth request carries its token. The emulators
  // do not check tokens, so it stays off there.
  const siteKey = appCheckSiteKey()
  if (siteKey && !USE_EMULATORS) {
    // Local development: register the token App Check prints (or VITE_APPCHECK_DEBUG_TOKEN) in the
    // Firebase console. Production builds drop this branch entirely.
    if (import.meta.env.DEV) {
      globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN =
        (import.meta.env.VITE_APPCHECK_DEBUG_TOKEN as string | undefined)?.trim() || true
    }
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true })
  }

  // Signing in lasts until the person signs out. The popup resolver is what signInWithPopup needs.
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  })
  const db = initializeFirestore(app, {})
  if (USE_EMULATORS) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
    connectFirestoreEmulator(db, '127.0.0.1', 8080)
  }
  handles = { app, auth, db }
  return handles
}

export type SignInResult = 'ok' | 'cancelled' | 'blocked' | 'offline' | 'unavailable'

/** The signed-in person, as the app needs them. */
export interface AuthUser {
  uid: string
  /** Lower case. Null for an account without a verified email, which cannot be added as an editor. */
  email: string | null
  name: string
  photoUrl: string | null
  /**
   * An anonymous account, made when someone without a Google sign-in opens a deck's link, one per
   * device. Guests edit the decks whose links they have, and nothing else: without a verified email
   * the rules let them create nothing.
   */
  isGuest: boolean
  /** Whether a guest has told us their name yet. Google accounts always have one. */
  named: boolean
}

/** Signs in with a Google account, in a popup. */
export async function signInWithGoogle(): Promise<SignInResult> {
  const firebase = getFirebase()
  if (!firebase) return 'unavailable'
  try {
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    await signInWithPopup(firebase.auth, provider)
    return 'ok'
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'cancelled'
    if (code === 'auth/popup-blocked') return 'blocked'
    if (code === 'auth/network-request-failed') return 'offline'
    console.warn('Sign-in failed:', code || error)
    return 'unavailable'
  }
}

/**
 * Signs in as a guest: an anonymous account, kept on this device like any sign-in, which can open
 * and edit any deck whose link it has (see firestore.rules).
 */
export async function signInAsGuest(): Promise<SignInResult> {
  const firebase = getFirebase()
  if (!firebase) return 'unavailable'
  if (firebase.auth.currentUser?.isAnonymous) return 'ok'
  try {
    await signInAnonymously(firebase.auth)
    return 'ok'
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    if (code === 'auth/network-request-failed') return 'offline'
    return 'unavailable'
  }
}

/** Keeps the name a guest gives on their anonymous account, for every deck they open on this device. */
export async function setGuestName(name: string): Promise<void> {
  const user = getFirebase()?.auth.currentUser
  if (!user?.isAnonymous) throw new Error('Only a guest picks their own name.')
  await updateProfile(user, { displayName: name })
}

export async function signOutUser(): Promise<void> {
  const firebase = getFirebase()
  if (firebase?.auth.currentUser) await signOut(firebase.auth)
}

/** Calls back with the signed-in person, or null, now and on every change. */
export function watchUser(onChange: (user: AuthUser | null) => void): () => void {
  const firebase = getFirebase()
  if (!firebase) {
    onChange(null)
    return () => {}
  }
  return onAuthStateChanged(firebase.auth, (user) =>
    onChange(
      user && {
        uid: user.uid,
        email: user.email && user.emailVerified ? user.email.toLowerCase() : null,
        name: user.isAnonymous ? user.displayName || 'Guest' : user.displayName || user.email || 'Signed in',
        photoUrl: user.photoURL,
        isGuest: user.isAnonymous,
        named: !user.isAnonymous || !!user.displayName,
      },
    ),
  )
}

export function currentUid(): string | null {
  return getFirebase()?.auth.currentUser?.uid ?? null
}
