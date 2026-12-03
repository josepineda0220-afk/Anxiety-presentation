import { useEffect, useState } from 'react'
import type { GuestInfo, GuestLinkInfo } from '../sync/invites'
import { formatInviteCode, guestLink } from '../sync/inviteCode'
import { LIMITS, type DeckCard } from '../sync/schema'
import { loadInvites } from './cloud'

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** A deck's guest link and guests, kept up to date. */
function useGuests(deckId: string) {
  const [state, setState] = useState<{ links: GuestLinkInfo[]; guests: GuestInfo[] } | null>(null)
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
 * Part of the Share dialog: people without a Google account, who join through the deck's guest
 * link with its password, giving their own name, from as many devices as they like. Only the owner
 * makes, resets or turns off the link, and removes guests; everyone else sees the list.
 *
 * The password is shown once, here, when the link is made, and dropped when the owner closes it.
 * It is never stored and can never be shown again. Nothing here may call console.* (eslint enforces it).
 */
export function GuestInvites({ card, isOwner }: { card: DeckCard; isOwner: boolean }) {
  const { state, problem: watchProblem } = useGuests(card.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<{ link: string; code: string } | null>(null)
  const [copied, setCopied] = useState<'link' | 'code' | null>(null)
  const [confirming, setConfirming] = useState<'reset' | 'off' | null>(null)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (problem) {
      setError(`That didn't work. ${problem instanceof Error ? problem.message : ''}`.trim())
    } finally {
      setBusy(false)
      setConfirming(null)
    }
  }

  const linkIds = state?.links.map((link) => link.id) ?? []
  const current = state?.links[0]
  const names = new Map(state?.guests.map((guest) => [guest.uid, guest]))
  const guests = card.guestUids.map((uid) => ({
    uid,
    name: names.get(uid)?.name || 'Guest',
    joinedAt: names.get(uid)?.joinedAt ?? 0,
  }))

  const makeLink = () => run(async () => setCreated(await (await loadInvites()).createGuestLink(card.id, linkIds)))
  const turnOff = () => run(async () => (await loadInvites()).turnOffGuestLink(card.id, linkIds))

  const copy = async (what: 'link' | 'code', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      setError('Copying didn’t work here. Select the text and copy it yourself.')
    }
  }

  const copyRow = (what: 'link' | 'code', value: string, label: string, mono = false) => (
    <div className="share-add">
      <input
        className={mono ? 'password-input invite-code' : 'password-input'}
        readOnly
        value={value}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className="password-submit" onClick={() => void copy(what, value)}>
        {copied === what ? 'Copied' : `Copy ${what === 'link' ? 'link' : 'password'}`}
      </button>
    </div>
  )

  const problem = error ?? (watchProblem && `Guests didn’t load. ${watchProblem}`)
  const problemLine = problem && (
    <p className="password-error" role="alert">
      {problem}
    </p>
  )

  if (created) {
    return (
      <section className="share-section">
        <h3 className="share-heading">Your guest link and its password</h3>
        <p className="share-warning">
          Send the link and the password separately, such as the link by email and the password by text. Write the
          password down now: it won’t be shown again. Anyone with both can join and edit, from any device, until you
          reset the link or turn it off.
        </p>
        {copyRow('link', created.link, 'Guest link')}
        {copyRow('code', formatInviteCode(created.code), 'Guest link password', true)}
        {problemLine}
        <div className="password-actions">
          <button type="button" className="password-cancel" onClick={() => setCreated(null)}>
            I’ve saved the password
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="share-section">
      <h3 className="share-heading">Guests without a Google account</h3>
      <p className="password-desc">
        They open the guest link, enter their name and its password, and edit this deck with you, from any device. They
        can’t make decks or copies.
      </p>

      {isOwner && current && (
        <>
          {copyRow('link', guestLink(card.id, current.id), 'Guest link')}
          <p className="history-meta">
            On since {day(current.createdAt)}. You were shown its password then; if it’s lost, reset the link.
          </p>
          {confirming ? (
            <div className="share-confirm">
              <p className="share-warning">
                {confirming === 'reset'
                  ? 'The current link and password stop working, and you get new ones. Guests who already joined keep their access.'
                  : 'Nobody new can join. Guests who already joined keep their access.'}
              </p>
              <div className="password-actions">
                <button type="button" className="password-cancel" disabled={busy} onClick={() => setConfirming(null)}>
                  Keep it
                </button>
                <button
                  type="button"
                  className="password-submit"
                  disabled={busy}
                  onClick={() => void (confirming === 'reset' ? makeLink() : turnOff())}
                >
                  {confirming === 'reset' ? 'Reset link' : 'Turn off'}
                </button>
              </div>
            </div>
          ) : (
            <div className="password-actions">
              <button type="button" className="password-cancel" disabled={busy} onClick={() => setConfirming('off')}>
                Turn off
              </button>
              <button type="button" className="password-cancel" disabled={busy} onClick={() => setConfirming('reset')}>
                Reset link and password
              </button>
            </div>
          )}
        </>
      )}
      {isOwner && state && !current && !card.trashed && (
        <div className="password-actions">
          <button type="button" className="password-submit" disabled={busy} onClick={() => void makeLink()}>
            Make a guest link
          </button>
        </div>
      )}
      {!isOwner && state && (
        <p className="history-meta">{current ? 'The guest link is on.' : 'The guest link is off.'}</p>
      )}

      {guests.length > 0 && (
        <ul className="share-people">
          {guests.map((guest) => (
            <li key={guest.uid}>
              <span>
                {guest.name}
                <span className="history-meta"> · guest{guest.joinedAt > 0 && `, joined ${day(guest.joinedAt)}`}</span>
              </span>
              {isOwner ? (
                <button
                  type="button"
                  className="password-cancel share-small"
                  disabled={busy}
                  onClick={() => void run(async () => (await loadInvites()).removeGuest(card.id, guest.uid))}
                >
                  Remove
                </button>
              ) : (
                <span className="share-role">Guest</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {isOwner && guests.length > 0 && current && (
        <p className="history-meta">
          A removed guest can join again while the link is on and they have the password. Reset the link to stop that.
        </p>
      )}
      {isOwner && guests.length >= LIMITS.guests && (
        <p className="history-meta">A deck can have guests on up to {LIMITS.guests} devices.</p>
      )}
      {problemLine}
    </section>
  )
}
