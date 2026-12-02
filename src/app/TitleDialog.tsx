import { useState, type FormEvent } from 'react'
import { Dialog } from '../deck/Dialog'
import { LIMITS } from '../sync/schema'

/** Asks for a deck title, to make a new deck or rename one. */
export function TitleDialog({
  heading,
  action,
  initial = '',
  onSubmit,
  onClose,
}: {
  heading: string
  action: string
  initial?: string
  /** Resolves when done; a thrown error's message is shown. */
  onSubmit: (title: string) => Promise<void>
  onClose: () => void
}) {
  const [title, setTitle] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit(title)
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That didn’t work. Try again.')
      setBusy(false)
    }
  }

  return (
    <Dialog title={heading} onSubmit={(event) => void submit(event)} onDismiss={onClose}>
      <input
        className="password-input"
        aria-label="Deck title"
        placeholder="Deck title"
        value={title}
        maxLength={LIMITS.titleLength}
        autoFocus
        onChange={(event) => setTitle(event.target.value)}
      />
      {error && (
        <p className="password-error" role="alert">
          {error}
        </p>
      )}
      <div className="password-actions">
        <button type="button" className="password-cancel" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="password-submit" disabled={!title.trim() || busy}>
          {busy ? 'Saving…' : action}
        </button>
      </div>
    </Dialog>
  )
}
