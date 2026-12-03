import { useEffect, useState, type FormEvent } from 'react'
import type { GuestInfo, InviteInfo } from '../sync/invites'
import { formatInviteCode } from '../sync/inviteCode'
import { LIMITS, type DeckCard } from '../sync/schema'
import { loadInvites } from './cloud'

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** A deck's invites and guests, kept up to date. */
function useGuests(deckId: string) {
  const [state, setState] = useState<{ invites: InviteInfo[]; guests: GuestInfo[] } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let stop = () => {}
    let stopped = false
    void loadInvites().then((invites) => {
      if (!stopped) stop = invites.watchGuests(deckId, setState, (message) => setProblem(message))
    })
    return () => {
      stopped = true
      stop()
    }
  }, [deckId])
  return { state, problem }
}

/**
 * Part of the Share dialog: people without a Google account, who edit with an invite link and a
 * one-time password. Only the owner makes invites and removes guests; everyone else sees the list.
 *
 * A new invite's password is shown once, here, and dropped when the owner closes it. It is never
 * stored and can never be shown again. Nothing here may call console.* (eslint enforces it).
 */
export function GuestInvites({ card, isOwner }: { card: DeckCard; isOwner: boolean }) {
  const { state, problem: watchProblem } = useGuests(card.id)
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ label: string; link: string; code: string } | null>(null)
  const [copied, setCopied] = useState<'link' | 'code' | null>(null)
  // When the dialog opened, to tell which invites have expired.
  const [now] = useState(Date.now)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (problem) {
      setError(`That didn't work. ${problem instanceof Error ? problem.message : ''}`.trim())
    } finally {
      setBusy(false)
    }
  }

  const invitesById = new Map(state?.invites.map((invite) => [invite.id, invite]))
  const guestByUid = new Map(state?.guests.map((guest) => [guest.uid, guest]))
  const usedInvites = new Set(state?.guests.map((guest) => guest.inviteId))
  const guests = card.guestUids.map((uid) => {
    const guest = guestByUid.get(uid)
    const invite = guest && invitesById.get(guest.inviteId)
    return { uid, inviteId: guest?.inviteId ?? null, label: invite?.label || 'Guest', joinedAt: guest?.joinedAt ?? 0 }
  })
  const pending = state?.invites.filter((invite) => !usedInvites.has(invite.id)) ?? []
  const full = card.guestUids.length >= LIMITS.guests

  const create = (event: FormEvent) => {
    event.preventDefault()
    void run(async () => {
      const name = label.trim()
      const made = await (await loadInvites()).createInvite(card.id, name)
      setCreated({ label: name, ...made })
      setLabel('')
    })
  }

  const copy = async (what: 'link' | 'code', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      setError('Copying didn’t work here. Select the text and copy it yourself.')
    }
  }

  if (created) {
    const code = formatInviteCode(created.code)
    return (
      <section className="share-section">
        <h3 className="share-heading">Invite for {created.label}</h3>
        <p className="share-warning">
          Send the link and the password separately, such as the link by email and the password by text or in person.
          This password won’t be shown again. The invite works once, within 7 days.
        </p>
        <div className="share-add">
          <input
            className="password-input"
            readOnly
            value={created.link}
            aria-label="Invite link"
            onFocus={(e) => e.target.select()}
          />
          <button type="button" className="password-submit" onClick={() => void copy('link', created.link)}>
            {copied === 'link' ? 'Copied' : 'Copy link'}
          </button>
        </div>
        <div className="share-add">
          <input
            className="password-input invite-code"
            readOnly
            value={code}
            aria-label="Invite password"
            autoComplete="off"
            spellCheck={false}
            onFocus={(e) => e.target.select()}
          />
          <button type="button" className="password-submit" onClick={() => void copy('code', code)}>
            {copied === 'code' ? 'Copied' : 'Copy password'}
          </button>
        </div>
        {error && (
          <p className="password-error" role="alert">
            {error}
          </p>
        )}
        <div className="password-actions">
          <button type="button" className="password-cancel" onClick={() => setCreated(null)}>
            I’ve sent both
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="share-section">
      <h3 className="share-heading">Guests without a Google account</h3>
      <p className="password-desc">
        They open an invite link and enter a one-time password, then edit this deck with you. They can’t make decks or
        copies.
      </p>
      {(guests.length > 0 || pending.length > 0) && (
        <ul className="share-people">
          {guests.map((guest) => (
            <li key={guest.uid}>
              <span>
                {guest.label}
                {guest.joinedAt > 0 && <span className="history-meta"> · joined {day(guest.joinedAt)}</span>}
              </span>
              {isOwner ? (
                <button
                  type="button"
                  className="password-cancel share-small"
                  disabled={busy}
                  onClick={() => void run(async () => (await loadInvites()).removeGuest(card.id, guest))}
                >
                  Remove
                </button>
              ) : (
                <span className="share-role">Guest</span>
              )}
            </li>
          ))}
          {pending.map((invite) => {
            const expired = invite.expiresAt <= now
            return (
              <li key={invite.id}>
                <span>
                  {invite.label}
                  <span className="history-meta">
                    {expired ? ' · invite expired' : ` · invited, until ${day(invite.expiresAt)}`}
                  </span>
                </span>
                {isOwner ? (
                  <button
                    type="button"
                    className="password-cancel share-small"
                    disabled={busy}
                    onClick={() => void run(async () => (await loadInvites()).cancelInvite(card.id, invite.id))}
                  >
                    {expired ? 'Clear' : 'Cancel'}
                  </button>
                ) : (
                  <span className="share-role">Invited</span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {isOwner && !card.trashed && (
        <form className="share-add" onSubmit={create}>
          <input
            className="password-input"
            placeholder="Guest’s name"
            aria-label="Name of the guest to invite"
            value={label}
            maxLength={LIMITS.guestLabelLength}
            autoComplete="off"
            onChange={(event) => {
              setLabel(event.target.value)
              if (error) setError(null)
            }}
          />
          <button type="submit" className="password-submit" disabled={busy || full || !label.trim()}>
            Create invite
          </button>
        </form>
      )}
      {isOwner && full && <p className="history-meta">A deck can have up to {LIMITS.guests} guests.</p>}
      {(error || watchProblem) && (
        <p className="password-error" role="alert">
          {error ?? `Guests didn’t load. ${watchProblem}`}
        </p>
      )}
    </section>
  )
}
