import { useState } from 'react'
import { Dialog } from '../deck/Dialog'
import type { DeckCard } from '../sync/schema'
import { deckLink } from './route'

/**
 * A deck's link, for anyone editing it to send on. Whoever opens it can edit the deck, with a
 * Google account or without one, so the only protection is who it is sent to. Also lists who has
 * opened it so far.
 */
export function ShareDialog({ card, onClose }: { card: DeckCard; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const link = deckLink(card.id)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copying didn’t work here. Select the link and copy it yourself.')
    }
  }

  const guests = card.guestUids.length

  return (
    <Dialog title="Share" wide onDismiss={onClose}>
      <section className="share-section">
        <h3 className="share-heading">Anyone with the link can edit</h3>
        <p className="password-desc">
          They don’t need a Google account. Only send it to people you want editing this deck: it can’t be taken back,
          and anyone they pass it to can edit too.
        </p>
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
        <p className="history-meta">To stop everyone else opening it, the owner can move the deck to the Trash.</p>
      </section>

      <section className="share-section">
        <h3 className="share-heading">Opened by</h3>
        <ul className="share-people">
          <li>
            <span>{card.ownerEmail || 'Owner'}</span>
            <span className="share-role">Owner</span>
          </li>
          {card.editorEmails.map((editor) => (
            <li key={editor}>
              <span>{editor}</span>
              <span className="share-role">Google</span>
            </li>
          ))}
          {guests > 0 && (
            <li>
              <span>
                {guests} {guests === 1 ? 'device' : 'devices'} without a Google account
              </span>
              <span className="share-role">Guest</span>
            </li>
          )}
        </ul>
      </section>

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
