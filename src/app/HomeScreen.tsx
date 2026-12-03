import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence } from 'motion/react'
import { APP_NAME } from '../sync/config'
import type { DeckLists } from '../sync/library'
import type { DeckCard } from '../sync/schema'
import { useSession } from '../sync/session'
import type { SignInResult } from '../sync/firebase'
import { loadCloud, loadLibrary } from './cloud'
import { createLaunchScene, type LaunchScene as Scene } from './home/rocket'
import { LaunchScene } from './home/LaunchScene'
import { PopMenu, type PopMenuItem } from './home/PopMenu'
import { navigate } from './route'
import { ShareDialog } from './ShareDialog'
import { TitleDialog } from './TitleDialog'
import './app.css'
import './home/home.css'

/** What the file picker offers: deck files, zips renamed by a phone, and old JSON backups (see deckFile.ts). */
const DECK_FILE_ACCEPT = '.deck,.zip,.json,application/zip,application/json'

/** How long the screen takes to dim into the deck once the rocket has left it (home.css). */
const LEAVE_MS = 380

const openDeck = (deckId: string) => navigate({ name: 'deck', deckId, view: null })

/** "5 minutes ago", "yesterday", or a date. */
export function timeAgo(ms: number, now = Date.now()): string {
  if (!ms) return ''
  const minutes = Math.round((now - ms) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

/** The signed-in person's decks, kept up to date. */
function useDeckLists() {
  const user = useSession((s) => s.user)
  const [decks, setDecks] = useState<DeckLists | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!user) return
    let stop = () => {}
    let stopped = false
    void loadLibrary().then((library) => {
      if (stopped) return
      stop = library.watchDecks(
        user,
        (lists) => {
          setDecks(lists)
          setProblem(null)
        },
        (message) => setProblem(`Your decks didn’t load. ${message}`),
      )
    })
    return () => {
      stopped = true
      stop()
    }
  }, [user])
  return { decks: user ? decks : null, problem }
}

/**
 * The home screen: the rocket on its pad and the decks panel. Swiping a deck's name to the right
 * flies the rocket; swiped far enough, it launches and the deck opens.
 */
export function HomeScreen() {
  const auth = useSession((s) => s.auth)
  const [scene] = useState(createLaunchScene)
  const [collapsed, setCollapsed] = useState(false)
  const [launched, setLaunched] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const { decks, problem: listProblem } = useDeckLists()
  const flight = useRef(0)

  useEffect(() => {
    document.title = APP_NAME
    return () => clearTimeout(flight.current)
  }, [])

  // Swiped far enough: the panel steps aside while the rocket flies (or, for reduced motion, the deck
  // simply opens).
  const launch = useCallback((deckId: string) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return openDeck(deckId)
    setLaunched(true)
  }, [])
  // The upper stage has left the screen: dim into the deck.
  const gone = useCallback((deckId: string) => {
    setLeaving(true)
    flight.current = window.setTimeout(() => openDeck(deckId), LEAVE_MS)
  }, [])

  const count = decks ? [...decks.owned, ...decks.shared].filter((card) => !card.trashed).length : null
  const toggle = () => setCollapsed((was) => !was)

  return (
    <main className={leaving ? 'rocket-home leaving' : 'rocket-home'}>
      <LaunchScene scene={scene} />

      <aside
        className={['decks-panel', collapsed && 'collapsed', launched && 'launched'].filter(Boolean).join(' ')}
        aria-label="Decks menu"
      >
        <div
          className="decks-header"
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          onClick={toggle}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            toggle()
          }}
        >
          <div className="decks-title-group">
            <h1 className="decks-title">Decks</h1>
            {count !== null && (
              <span className="decks-count">
                {count} {count === 1 ? 'deck' : 'decks'}
              </span>
            )}
          </div>
          <span className="collapse-btn" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </span>
        </div>

        <div className="decks-body-wrap">
          <div className="decks-body">
            <div className="decks-body-inner">
              {auth === 'loading' && <p className="decks-hint">Loading…</p>}
              {auth === 'unavailable' && (
                <p className="decks-hint">This copy of the app isn’t connected to a database, so there are no decks.</p>
              )}
              {auth === 'signedOut' && (
                <p className="decks-intro">
                  Build presentations around an interactive 3D model. Each slide lights up the parts you’re talking
                  about, and your group edits the same deck together, live. Sign in to see your decks.
                </p>
              )}
              {auth === 'signedIn' && (
                <DeckLibrary decks={decks} listProblem={listProblem} scene={scene} onLaunch={launch} onGone={gone} />
              )}
            </div>
          </div>
        </div>
      </aside>

      <AccountChip launched={launched} />
    </main>
  )
}

const SIGN_IN_MESSAGES: Partial<Record<SignInResult, string>> = {
  blocked: 'The sign-in window was blocked. Allow pop-ups for this site, then try again.',
  offline: 'You’re offline. Connect to the internet, then try again.',
  unavailable: 'Signing in didn’t work. Try again in a moment.',
}

/** Top right (bottom right on a phone): Sign in, or who is signed in, with Sign out in its menu. */
function AccountChip({ launched }: { launched: boolean }) {
  const auth = useSession((s) => s.auth)
  const user = useSession((s) => s.user)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const className = launched ? 'account-chip launched' : 'account-chip'

  if (auth === 'signedIn' && user) {
    const name = user.name?.split(' ')[0] || user.email || 'Account'
    // A guest's account lives only on this device: once they leave, it can't be signed back into.
    return (
      <PopMenu
        className={className}
        label="Account"
        heading={
          user.isGuest
            ? 'Guest on this device. Leaving ends your access here; you’d need the guest link and password again.'
            : (user.email ?? user.name ?? undefined)
        }
        items={[
          {
            label: user.isGuest ? 'Leave' : 'Sign out',
            danger: user.isGuest,
            onSelect: () => void loadCloud().then((m) => m.signOut()),
          },
        ]}
      >
        {user.photoUrl ? (
          <img className="account-photo" src={user.photoUrl} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="account-photo account-initial" aria-hidden="true">
            {name.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="account-name">{name}</span>
      </PopMenu>
    )
  }
  if (auth !== 'signedOut') return null

  const signIn = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await (await loadCloud()).signIn()
      setError(SIGN_IN_MESSAGES[result] ?? null)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={launched ? 'account-slot launched' : 'account-slot'}>
      <button type="button" className={className} disabled={busy} onClick={() => void signIn()}>
        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
          />
          <path
            fill="#34A853"
            d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
          />
          <path
            fill="#EA4335"
            d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
          />
        </svg>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

type Dialogs = { kind: 'new' } | { kind: 'rename'; card: DeckCard } | { kind: 'share'; deckId: string } | null

function DeckLibrary({
  decks,
  listProblem,
  scene,
  onLaunch,
  onGone,
}: {
  decks: DeckLists | null
  listProblem: string | null
  scene: Scene
  onLaunch: (deckId: string) => void
  onGone: (deckId: string) => void
}) {
  const user = useSession((s) => s.user)
  // Guests edit the decks they were invited to, and make, import and copy nothing.
  const guest = !!user?.isGuest
  const [actionProblem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialogs>(null)
  const [showTrash, setShowTrash] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const problem = actionProblem ?? listProblem

  /** Runs one action at a time, showing what it is doing and any error. */
  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label)
    setNotice(null)
    setProblem(null)
    try {
      await work()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That didn’t work. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const importFile = (file: File) =>
    run('Importing…', async () => {
      await (await loadLibrary()).importDeckFile(file)
      setNotice('Imported. It’s at the top of your decks.')
    })

  const copy = (card: DeckCard, done: string) =>
    run('Copying…', async () => {
      await (await loadLibrary()).copyDeck(card.id)
      setNotice(done)
    })
  const exportDeck = (card: DeckCard) => run('Exporting…', async () => (await loadLibrary()).exportDeck(card.id))

  const all = decks ? [...decks.owned, ...decks.shared] : []
  const shareCard = dialog?.kind === 'share' ? all.find((card) => card.id === dialog.deckId) : undefined
  const owned = decks?.owned.filter((card) => !card.trashed) ?? []
  const shared = decks?.shared.filter((card) => !card.trashed) ?? []
  const trashed = decks?.owned.filter((card) => card.trashed) ?? []

  return (
    <>
      {!guest && (
        <div className="decks-actions">
          <button type="button" className="ghost-pill" disabled={!!busy} onClick={() => setDialog({ kind: 'new' })}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New deck
          </button>
          <button type="button" className="ghost-pill" disabled={!!busy} onClick={() => fileInput.current?.click()}>
            Import
          </button>
          <input
            ref={fileInput}
            type="file"
            accept={DECK_FILE_ACCEPT}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void importFile(file)
            }}
          />
        </div>
      )}

      {busy ? (
        <p className="decks-hint" role="status">
          {busy}
        </p>
      ) : (
        owned.length + shared.length > 0 && <p className="decks-hint">Swipe a deck to launch</p>
      )}
      {notice && (
        <p className="decks-notice" role="status">
          {notice}
        </p>
      )}
      {problem && (
        <p className="decks-error" role="alert">
          {problem}
        </p>
      )}

      {!decks && !problem && <p className="decks-hint">Loading your decks…</p>}
      {decks && (
        <div className="decks-scroll">
          {guest && shared.length === 0 && <p className="decks-hint">No decks here. Open a guest link to join one.</p>}
          {!guest && owned.length === 0 && (
            <p className="decks-hint">No decks yet. Make a new one, or import a .deck file.</p>
          )}
          {owned.length > 0 && (
            <ul className="deck-items">
              {owned.map((card) => (
                <DeckItem
                  key={card.id}
                  card={card}
                  meta={`Edited ${timeAgo(Math.max(card.editedAt, card.createdAt))}`}
                  scene={scene}
                  onLaunch={onLaunch}
                  onGone={onGone}
                  actions={[
                    { label: 'Rename', onSelect: () => setDialog({ kind: 'rename', card }) },
                    { label: 'Share', onSelect: () => setDialog({ kind: 'share', deckId: card.id }) },
                    { label: 'Export', disabled: !!busy, onSelect: () => void exportDeck(card) },
                    {
                      label: 'Duplicate',
                      disabled: !!busy,
                      onSelect: () => void copy(card, 'Copied. The copy is at the top of your decks.'),
                    },
                    {
                      label: 'Delete',
                      danger: true,
                      disabled: !!busy,
                      onSelect: () =>
                        void run('Moving to Trash…', async () => {
                          await (await loadLibrary()).updateCard(card.id, { trashed: true })
                          setNotice(`“${card.title}” is in the Trash. You can restore it from there.`)
                        }),
                    },
                  ]}
                />
              ))}
            </ul>
          )}

          {shared.length > 0 && (
            <section className="decks-group">
              <h2 className="decks-group-title">Shared with me</h2>
              <ul className="deck-items">
                {shared.map((card) => (
                  <DeckItem
                    key={card.id}
                    card={card}
                    meta={`${card.ownerEmail || 'Someone'} · edited ${timeAgo(Math.max(card.editedAt, card.createdAt))}`}
                    scene={scene}
                    onLaunch={onLaunch}
                    onGone={onGone}
                    actions={[
                      // Guests can only export: no sharing, and no copies (a copy is a new deck).
                      { label: 'Export', disabled: !!busy, onSelect: () => void exportDeck(card) },
                      ...(guest
                        ? []
                        : [
                            { label: 'Sharing', onSelect: () => setDialog({ kind: 'share', deckId: card.id }) },
                            {
                              label: 'Make a copy',
                              disabled: !!busy,
                              onSelect: () => void copy(card, 'Copied. Your copy is in your decks.'),
                            },
                          ]),
                    ]}
                  />
                ))}
              </ul>
            </section>
          )}

          {trashed.length > 0 && (
            <section className="decks-group">
              <button type="button" className="trash-toggle" onClick={() => setShowTrash(!showTrash)}>
                {showTrash ? '▾' : '▸'} Trash ({trashed.length})
              </button>
              {showTrash && (
                <ul className="deck-items">
                  {trashed.map((card) => (
                    <li key={card.id} className="deck-item trashed">
                      <div className="deck-swipe">
                        <span className="deck-swipe-label">
                          <span className="deck-name">{card.title}</span>
                        </span>
                        <span className="deck-meta">In the Trash</span>
                      </div>
                      <DeckMenu
                        title={card.title}
                        items={[
                          {
                            label: 'Restore',
                            disabled: !!busy,
                            onSelect: () =>
                              void run('Restoring…', async () => {
                                await (await loadLibrary()).updateCard(card.id, { trashed: false })
                              }),
                          },
                        ]}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      {/* Drawn outside the panel: its backdrop blur would otherwise hold the dialogs inside it. */}
      {createPortal(
        <AnimatePresence>
          {dialog?.kind === 'new' && (
            <TitleDialog
              key="new"
              heading="New deck"
              action="Create"
              onClose={() => setDialog(null)}
              onSubmit={async (title) => openDeck(await (await loadLibrary()).createBlankDeck(title))}
            />
          )}
          {dialog?.kind === 'rename' && (
            <TitleDialog
              key="rename"
              heading="Rename deck"
              action="Rename"
              initial={dialog.card.title}
              onClose={() => setDialog(null)}
              onSubmit={async (title) => (await loadLibrary()).updateCard(dialog.card.id, { title })}
            />
          )}
          {shareCard && (
            <ShareDialog
              key="share"
              card={shareCard}
              isOwner={shareCard.ownerUid === user?.uid}
              onClose={() => setDialog(null)}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

/**
 * One deck: its name, with no button or border, and a faint ››› that says which way to swipe.
 * Swiping the name to the right flies the rocket; Enter, or the right arrow key, does the same.
 */
function DeckItem({
  card,
  meta,
  scene,
  onLaunch,
  onGone,
  actions,
}: {
  card: DeckCard
  meta: string
  scene: Scene
  onLaunch: (deckId: string) => void
  onGone: (deckId: string) => void
  actions: PopMenuItem[]
}) {
  const swipe = useRef<HTMLDivElement>(null)
  const id = card.id
  useEffect(
    () =>
      scene.attachSwipe(
        swipe.current!,
        () => onLaunch(id),
        () => onGone(id),
      ),
    [scene, id, onLaunch, onGone],
  )

  const sharing = [
    card.editorEmails.length > 0 && `${card.editorEmails.length} editor${card.editorEmails.length === 1 ? '' : 's'}`,
    card.guestUids.length > 0 && `${card.guestUids.length} guest${card.guestUids.length === 1 ? '' : 's'}`,
    card.linkAccess === 'view' && 'link: view',
    card.linkAccess === 'copy' && 'link: view & copy',
  ].filter(Boolean)

  return (
    <li className="deck-item">
      <div
        ref={swipe}
        className="deck-swipe"
        role="slider"
        tabIndex={0}
        aria-label={`Swipe to open ${card.title}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
      >
        <span className="deck-swipe-label">
          <span className="deck-name">{card.title}</span>
          <span className="swipe-chevrons" aria-hidden="true">
            <span>›</span>
            <span>›</span>
            <span>›</span>
          </span>
        </span>
        <span className="deck-meta">
          {meta}
          {sharing.length > 0 && ` · ${sharing.join(', ')}`}
        </span>
      </div>
      <DeckMenu title={card.title} items={actions} />
    </li>
  )
}

function DeckMenu({ title, items }: { title: string; items: PopMenuItem[] }): ReactNode {
  return (
    <PopMenu className="deck-dots" label={`More for ${title}`} items={items}>
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19" cy="12" r="1.8" />
      </svg>
    </PopMenu>
  )
}
