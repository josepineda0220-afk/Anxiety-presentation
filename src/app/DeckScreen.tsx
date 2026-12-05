import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence } from 'motion/react'
import { useDeck } from '../deck/deckStore'
import { InputControls } from '../deck/InputControls'
import { isTyping } from '../deck/keys'
import { goToSection, goToSlide, stepSlide } from '../deck/slides'
import { SnowCover } from '../deck/SnowCover'
import { TextLayer } from '../deck/TextLayer'
import { usePointerActive } from '../deck/usePointerActive'
import { VideoLinkPrompt } from '../deck/VideoLinkDialog'
import { APP_NAME } from '../sync/config'
import { useSession } from '../sync/session'
import { useSyncStatus } from '../sync/syncStatus'
import { loadCloud, loadLibrary } from './cloud'
import { GuestNameDialog } from './GuestNameDialog'
import { navigate } from './route'
import { OnlineNow } from './OnlineNow'
import { ShareDialog } from './ShareDialog'
import './app.css'

/** One deck, presented and edited by everyone who has its link. */
export function DeckScreen({ deckId, view }: { deckId: string; view: string | null }) {
  useEffect(() => {
    let close = () => {}
    let stopped = false
    void loadCloud().then((cloud) => {
      if (!stopped) close = cloud.openDeck(deckId)
    })
    return () => {
      stopped = true
      close()
    }
  }, [deckId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // A key pressed in a text box is text, not a slide change.
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return
      // PageDown and PageUp are what presentation clickers send.
      if (event.key === 'ArrowRight' || event.key === 'PageDown') stepSlide(1)
      else if (event.key === 'ArrowLeft' || event.key === 'PageUp') stepSlide(-1)
      // Space presses a focused button, so it only moves on when there isn't one.
      else if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) stepSlide(1)
      else if (/^[1-9]$/.test(event.key)) goToSection(Number(event.key))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Once the slides have loaded, a link with ?view= opens on that slide.
  const ready = useSyncStatus((s) => s.engine?.phase === 'ready')
  useEffect(() => {
    if (ready && view) goToSlide(view)
  }, [ready, view])

  const title = useSession((s) => s.card?.title)
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME
  }, [title])

  return (
    <>
      <TextLayer />
      <InputControls />
      <SnowCover />
      <DeckBar />
      <OnlineNow />
      <DeckNotice />
      <AskGuestName />
      <VideoLinkPrompt />
    </>
  )
}

/** A guest who hasn't said what to call them is asked, once the deck has opened. */
function AskGuestName() {
  const unnamed = useSession((s) => !!s.user?.isGuest && !s.user.named)
  const open = useSession((s) => s.deckStatus === 'ready' && !s.card?.trashed)
  return <AnimatePresence>{unnamed && open && <GuestNameDialog key="guest-name" />}</AnimatePresence>
}

/** Top right: back to the decks, the deck's title, and sharing, copying and exporting it. */
function DeckBar() {
  const active = usePointerActive(2500)
  const inputMode = useDeck((s) => s.inputMode)
  const card = useSession((s) => s.card)
  const role = useSession((s) => s.role)
  const signedIn = useSession((s) => s.auth === 'signedIn')
  const ready = useSyncStatus((s) => s.engine?.phase === 'ready')
  const [sharing, setSharing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  // Everyone with the link edits, shares the link on and exports. A copy is a new deck, which
  // guests can't make.
  const member = role !== 'viewer'
  const guest = useSession((s) => !!s.user?.isGuest)
  const mayExport = member
  const mayCopy = member && !guest
  const mayShare = member

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That didn’t work. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const makeCopy = () =>
    run('Copying…', async () => {
      if (!signedIn) {
        const result = await (await loadCloud()).signIn()
        if (result !== 'ok') return
      }
      const id = await (await loadLibrary()).copyDeck(card!.id)
      navigate({ name: 'deck', deckId: id, view: null })
    })

  return (
    <div className="deck-bar" data-active={active || inputMode || !!busy || !!problem || undefined}>
      <button type="button" className="deck-bar-button" onClick={() => navigate({ name: 'home' })} title="My decks">
        ← Decks
      </button>
      {card && <span className="deck-bar-title">{card.title}</span>}
      {card && mayShare && (
        <button type="button" className="deck-bar-button" onClick={() => setSharing(true)}>
          Share
        </button>
      )}
      {card && mayCopy && ready && (
        <button type="button" className="deck-bar-button" disabled={!!busy} onClick={() => void makeCopy()}>
          Make a copy
        </button>
      )}
      {card && mayExport && ready && (
        <button
          type="button"
          className="deck-bar-button"
          disabled={!!busy}
          onClick={() => void run('Exporting…', async () => (await loadLibrary()).exportDeck(card.id))}
        >
          Export
        </button>
      )}
      {busy && <span className="history-meta">{busy}</span>}
      {problem && (
        <span className="password-error" role="alert">
          {problem}
        </span>
      )}
      <AnimatePresence>
        {sharing && card && <ShareDialog key="share" card={card} onClose={() => setSharing(false)} />}
      </AnimatePresence>
    </div>
  )
}

/** Shown in place of the slides while they load, or when the deck can't be opened. */
function DeckNotice() {
  const status = useSession((s) => s.deckStatus)
  const problem = useSession((s) => s.deckProblem)
  const trashed = useSession((s) => s.card?.trashed)
  const phase = useSyncStatus((s) => s.engine?.phase)
  const engineProblem = useSyncStatus((s) => s.engine?.problem)

  let body: ReactNode = null
  if (status === 'missing') {
    body = <Notice title="This deck isn’t here">It may have been moved to the Trash, or the link is wrong.</Notice>
  } else if (status === 'denied') {
    // A deck in the Trash and a wrong link look the same from outside, on purpose.
    body = (
      <Notice title="Can’t open this deck">
        It may have been moved to the Trash, or the link is wrong. Ask whoever sent it for the link again.
      </Notice>
    )
  } else if (status === 'error') {
    body = <Notice title="This deck didn’t open">{problem ?? 'Try again in a moment.'}</Notice>
  } else if (status === 'ready' && phase === 'missing') {
    body = (
      <Notice title="This deck has no slides">
        It didn’t finish saving when it was made. Move it to the Trash and make or import it again.
      </Notice>
    )
  } else if (status === 'ready' && trashed) {
    body = null
  } else if (status === 'loading' || (status === 'ready' && phase !== 'ready')) {
    body = engineProblem ? (
      <Notice title="Loading the deck">{engineProblem}</Notice>
    ) : (
      <p className="deck-loading" role="status">
        Loading…
      </p>
    )
  }
  return body
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="deck-notice" role="status">
      <div className="password-modal">
        <h2 className="password-title">{title}</h2>
        <div className="password-desc deck-notice-body">{children}</div>
        <div className="password-actions">
          <button type="button" className="password-cancel" onClick={() => navigate({ name: 'home' })}>
            My decks
          </button>
        </div>
      </div>
    </div>
  )
}
