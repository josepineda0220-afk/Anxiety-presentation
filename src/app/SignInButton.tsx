import { useState } from 'react'
import type { SignInResult } from '../sync/firebase'
import { loadCloud } from './cloud'

const MESSAGES: Partial<Record<SignInResult, string>> = {
  blocked: 'The sign-in window was blocked. Allow pop-ups for this site, then try again.',
  offline: 'You’re offline. Connect to the internet, then try again.',
  unavailable: 'Signing in didn’t work. Try again in a moment.',
}

/** Signs in with Google, in a popup. */
export function SignInButton({ label = 'Sign in with Google' }: { label?: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const signIn = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await (await loadCloud()).signIn()
      setError(MESSAGES[result] ?? null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="sign-in">
      <button type="button" className="password-submit sign-in-button" disabled={busy} onClick={() => void signIn()}>
        <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.62z"
          />
          <path
            fill="#34A853"
            d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"
          />
          <path fill="#FBBC05" d="M3.97 10.72a5.41 5.41 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1z" />
          <path
            fill="#EA4335"
            d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"
          />
        </svg>
        {busy ? 'Signing in…' : label}
      </button>
      {error && (
        <span className="password-error" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}
