/**
 * The decks a person has: listing them, making new ones (blank, imported, or copied), and changing a
 * deck's card (title, sharing, trash). Loads with the Firebase chunk, on demand.
 */
import {
  collection,
  doc,
  getDoc,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { blankDeck } from '../data/sections'
import { APP_NAME } from './config'
import { decodeDeckFile, deckFileName, downloadFile, encodeDeckFile, type DeckFileContent } from './deckFile'
import { getFirebase, type AuthUser } from './firebase'
import { BATCH_LIMIT, collectionFor, guarded, indexPath, readIndex } from './firestoreTransport'
import { readImages, saveImages } from './images'
import { copyModel, readModelForExport, saveModelRecord, uploadModel } from './models'
import {
  BRAIN_RECORD_ID,
  DEFAULT_MODEL,
  LIMITS,
  MODEL_PATTERN,
  SCHEMA_VERSION,
  boxFromDoc,
  cardFromDoc,
  cleanTitle,
  deckToSnapshot,
  hasContent,
  imageIdsOf,
  isEmail,
  newId,
  normalizeEmail,
  partDocument,
  sectionFromDoc,
  snapshotProblem,
  type CardChange,
  type DeckCard,
  type DeckSnapshot,
  type PartData,
  type PartKind,
} from './schema'

function connection(): { db: Firestore; uid: string; email: string } {
  const firebase = getFirebase()
  const user = firebase?.auth.currentUser
  if (!firebase || !user) throw new Error('Sign in first.')
  return { db: firebase.db, uid: user.uid, email: normalizeEmail(user.email ?? '') }
}

/** A deck id nobody can guess, since anyone who has a shared deck's link can open it. */
export const newDeckId = newId

const byNewest = (a: DeckCard, b: DeckCard) => Math.max(b.editedAt, b.createdAt) - Math.max(a.editedAt, a.createdAt)

export interface DeckLists {
  owned: DeckCard[]
  shared: DeckCard[]
}

/**
 * Follows the decks this person owns and the ones others share with them to edit. A guest owns
 * none, and has only the decks they joined with a guest link.
 */
export function watchDecks(
  user: AuthUser,
  onDecks: (decks: DeckLists) => void,
  onError: (message: string) => void,
): () => void {
  const firebase = getFirebase()
  if (!firebase) return () => {}
  const decks = collection(firebase.db, 'decks')
  let owned: DeckCard[] | null = user.isGuest ? [] : null
  let shared: DeckCard[] | null = user.email || user.isGuest ? null : []
  const send = () => {
    if (owned && shared) onDecks({ owned, shared: shared.filter((card) => card.ownerUid !== user.uid) })
  }
  const fail = (error: Error) => onError(error.message)
  const follow = (filter: ReturnType<typeof where>, onCards: (cards: DeckCard[]) => void) =>
    onSnapshot(
      query(decks, filter),
      (snapshot) => {
        onCards(snapshot.docs.flatMap((d) => cardFromDoc(d.id, d.data()) ?? []).sort(byNewest))
        send()
      },
      fail,
    )
  const stops: (() => void)[] = []
  if (user.isGuest) {
    stops.push(follow(where('guestUids', 'array-contains', user.uid), (cards) => (shared = cards)))
  } else {
    stops.push(follow(where('ownerUid', '==', user.uid), (cards) => (owned = cards)))
    if (user.email) stops.push(follow(where('editorEmails', 'array-contains', user.email), (cards) => (shared = cards)))
  }
  send()
  return () => stops.forEach((stop) => stop())
}

/**
 * Saves a whole deck as a new deck this person owns, and returns its id. The card goes first (the
 * rules check every part against it), then the parts, then the index. A deck of up to a few
 * hundred boxes is written in one all-or-nothing batch.
 */
export async function createDeck(content: DeckFileContent): Promise<string> {
  const problem = snapshotProblem(content.deck)
  if (problem) throw new Error(problem)
  const { db, uid, email } = connection()
  const deckId = newDeckId()
  const deck = content.deck
  const stamp = { schemaVersion: SCHEMA_VERSION, revision: 1, updatedAt: serverTimestamp(), updatedBy: uid }

  const parts: { kind: PartKind; id: string; data: PartData }[] = [
    ...deck.sectionOrder.map((id) => ({ kind: 'section' as const, id, data: deck.sections[id] })),
    ...Object.entries(deck.boxes).map(([id, data]) => ({ kind: 'box' as const, id, data })),
  ]
  // The card takes the first slot of the first batch, and the index the last slot of the last.
  const batches: (typeof parts)[] = []
  for (let i = 0; i < parts.length || batches.length === 0; i += BATCH_LIMIT - 2) {
    batches.push(parts.slice(i, i + BATCH_LIMIT - 2))
  }

  for (const [n, chunk] of batches.entries()) {
    const batch = writeBatch(db)
    if (n === 0) {
      batch.set(doc(db, 'decks', deckId), {
        ...stamp,
        title: cleanTitle(content.title),
        ownerUid: uid,
        ownerEmail: email,
        editorEmails: [],
        linkAccess: 'none',
        // An imported model is saved into the deck afterwards, and the card switched to it then.
        model: content.model && !content.model.startsWith('uploaded:') ? content.model : DEFAULT_MODEL,
        trashed: false,
        createdAt: serverTimestamp(),
        editedAt: serverTimestamp(),
      })
    }
    for (const part of chunk) {
      batch.set(doc(db, 'decks', deckId, collectionFor(part.kind), part.id), {
        ...partDocument(part.kind, part.data, null, 1, uid),
        updatedAt: serverTimestamp(),
      })
    }
    if (n === batches.length - 1) {
      batch.set(doc(db, ...indexPath(deckId)), {
        ...stamp,
        sectionOrder: deck.sectionOrder,
        boxIds: Object.keys(deck.boxes),
        snapshotSeq: 0,
        lastSnapshotAt: serverTimestamp(),
      })
    }
    await guarded(batch.commit())
  }
  return deckId
}

/** A new deck with one title slide. */
export function createBlankDeck(title: string): Promise<string> {
  const clean = cleanTitle(title)
  const { sections, boxes } = blankDeck(clean)
  return createDeck({ title: clean, model: DEFAULT_MODEL, deck: deckToSnapshot(sections, boxes) })
}

/** Changes a deck's title, sharing or place in the trash. */
export async function updateCard(deckId: string, change: CardChange): Promise<void> {
  const { db, uid } = connection()
  const update: Record<string, unknown> = {
    revision: increment(1),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  }
  if (change.title !== undefined) update.title = cleanTitle(change.title)
  if (change.linkAccess !== undefined) update.linkAccess = change.linkAccess
  if (change.trashed !== undefined) update.trashed = change.trashed
  if (change.model !== undefined) {
    if (!MODEL_PATTERN.test(change.model)) throw new Error('That is not a model this app knows.')
    update.model = change.model
  }
  if (change.editorEmails !== undefined) {
    const emails = [...new Set(change.editorEmails.map(normalizeEmail))].filter(isEmail)
    if (emails.length > LIMITS.editors) throw new Error(`A deck can have up to ${LIMITS.editors} editors.`)
    update.editorEmails = emails
  }
  await guarded(updateDoc(doc(db, 'decks', deckId), update))
}

/** A deck as the server has it now: its card and all its slides. */
export async function readDeck(deckId: string): Promise<{ card: DeckCard; deck: DeckSnapshot }> {
  const firebase = getFirebase()
  if (!firebase) throw new Error('This app is not connected.')
  const db = firebase.db
  const cardDoc = await guarded(getDoc(doc(db, 'decks', deckId)))
  const card = cardDoc.exists() ? cardFromDoc(deckId, cardDoc.data()) : null
  if (!card) throw new Error('That deck is not there any more.')
  const indexDoc = await guarded(getDoc(doc(db, ...indexPath(deckId))))
  if (!indexDoc.exists()) throw new Error('That deck has no slides yet.')
  const index = readIndex(indexDoc.data())
  const read = (kind: PartKind, id: string) => guarded(getDoc(doc(db, 'decks', deckId, collectionFor(kind), id)))
  const [sectionDocs, boxDocs] = await Promise.all([
    Promise.all(index.sectionOrder.map((id) => read('section', id))),
    Promise.all(index.boxIds.map((id) => read('box', id))),
  ])
  const deck: DeckSnapshot = { sectionOrder: [], sections: {}, boxes: {} }
  for (const snapshot of sectionDocs) {
    const data = snapshot.exists() ? sectionFromDoc(snapshot.data()) : null
    if (data) {
      deck.sectionOrder.push(snapshot.id)
      deck.sections[snapshot.id] = data
    }
  }
  for (const snapshot of boxDocs) {
    const data = snapshot.exists() ? boxFromDoc(snapshot.data()) : null
    if (data && hasContent(data)) deck.boxes[snapshot.id] = data
  }
  return { card, deck }
}

/**
 * Makes this person their own copy of a deck, model and images and all, and returns the copy's id. If
 * the model cannot be copied, the copy keeps its slides and shows the brain.
 */
export async function copyDeck(deckId: string): Promise<string> {
  const { card, deck } = await readDeck(deckId)
  const images = await readImages(deckId, imageIdsOf(Object.values(deck.boxes)))
  const copyId = await createDeck({ title: `Copy of ${card.title}`, model: card.model, deck })
  await saveImages(copyId, images)
  try {
    const model = await copyModel(deckId, copyId, card.model)
    if (model !== DEFAULT_MODEL) await updateCard(copyId, { model })
  } catch {
    // The slides are what matter; the model can be imported again.
  }
  return copyId
}

/** Downloads a deck as a .deck file, with its images, its imported model and the names given its parts. */
export async function exportDeck(deckId: string): Promise<void> {
  const { card, deck } = await readDeck(deckId)
  const model = await readModelForExport(deckId, card.model)
  const images = await readImages(deckId, imageIdsOf(Object.values(deck.boxes)))
  const bytes = encodeDeckFile(
    {
      title: card.title,
      model: card.model,
      deck,
      modelRecord: model?.record,
      modelBytes: model?.bytes ? new Uint8Array(model.bytes) : undefined,
      images,
    },
    APP_NAME,
  )
  downloadFile(deckFileName(card.title), bytes, 'application/zip')
}

/** Reads a deck file and saves it as a new deck this person owns, images and model and all. Returns its id. */
export async function importDeckFile(file: Blob): Promise<string> {
  const content = decodeDeckFile(new Uint8Array(await file.arrayBuffer()))
  const deckId = await createDeck(content)
  // An image that does not save shows as missing; the rest of the deck is in.
  if (content.images) await saveImages(deckId, content.images)
  const record = content.modelRecord
  try {
    if (record?.kind === 'builtin') {
      await saveModelRecord(deckId, BRAIN_RECORD_ID, () => record)
    } else if (record && content.modelBytes) {
      const bytes = content.modelBytes.slice().buffer
      const { name, format, parts, onboarded } = record
      const modelFile = { name, format: format || ('glb' as const), bytes }
      const modelId = await uploadModel(deckId, modelFile, parts, undefined, newId(), onboarded)
      await updateCard(deckId, { model: `uploaded:${modelId}` })
    }
  } catch {
    // The slides are in; the model can be imported again from the deck's 3D model settings.
  }
  return deckId
}
