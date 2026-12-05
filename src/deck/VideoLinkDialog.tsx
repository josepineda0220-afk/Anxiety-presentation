import { useState, type FormEvent } from 'react'
import { AnimatePresence } from 'motion/react'
import { Dialog } from './Dialog'
import { useDeck } from './deckStore'
import { useImages } from './images'
import { parseVideoLink } from './videoLink'

const close = () => useImages.setState({ askingVideo: false })

/** Asks for a YouTube or Vimeo link and puts the video on the current slide. */
function VideoLinkDialog() {
  const [link, setLink] = useState('')
  const [error, setError] = useState<string | null>(null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const video = parseVideoLink(link)
    if (!video) {
      setError('That isn’t a YouTube or Vimeo video link. Copy the link from the video’s page or its Share button.')
      return
    }
    useDeck.getState().addVideo(video)
    close()
  }

  return (
    <Dialog title="Add a video" onSubmit={submit} onDismiss={close}>
      <p className="password-desc">
        Paste a YouTube or Vimeo link. The video plays from there, with its controls, when this slide is presented. A
        link with a start time starts there.
      </p>
      <input
        className="password-input"
        type="url"
        inputMode="url"
        aria-label="YouTube or Vimeo link"
        placeholder="https://www.youtube.com/watch?v=…"
        value={link}
        autoFocus
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          setLink(event.target.value)
          if (error) setError(null)
        }}
      />
      {error && (
        <p className="password-error" role="alert">
          {error}
        </p>
      )}
      <div className="password-actions">
        <button type="button" className="password-cancel" onClick={close}>
          Cancel
        </button>
        <button type="submit" className="password-submit" disabled={!link.trim()}>
          Add video
        </button>
      </div>
    </Dialog>
  )
}

/** The video link dialog, while it is asked for and input mode is on. */
export function VideoLinkPrompt() {
  const asking = useImages((s) => s.askingVideo)
  const inputMode = useDeck((s) => s.inputMode)
  return <AnimatePresence>{asking && inputMode && <VideoLinkDialog key="video-link" />}</AnimatePresence>
}
