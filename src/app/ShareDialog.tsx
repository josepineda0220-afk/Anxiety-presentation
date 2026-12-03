import { useState, type FormEvent } from 'react'
import { Dialog } from '../deck/Dialog'
import { LIMITS, isEmail, normalizeEmail, type DeckCard, type LinkAccess } from '../sync/schema'
import { loadLibrary } from './cloud'
import { GuestInvites } from './GuestInvites'
import { deckLink } from './route'

const LINK_OPTIONS: { value: LinkAccess; label: string; hint: string }[] = [
  { value: 'none', label: 'Off', hint: 'Only you, your editors and your guests can open the deck.' },
  { value: 'view', label: 'View only', hint: 'Anyone with the link can watch the deck. Nobody needs to sign in.' },
  {
    value: 'copy',
    label: 'View and make a copy',
    hint: 'Anyone with the link can watch it, and can save their own copy to edit (they sign in for that).',
  },
]

/**
 * Who a deck is shared with: a group who edit it together (by Google account, or as guests with an
 * guest link), and what anyone with its link may do. Only the owner changes these; editors and guests
 * see them.
 */
export function ShareDialog({ card, isOwner, onClose }: { card: DeckCard; isOwner: boolean; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const link = deckLink(card.id)

  const save = async (change: Parameters<Awaited<ReturnType<typeof loadLibrary>>['updateCard']>[1]) => {
    setBusy(true)
    setError(null)
    try {
      await (await loadLibrary()).updateCard(card.id, change)
      return true
    } catch (problem) {
      setError(`That didn't save. ${problem instanceof Error ? problem.message : ''}`.trim())
      return false
    } finally {
      setBusy(false)
    }
  }

  const addEditor = async (event: FormEvent) => {
    event.preventDefault()
    const next = normalizeEmail(email)
    if (!isEmail(next)) return setError('Enter an email address, like name@gmail.com.')
    if (next === card.ownerEmail) return setError('That’s the owner’s address. Owners can always edit.')
    if (card.editorEmails.includes(next)) return setEmail('')
    if (card.editorEmails.length >= LIMITS.editors) return setError(`A deck can have up to ${LIMITS.editors} editors.`)
    if (await save({ editorEmails: [...card.editorEmails, next] })) setEmail('')
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copying didn’t work here. Select the link and copy it yourself.')
    }
  }

  return (
    <Dialog title="Share" wide onDismiss={onClose}>
      <section className="share-section">
        <h3 className="share-heading">Group: people who can edit</h3>
        <p className="password-desc">
          They sign in with Google using this address, then find the deck under “Shared with me” and edit it with you
          live.
        </p>
        <ul className="share-people">
          <li>
            <span>{card.ownerEmail || 'Owner'}</span>
            <span className="share-role">Owner</span>
          </li>
          {card.editorEmails.map((editor) => (
            <li key={editor}>
              <span>{editor}</span>
              {isOwner ? (
                <button
                  type="button"
                  className="password-cancel share-small"
                  disabled={busy}
                  onClick={() => void save({ editorEmails: card.editorEmails.filter((e) => e !== editor) })}
                >
                  Remove
                </button>
              ) : (
                <span className="share-role">Editor</span>
              )}
            </li>
          ))}
        </ul>
        {isOwner && (
          <form className="share-add" onSubmit={(event) => void addEditor(event)}>
            <input
              type="email"
              className="password-input"
              placeholder="name@gmail.com"
              aria-label="Email address to add as an editor"
              value={email}
              autoComplete="off"
              onChange={(event) => {
                setEmail(event.target.value)
                if (error) setError(null)
              }}
            />
            <button type="submit" className="password-submit" disabled={busy || !email.trim()}>
              Add
            </button>
          </form>
        )}
      </section>

      <GuestInvites card={card} isOwner={isOwner} />

      <section className="share-section">
        <h3 className="share-heading">Anyone with the link</h3>
        <div className="share-options" role="radiogroup" aria-label="Anyone with the link">
          {LINK_OPTIONS.map((option) => (
            <label key={option.value} className="share-option" data-on={card.linkAccess === option.value || undefined}>
              <input
                type="radio"
                name="link-access"
                value={option.value}
                checked={card.linkAccess === option.value}
                disabled={!isOwner || busy}
                onChange={() => void save({ linkAccess: option.value })}
              />
              <span>
                <strong>{option.label}</strong>
                <span className="history-meta">{option.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="share-add">
          <input
            className="password-input"
            readOnly
            value={link}
            aria-label="Link to this deck"
            onFocus={(e) => e.target.select()}
          />
          <button type="button" className="password-submit" onClick={() => void copyLink()}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>
        {card.linkAccess === 'none' && (
          <p className="history-meta">The link only opens for you, your editors and your guests while this is Off.</p>
        )}
      </section>

      {!isOwner && <p className="history-meta">Only the owner can change who the deck is shared with.</p>}
      {error && (
        <p className="password-error" role="alert">
          {error}
        </p>
      )}
      <div className="password-actions">
        <button type="button" className="password-submit" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  )
}
