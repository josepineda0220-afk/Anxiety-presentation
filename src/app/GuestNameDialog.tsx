import { useState, type FormEvent } from 'react'
import { Dialog } from '../deck/Dialog'
import { LIMITS } from '../sync/schema'
import { loadCloud } from './cloud'
import { SignInButton } from './SignInButton'

/**
 * Asked once on each device of someone who opened a deck's link without signing in: the name the
 * others editing see them by. Signing in with Google instead edits as that account.
 */
export function GuestNameDialog() {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      if (!(await (await loadCloud()).nameGuest(name))) setError('Enter your name, so the others know who you are.')
    } catch {
      setError('That didn’t save. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title="What’s your name?" onSubmit={(event) => void submit(event)} onDismiss={() => {}}>
      <p className="password-desc">
        Anyone with this deck’s link can edit it with you. Others see you by this name. You don’t need an account.
      </p>
      <input
        className="password-input"
        name="guest-name"
        aria-label="Your name"
        placeholder="Your name"
        value={name}
        autoComplete="name"
        maxLength={LIMITS.guestNameLength}
        autoFocus
        disabled={busy}
        onChange={(event) => {
          setName(event.target.value)
          if (error) setError(null)
        }}
      />
      {error && (
        <p className="password-error" role="alert">
          {error}
        </p>
      )}
      <div className="password-actions guest-name-actions">
        <SignInButton label="Use Google instead" />
        <button type="submit" className="password-submit" disabled={busy || !name.trim()}>
          {busy ? 'Saving…' : 'Continue'}
        </button>
      </div>
    </Dialog>
  )
}
