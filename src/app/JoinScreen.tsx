import { useEffect, useState, type FormEvent } from 'react'
import { APP_NAME } from '../sync/config'
import type { RedeemResult } from '../sync/invites'
import { useSession } from '../sync/session'
import { loadInvites } from './cloud'
import { navigate } from './route'
import './app.css'

/**
 * The same words for a wrong password and for an invite that was used, cancelled or has expired:
 * the rules refuse them all alike, and the screen says no more than the rules do.
 */
const MESSAGES: Record<Exclude<RedeemResult, 'ok'>, string> = {
  invalid: 'That isn’t a password from an invite. It has 16 letters and digits, like 7KQ4-MZ2X-9TRB-WH6F.',
  refused:
    'That invite or password didn’t work. It may have expired or already been used. Ask the owner for a new one.',
  offline: 'You’re offline. Connect to the internet, then try again.',
  unavailable: 'Joining didn’t work. Try again in a moment.',
}

/**
 * Where a guest invite link opens: the guest enters the password the owner sent them separately.
 * The password lives only in this form's state, and is cleared as soon as it is sent.
 *
 * Nothing here may call console.* (eslint enforces it), so a password can't end up in a log.
 */
export function JoinScreen({ invite }: { invite: { deckId: string; inviteId: string } | null }) {
  const auth = useSession((s) => s.auth)
  const user = useSession((s) => s.user)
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
      const result = await (await loadInvites()).redeemInvite(invite.deckId, invite.inviteId, typed)
      if (result === 'ok') navigate({ name: 'deck', deckId: invite.deckId, view: null }, { replace: true })
      else setError(MESSAGES[result])
    } finally {
      setBusy(false)
    }
  }

  let body
  if (!invite) {
    body = <p className="password-desc">This invite link is incomplete. Copy the whole link from the message.</p>
  } else if (auth === 'loading') {
    body = <p className="password-desc">Loading…</p>
  } else if (auth === 'unavailable') {
    body = <p className="password-desc">This copy of the app isn’t connected to a database.</p>
  } else if (user && !user.isGuest) {
    body = (
      <p className="password-desc">
        You’re signed in with Google as {user.email ?? user.name}. Invites are for people without a Google account: ask
        the owner to add your address to the deck instead.
      </p>
    )
  } else {
    body = (
      <form className="join-form" onSubmit={(event) => void join(event)}>
        <p className="password-desc">
          Someone invited you to edit a deck with them. Enter the password they sent you. You don’t need an account, and
          it works on this device only.
        </p>
        <div className="share-add">
          <input
            className="password-input join-code"
            type={shown ? 'text' : 'password'}
            name="invite-code"
            aria-label="Invite password"
            placeholder="XXXX-XXXX-XXXX-XXXX"
            value={code}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            maxLength={40}
            autoFocus
            disabled={busy}
            onChange={(event) => {
              setCode(event.target.value)
              if (error) setError(null)
            }}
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
          <button type="submit" className="password-submit" disabled={busy || !code.trim()}>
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
