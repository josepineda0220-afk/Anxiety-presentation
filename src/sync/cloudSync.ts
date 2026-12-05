/**
 * Connects the app to Firebase: who is signed in, and the open deck, kept in step with Firestore
 * through the sync engine. This module and the Firebase SDK load in their own chunk after the first
 * paint (see main.tsx).
 */
import { arrayUnion, doc, increment, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore'
import type { Section } from '../data/sections'
import { useDeck, type TextBox } from '../deck/deckStore'
import { SyncEngine, type ConflictChoice, type LocalDeck } from './engine'
import {
  currentUid,
  getFirebase,
  setGuestName,
  signInAsGuest,
  signInWithGoogle,
  signOutUser,
  watchUser,
  type AuthUser,
  type SignInResult,
} from './firebase'
import { createFirestoreTransport, type SavedVersion } from './firestoreTransport'
import {
  LIMITS,
  boxToData,
  cardFromDoc,
  cleanName,
  partKey,
  roleIn,
  sectionToData,
  snapshotToDeck,
  type DeckCard,
  type DeckSnapshot,
} from './schema'
import { useSession } from './session'
import { useSyncStatus } from './syncStatus'
import { useModel } from '../model/modelStore'

/** Same chunk as this one; a function so the module graph stays one-way. */
const loadModels = () => import('./models')

let engine: SyncEngine | null = null
let transport: ReturnType<typeof createFirestoreTransport> | null = null
/** Set while the engine writes into the store, so those changes are not saved back. */
let applying = false

function quietly(change: () => void) {
  applying = true
  try {
    change()
  } finally {
    applying = false
  }
}

/** The deck store, as the engine sees it. */
const storeDeck: LocalDeck = {
  read(kind, id) {
    const state = useDeck.getState()
    if (kind === 'section') {
      const section = state.sections.find((s) => s.id === id)
      return section ? sectionToData(section) : null
    }
    const box = state.boxes.find((b) => b.id === id)
    return box ? boxToData(box) : null
  },
  apply(kind, id, data) {
    quietly(() => useDeck.getState().applyRemotePart(kind, id, data))
  },
  replaceAll(snapshot) {
    quietly(() => useDeck.getState().replaceDeck(snapshotToDeck(snapshot)))
  },
  orderSections(order) {
    quietly(() => useDeck.getState().orderSections(order))
  },
  ids() {
    const state = useDeck.getState()
    return { sectionOrder: state.sections.map((s) => s.id), boxIds: state.boxes.map((b) => b.id) }
  },
  editingKey() {
    const id = useDeck.getState().editingId
    return id ? partKey('box', id) : null
  },
}

/** The parts that differ between two versions of the store, by identity: the store never mutates. */
function changedParts(
  before: { sections: Section[]; boxes: TextBox[] },
  after: { sections: Section[]; boxes: TextBox[] },
) {
  const keys: string[] = []
  const diff = <T extends { id: string }>(kind: 'section' | 'box', a: T[], b: T[]) => {
    if (a === b) return
    const old = new Map(a.map((item) => [item.id, item]))
    for (const item of b) {
      if (old.get(item.id) !== item) keys.push(partKey(kind, item.id))
      old.delete(item.id)
    }
    for (const id of old.keys()) keys.push(partKey(kind, id))
  }
  diff('section', before.sections, after.sections)
  diff('box', before.boxes, after.boxes)
  return keys
}

/** True when the same sections are now in another order. Adding or removing one is not a reorder. */
function reordered(before: Section[], after: Section[]) {
  if (before === after || before.length !== after.length) return false
  const ids = new Set(before.map((s) => s.id))
  return after.every((s) => ids.has(s.id)) && after.some((s, i) => s.id !== before[i].id)
}

// ---- Signing in ---------------------------------------------------------------------------------

/** Follows who is signed in, for as long as the app runs. */
export function startSession(): () => void {
  const firebase = getFirebase()
  const status = useSyncStatus.getState()
  if (!firebase) {
    status.setConfigured(false)
    useSession.setState({ auth: 'unavailable', user: null })
    return () => {}
  }
  status.setConfigured(true)

  const onOnline = () => useSyncStatus.getState().setOnline(navigator.onLine)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOnline)
  onOnline()

  const stopUser = watchUser((user) => useSession.setState({ user, auth: user ? 'signedIn' : 'signedOut' }))
  return () => {
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOnline)
    stopUser()
  }
}

export async function signIn(): Promise<SignInResult> {
  return signInWithGoogle()
}

/** Keeps the name a guest gives, and shows it at once (signing in doesn't announce a new name). */
export async function nameGuest(name: string): Promise<boolean> {
  const clean = cleanName(name)
  if (!clean) return false
  await setGuestName(clean)
  const user = useSession.getState().user
  if (user?.isGuest) useSession.setState({ user: { ...user, name: clean, named: true } })
  return true
}

/** Saves what is waiting (for a few seconds at most), then signs out. */
export async function signOut(): Promise<void> {
  await engine?.flushNow()
  await signOutUser()
}

// ---- The open deck ------------------------------------------------------------------------------

/** How often the card's "last edited" time is brought up to date while people edit. */
const EDITED_EVERY_MS = 2 * 60_000

/**
 * Puts the person on a deck's card the first time they open it by its link, so it shows in their
 * decks: a Google account by its email, a guest's device by its uid. A full list just leaves them off.
 */
function addSelfToCard(card: DeckCard, user: AuthUser) {
  const db = getFirebase()?.db
  if (!db || card.trashed || card.ownerUid === user.uid) return
  const stamp = { revision: increment(1), updatedAt: serverTimestamp(), updatedBy: user.uid }
  let change: Record<string, unknown> | null = null
  if (user.isGuest) {
    if (!card.guestUids.includes(user.uid) && card.guestUids.length < LIMITS.guests)
      change = { guestUids: arrayUnion(user.uid) }
  } else if (user.email) {
    if (!card.editorEmails.includes(user.email) && card.editorEmails.length < LIMITS.editors)
      change = { editorEmails: arrayUnion(user.email) }
  }
  if (change) updateDoc(doc(db, 'decks', card.id), { ...change, ...stamp }).catch(() => {})
}

/**
 * Opens a deck: follows its card, loads its slides and saves the changes of whoever has opened it
 * by its link. Someone who isn't signed in is signed in as a guest first. Opening it again after the
 * signed-in person changes picks up their new rights. Returns a function that closes it.
 */
export function openDeck(deckId: string): () => void {
  const firebase = getFirebase()
  useDeck.getState().resetDeck()
  if (!firebase) {
    useSession.setState({ deckId, deckStatus: 'error', card: null, deckProblem: 'This app is not connected.' })
    return () => {}
  }
  const db = firebase.db
  useSession.setState({ deckId, deckStatus: 'loading', card: null, role: 'viewer', deckProblem: null })

  let stopEngine: (() => void) | null = null
  let lastEditedTouch = 0

  /** Starts loading the slides, once the card shows this person may read them. */
  const startEngine = () => {
    if (stopEngine) return
    transport = createFirestoreTransport(db, deckId, currentUid)
    const syncEngine = new SyncEngine(transport, storeDeck, {
      onState: (state) => {
        useSyncStatus.getState().setEngine(state)
        // Keep the card's "last edited" time roughly current, for My decks.
        const savedAt = state.lastSavedAt
        if (savedAt && savedAt - lastEditedTouch > EDITED_EVERY_MS && useSession.getState().role !== 'viewer') {
          lastEditedTouch = savedAt
          const uid = currentUid()
          if (uid) {
            updateDoc(doc(db, 'decks', deckId), {
              editedAt: serverTimestamp(),
              revision: increment(1),
              updatedAt: serverTimestamp(),
              updatedBy: uid,
            }).catch(() => {})
          }
        }
      },
    })
    engine = syncEngine
    syncEngine.start()

    let previous = useDeck.getState()
    const stopStore = useDeck.subscribe((state) => {
      const before = previous
      previous = state
      if (applying) return
      // A deck always keeps at least one section, so a store with none is being emptied between
      // decks, never edited. Saving that would remove every part of this deck.
      if (state.sections.length === 0 || before.sections.length === 0) return
      const keys = changedParts(before, state)
      if (keys.length > 0) syncEngine.localChanged(keys)
      if (reordered(before.sections, state.sections)) syncEngine.sectionsReordered(state.sections.map((s) => s.id))
      if (before.editingId && before.editingId !== state.editingId)
        syncEngine.editingStopped(partKey('box', before.editingId))
    })

    stopEngine = () => {
      stopStore()
      syncEngine.stop()
      if (engine === syncEngine) {
        engine = null
        transport = null
      }
    }
  }

  /** Once per account, once the card is here and a guest has given their name. */
  let added: string | null = null
  const addSelf = () => {
    const { card, user } = useSession.getState()
    if (!card || !user || added === user.uid || (user.isGuest && !user.named)) return
    added = user.uid
    addSelfToCard(card, user)
  }

  /** Applies the card and the signed-in person's rights to the deck. */
  const applyAccess = () => {
    const { card, user } = useSession.getState()
    if (!card) return
    addSelf()
    const role = roleIn(card, user)
    const canEdit = role !== 'viewer' && !card.trashed
    useSession.setState({ role })
    useDeck.getState().setCanEdit(canEdit)
    engine?.setWritable(canEdit)
  }

  /**
   * Stops loading and saving the slides, when the deck can no longer be read. Their listeners have
   * stopped by then, so if access comes back the slides load afresh.
   */
  const dropEngine = () => {
    if (!stopEngine) return
    stopEngine()
    stopEngine = null
    useSyncStatus.getState().setEngine(null)
    useDeck.getState().resetDeck()
  }

  // The deck's model follows its card: another model named there loads in its place.
  let followed: string | null = null
  let stopModel: () => void = () => {}
  const showModel = (model: string | null) => {
    if (model === followed) return
    stopModel()
    followed = model
    if (model) {
      void loadModels().then(({ followModel }) => {
        if (followed === model) stopModel = followModel(deckId, model)
      })
    } else {
      stopModel = () => {}
      useModel.getState().reset()
    }
  }

  let stopCard: () => void = () => {}
  const watchCard = () => {
    stopCard()
    stopCard = onSnapshot(
      doc(db, 'decks', deckId),
      (snapshot) => {
        if (snapshot.metadata.fromCache && !snapshot.exists()) return
        const card = snapshot.exists() ? cardFromDoc(deckId, snapshot.data()) : null
        if (!card) {
          showModel(null)
          dropEngine()
          useSession.setState({ deckStatus: 'missing', card: null })
          return
        }
        useSession.setState({ deckStatus: 'ready', card, deckProblem: null })
        showModel(card.model)
        startEngine()
        applyAccess()
      },
      (error) => {
        const code = (error as { code?: string }).code
        showModel(null)
        dropEngine()
        useSession.setState({
          deckStatus: code === 'permission-denied' ? 'denied' : 'error',
          card: null,
          deckProblem: code === 'permission-denied' ? null : error.message,
        })
      },
    )
  }

  // Anyone with the link may edit, but every edit needs an account to stamp it with, so someone who
  // isn't signed in becomes a guest on this device.
  let closed = false
  const signInGuest = () => {
    void signInAsGuest().then((result) => {
      if (closed || result === 'ok') return
      useSession.setState({
        deckStatus: 'error',
        deckProblem:
          result === 'offline'
            ? 'You’re offline. Connect to the internet, then try again.'
            : 'Opening the deck didn’t work. Try again in a moment.',
      })
    })
  }

  // Signing in or out changes what this person may read, so the card is followed afresh. The
  // slides keep loading if they already were.
  let uid = useSession.getState().user?.uid ?? null
  let authKnown = false
  const onAuth = (auth: string, nextUid: string | null) => {
    if (auth === 'loading') return
    if (auth === 'signedOut') {
      // Once per sign-out: the session changes for other reasons while the guest signs in.
      if (!authKnown || uid !== null) signInGuest()
      authKnown = true
      uid = null
      return
    }
    if (!authKnown || nextUid !== uid) {
      authKnown = true
      uid = nextUid
      if (useSession.getState().deckStatus !== 'ready' || !stopEngine) watchCard()
      else applyAccess()
    }
  }
  onAuth(useSession.getState().auth, uid)
  const stopAuth = useSession.subscribe((state) => {
    onAuth(state.auth, state.user?.uid ?? null)
    addSelf()
  })

  return () => {
    closed = true
    stopAuth()
    stopCard()
    showModel(null)
    if (engine) void engine.flushNow()
    stopEngine?.()
    useSyncStatus.getState().setEngine(null)
    useDeck.getState().resetDeck()
    useSession.setState({ deckId: null, deckStatus: 'idle', card: null, role: 'viewer', deckProblem: null })
  }
}

export function resolveConflict(key: string, choice: ConflictChoice) {
  engine?.resolveConflict(key, choice)
}

export async function listVersions(): Promise<SavedVersion[]> {
  if (!transport) return []
  return transport.listVersions()
}

export async function restoreVersion(snapshot: DeckSnapshot): Promise<void> {
  if (!engine) throw new Error('The deck is not connected.')
  await engine.restore(snapshot)
}

/** The open deck as the server has it, for exporting or copying. Null until it has loaded. */
export function openDeckSnapshot(): DeckSnapshot | null {
  return engine?.isReady() ? engine.confirmedSnapshot() : null
}
