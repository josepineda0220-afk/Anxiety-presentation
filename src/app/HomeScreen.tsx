import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence } from 'motion/react'
import { APP_NAME } from '../sync/config'
import type { DeckLists } from '../sync/library'
import type { DeckCard } from '../sync/schema'
import { useSession } from '../sync/session'
import { loadCloud, loadLibrary } from './cloud'
import { navigate } from './route'
import { ShareDialog } from './ShareDialog'
import { SignInButton } from './SignInButton'
import { TitleDialog } from './TitleDialog'
import './app.css'

/** What the file picker offers: deck files, zips renamed by a phone, and old JSON backups (see deckFile.ts). */
const DECK_FILE_ACCEPT = '.deck,.zip,.json,application/zip,application/json'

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

/** The home screen: signing in, and the decks someone has. */
export function HomeScreen() {
  const auth = useSession((s) => s.auth)
  useEffect(() => {
    document.title = APP_NAME
  }, [])
  return (
    <div className="home">
      <div className="home-panel">
        <header className="home-header">
          <h1 className="home-title">{APP_NAME}</h1>
          {auth === 'signedIn' && <UserChip />}
        </header>
        {auth === 'loading' && <p className="password-desc">Loading…</p>}
        {auth === 'unavailable' && (
          <p className="password-desc">This copy of the app isn’t connected to a database, so there are no decks.</p>
        )}
        {auth === 'signedOut' && (
          <div className="home-intro">
            <p>
              Build presentations around an interactive 3D model. Each slide lights up the parts you’re talking about,
              and your group edits the same deck together, live.
            </p>
            <SignInButton />
          </div>
        )}
        {auth === 'signedIn' && <DeckLibrary />}
      </div>
    </div>
  )
}

function UserChip() {
  const user = useSession((s) => s.user)
  if (!user) return null
  return (
    <div className="user-chip">
      {user.photoUrl && <img src={user.photoUrl} alt="" referrerPolicy="no-referrer" />}
      <span className="user-name">{user.email ?? user.name}</span>
      <button
        type="button"
        className="password-cancel share-small"
        onClick={() => void loadCloud().then((m) => m.signOut())}
      >
        Sign out
      </button>
    </div>
  )
}

type Dialogs = { kind: 'new' } | { kind: 'rename'; card: DeckCard } | { kind: 'share'; deckId: string } | null

function DeckLibrary() {
  const user = useSession((s) => s.user)
  const [decks, setDecks] = useState<DeckLists | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialogs>(null)
  const [showTrash, setShowTrash] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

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
      const id = await (await loadLibrary()).importDeckFile(file)
      setNotice('Imported. It’s at the top of My decks.')
      return void id
    })

  const all = decks ? [...decks.owned, ...decks.shared] : []
  const shareCard = dialog?.kind === 'share' ? all.find((card) => card.id === dialog.deckId) : undefined
  const owned = decks?.owned.filter((card) => !card.trashed) ?? []
  const shared = decks?.shared.filter((card) => !card.trashed) ?? []
  const trashed = decks?.owned.filter((card) => card.trashed) ?? []

  return (
    <>
      <div className="home-actions">
        <button type="button" className="password-submit" disabled={!!busy} onClick={() => setDialog({ kind: 'new' })}>
          New deck
        </button>
        <button type="button" className="password-cancel" disabled={!!busy} onClick={() => fileInput.current?.click()}>
          Import deck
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
        {busy && (
          <span className="history-meta" role="status">
            {busy}
          </span>
        )}
      </div>
      {notice && (
        <p className="home-notice" role="status">
          {notice}
        </p>
      )}
      {problem && (
        <p className="password-error" role="alert">
          {problem}
        </p>
      )}

      {!decks && !problem && <p className="password-desc">Loading your decks…</p>}
      {decks && (
        <>
          <DeckSection title="My decks" empty="No decks yet. Make a new one, or import a .deck file.">
            {owned.map((card) => (
              <DeckRow key={card.id} card={card} meta={`Edited ${timeAgo(Math.max(card.editedAt, card.createdAt))}`}>
                <RowButton onClick={() => setDialog({ kind: 'rename', card })}>Rename</RowButton>
                <RowButton onClick={() => setDialog({ kind: 'share', deckId: card.id })}>Share</RowButton>
                <RowButton
                  disabled={!!busy}
                  onClick={() =>
                    void run('Copying…', async () => {
                      await (await loadLibrary()).copyDeck(card.id)
                      setNotice('Copied. The copy is at the top of My decks.')
                    })
                  }
                >
                  Duplicate
                </RowButton>
                <RowButton
                  disabled={!!busy}
                  onClick={() => void run('Exporting…', async () => (await loadLibrary()).exportDeck(card.id))}
                >
                  Export
                </RowButton>
                <RowButton
                  disabled={!!busy}
                  onClick={() =>
                    void run('Moving to Trash…', async () => {
                      await (await loadLibrary()).updateCard(card.id, { trashed: true })
                      setNotice(`“${card.title}” is in the Trash. You can restore it from there.`)
                    })
                  }
                >
                  Delete
                </RowButton>
              </DeckRow>
            ))}
          </DeckSection>

          {shared.length > 0 && (
            <DeckSection title="Shared with me" empty="">
              {shared.map((card) => (
                <DeckRow
                  key={card.id}
                  card={card}
                  meta={`${card.ownerEmail || 'Someone'} · edited ${timeAgo(Math.max(card.editedAt, card.createdAt))}`}
                >
                  <RowButton onClick={() => setDialog({ kind: 'share', deckId: card.id })}>Sharing</RowButton>
                  <RowButton
                    disabled={!!busy}
                    onClick={() =>
                      void run('Copying…', async () => {
                        await (await loadLibrary()).copyDeck(card.id)
                        setNotice('Copied. Your copy is in My decks.')
                      })
                    }
                  >
                    Make a copy
                  </RowButton>
                  <RowButton
                    disabled={!!busy}
                    onClick={() => void run('Exporting…', async () => (await loadLibrary()).exportDeck(card.id))}
                  >
                    Export
                  </RowButton>
                </DeckRow>
              ))}
            </DeckSection>
          )}

          {trashed.length > 0 && (
            <section className="deck-section">
              <button type="button" className="trash-toggle" onClick={() => setShowTrash(!showTrash)}>
                {showTrash ? '▾' : '▸'} Trash ({trashed.length})
              </button>
              {showTrash && (
                <ul className="deck-list">
                  {trashed.map((card) => (
                    <DeckRow key={card.id} card={card} meta="In the Trash" openable={false}>
                      <RowButton
                        disabled={!!busy}
                        onClick={() =>
                          void run('Restoring…', async () => {
                            await (await loadLibrary()).updateCard(card.id, { trashed: false })
                          })
                        }
                      >
                        Restore
                      </RowButton>
                    </DeckRow>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}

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
      </AnimatePresence>
    </>
  )
}

function DeckSection({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section className="deck-section">
      <h2 className="deck-section-title">{title}</h2>
      {children.length === 0 ? <p className="password-desc">{empty}</p> : <ul className="deck-list">{children}</ul>}
    </section>
  )
}

function DeckRow({
  card,
  meta,
  openable = true,
  children,
}: {
  card: DeckCard
  meta: string
  openable?: boolean
  children: ReactNode
}) {
  const sharing = [
    card.editorEmails.length > 0 && `${card.editorEmails.length} editor${card.editorEmails.length === 1 ? '' : 's'}`,
    card.linkAccess === 'view' && 'link: view',
    card.linkAccess === 'copy' && 'link: view & copy',
  ].filter(Boolean)
  return (
    <li className="deck-row">
      <div className="deck-row-main">
        {openable ? (
          <a
            className="deck-row-title"
            href={`/d/${card.id}`}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return
              event.preventDefault()
              openDeck(card.id)
            }}
          >
            {card.title}
          </a>
        ) : (
          <span className="deck-row-title">{card.title}</span>
        )}
        <span className="history-meta">
          {meta}
          {sharing.length > 0 && ` · ${sharing.join(', ')}`}
        </span>
      </div>
      <div className="deck-row-actions">{children}</div>
    </li>
  )
}

function RowButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="row-button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  )
}
