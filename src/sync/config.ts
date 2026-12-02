/**
 * Settings from the VITE_* build variables. Nothing here imports Firebase, so the main bundle can
 * check them while the Firebase SDK loads separately (see firebase.ts and cloudSync.ts).
 *
 * Every value here is public: it ends up in the browser. Who may read or change a deck is decided
 * by firestore.rules.
 */

const env = (name: string): string | undefined => (import.meta.env[name] as string | undefined)?.trim() || undefined

/** The app's name, shown in the page title, on the home screen and in exported file names. */
export const APP_NAME = env('VITE_APP_NAME') ?? 'Decks'

/** True to use the local Firebase emulators (npm run emulators) instead of a real project. */
export const USE_EMULATORS = env('VITE_USE_EMULATORS') === 'true'

export interface FirebaseWebConfig {
  apiKey: string
  authDomain?: string
  projectId: string
  appId: string
}

/** The VITE_FIREBASE_* settings, or null when they are missing and the deck is view-only. */
export function readFirebaseConfig(): FirebaseWebConfig | null {
  const apiKey = env('VITE_FIREBASE_API_KEY')
  const projectId = env('VITE_FIREBASE_PROJECT_ID')
  const appId = env('VITE_FIREBASE_APP_ID')
  if (!apiKey || !projectId || !appId) return null
  return { apiKey, authDomain: env('VITE_FIREBASE_AUTH_DOMAIN'), projectId, appId }
}

/** The reCAPTCHA Enterprise site key for App Check. Site keys are public by design. */
export function appCheckSiteKey(): string | null {
  return env('VITE_APPCHECK_SITE_KEY') ?? null
}

export function isCloudConfigured(): boolean {
  return readFirebaseConfig() !== null
}
