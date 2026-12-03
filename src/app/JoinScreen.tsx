import { useEffect, useState, type FormEvent } from 'react'
import { APP_NAME } from '../sync/config'
import type { JoinResult } from '../sync/invites'
import { LIMITS } from '../sync/schema'
import { useSession } from '../sync/session'
import { loadInvites } from './cloud'
import { navigate } from './route'
import './app.css'

/**
 * The same words for a wrong password and for a link that was reset or turned off: the rules
 * refuse them alike, and the screen says no more than the rules do.
 */
const MESSAGES: Record<Exclude<JoinResult, 'ok'>, string> = {
  noName: 'Enter your name, so the others know who you are.',
  invalid: 'That isn’t a password for a guest link. It has 16 letters and digits, like 7KQ4-MZ2X-9TRB-WH6F.',
  refused: 'That link or password didn’t work. Check the password, or ask the owner whether the link has changed.',
  full: 'This deck has as many guest devices as it can take. Ask the owner to remove one.',
  offline: 'You’re offline. Connect to the internet, then try again.',
  unavailable: 'Joining didn’t work. Try again in a moment.',
}

/**
 * Where a guest link opens: the guest gives their name and the password the owner sent them
 * separately. It works on any number of devices; each one joins once. The password lives only in
 * this form's state, and is cleared as soon as it is sent.
 *
 * Nothing here may call console.* (eslint enforces it), so a password can't end up in a log.
 */
export function JoinScreen({ invite }: { invite: { deckId: string; inviteId: string } | null }) {
  const auth = useSession((s) => s.auth)
  const user = useSession((s) => s.user)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    document.title = `Join a deck · ${APP_NAME}`
  }, [])

  const join = async (event: FormEvent) => {
    event.preventDefault()
    if (!invite || busy) return
    const typed = code
    setCode('')
    setBusy(true)
    setError(null)
    try {
      const result = await (await loadInvites()).joinDeck(invite.deckId, invite.inviteId, name, typed)
      if (result === 'ok') navigate({ name: 'deck', deckId: invite.deckId, view: null }, { replace: true })
      else setError(MESSAGES[result])
    } finally {
      setBusy(false)
    }
  }

  const edit = (set: (value: string) => void) => (event: { target: { value: string } }) => {
    set(event.target.value)
    if (error) setError(null)
  }

  let body
  if (!invite) {
    body = <p className="password-desc">This link is incomplete. Copy the whole link from the message.</p>
  } else if (auth === 'loading') {
    body = <p className="password-desc">Loading…</p>
  } else if (auth === 'unavailable') {
    body = <p className="password-desc">This copy of the app isn’t connected to a database.</p>
  } else if (user && !user.isGuest) {
    body = (
      <p className="password-desc">
        You’re signed in with Google as {user.email ?? user.name}. Guest links are for people without a Google account:
        ask the owner to add your address to the deck instead.
      </p>
    )
  } else {
    body = (
      <form className="join-form" onSubmit={(event) => void join(event)}>
        <p className="password-desc">
          Someone invited you to edit a deck with them. You don’t need an account. Enter your name and the password they
          sent you. You can join from other devices with the same link and password.
        </p>
        <input
          className="password-input join-name"
          name="guest-name"
          aria-label="Your name"
          placeholder="Your name"
          value={name}
          autoComplete="name"
          maxLength={LIMITS.guestNameLength}
          autoFocus
          disabled={busy}
          onChange={edit(setName)}
        />
        <div className="share-add">
          <input
            className="password-input join-code"
            type={shown ? 'text' : 'password'}
            name="guest-password"
            aria-label="Password"
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={40}
            disabled={busy}
            onChange={edit(setCode)}
          />
          <button type="button" className="password-cancel" onClick={() => setShown(!shown)}>
            {shown ? 'Hide' : 'Show'}
          </button>
        </div>
        {error && (
          <p className="password-error" role="alert">
            {error}
          </p>
        )}
        <div className="password-actions">
          <button type="submit" className="password-submit" disabled={busy || !name.trim() || !code.trim()}>
            {busy ? 'Joining…' : 'Join'}
          </button>
        </div>
      </form>
    )
  }

  return (
    <main className="deck-notice join-screen">
      <div className="password-modal">
        <h1 className="password-title">Join a deck</h1>
        <div className="deck-notice-body">{body}</div>
        <div className="password-actions">
          <button type="button" className="password-cancel" onClick={() => navigate({ name: 'home' })}>
            {APP_NAME} home
          </button>
        </div>
      </div>
    </main>
  )
}
