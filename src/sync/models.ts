/**
 * A deck's model in Firestore: importing a model file into a deck, downloading it, saving what people
 * call its parts, and following the open deck's model as its card changes. Loads with the Firebase chunk.
 *
 *   decks/{deckId}/models/{modelId}             the model's parts: ids, names in the file, labels, colours
 *   decks/{deckId}/models/{modelId}/chunks/{n}  the file, in pieces under Firestore's 1 MiB document limit
 *
 * Chunks are written once and never changed; a new import is a new model id. The built-in brain has a
 * record too (id `brain`, no chunks), holding the names and colours the deck gives its parts.
 */
import {
  Bytes,
  doc,
  getDoc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore'
import { useModel } from '../model/modelStore'
import { getFirebase } from './firebase'
import { guarded } from './firestoreTransport'
import { cacheModel, cachedModel } from './modelCache'
import {
  BRAIN_RECORD_ID,
  DEFAULT_MODEL,
  LIMITS,
  SCHEMA_VERSION,
  modelRecordFromDoc,
  modelRecordId,
  modelRecordToDoc,
  newId,
  type ModelPartInfo,
  type ModelRecord,
} from './schema'

function connection(): { db: Firestore; uid: string } {
  const firebase = getFirebase()
  const user = firebase?.auth.currentUser
  if (!firebase || !user) throw new Error('Sign in first.')
  return { db: firebase.db, uid: user.uid }
}

const recordRef = (db: Firestore, deckId: string, recordId: string) => doc(db, 'decks', deckId, 'models', recordId)
const chunkRef = (db: Firestore, deckId: string, modelId: string, n: number) =>
  doc(db, 'decks', deckId, 'models', modelId, 'chunks', String(n))

/** Runs `work` over every item, a few at a time. */
async function inTurn<T>(items: T[], at: number, work: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(at, items.length) }, async () => {
      while (next < items.length) await work(items[next++])
    }),
  )
}

export interface ModelFile {
  name: string
  format: 'glb' | 'gltf'
  bytes: ArrayBuffer
}

/** Why a file can't be imported as a model, or null. */
export function modelFileProblem(byteLength: number): string | null {
  if (byteLength === 0) return 'This file is empty.'
  if (byteLength > LIMITS.modelBytes) {
    return `Models can be up to ${LIMITS.modelBytes / 1024 / 1024} MB. Compress it (for example with Draco or meshopt) and try again.`
  }
  return null
}

/**
 * Saves a model file into a deck: its pieces first, then its record, which names them. Returns the new
 * model's id. Does not switch the deck to it: the card does that, through updateCard.
 */
export async function uploadModel(
  deckId: string,
  file: ModelFile,
  parts: ModelPartInfo[],
  onProgress?: (done: number) => void,
  modelId = newId(),
  onboarded = false,
): Promise<string> {
  const problem = modelFileProblem(file.bytes.byteLength)
  if (problem) throw new Error(problem)
  const { db, uid } = connection()
  const stamp = () => ({ schemaVersion: SCHEMA_VERSION, revision: 1, updatedAt: serverTimestamp(), updatedBy: uid })
  const count = Math.ceil(file.bytes.byteLength / LIMITS.chunkBytes)
  let done = 0
  onProgress?.(0)
  await inTurn([...Array(count).keys()], 3, async (n) => {
    const piece = new Uint8Array(
      file.bytes,
      n * LIMITS.chunkBytes,
      Math.min(LIMITS.chunkBytes, file.bytes.byteLength - n * LIMITS.chunkBytes),
    )
    await guarded(setDoc(chunkRef(db, deckId, modelId, n), { ...stamp(), data: Bytes.fromUint8Array(piece) }))
    onProgress?.(++done / count)
  })
  await guarded(
    setDoc(recordRef(db, deckId, modelId), {
      ...stamp(),
      ...modelRecordToDoc({
        kind: 'uploaded',
        name: file.name,
        format: file.format,
        byteLength: file.bytes.byteLength,
        chunkCount: count,
        parts,
        onboarded,
      }),
    }),
  )
  void cacheModel(modelId, file.bytes)
  return modelId
}

/** Downloads an imported model's file, or takes it from this device if it was opened here before. */
export async function readModelFile(
  deckId: string,
  record: Pick<ModelRecord, 'id' | 'chunkCount' | 'byteLength'>,
  onProgress?: (done: number) => void,
): Promise<ArrayBuffer> {
  const cached = await cachedModel(record.id)
  if (cached && cached.byteLength === record.byteLength) return cached
  const firebase = getFirebase()
  if (!firebase) throw new Error('This app is not connected.')
  const pieces: Uint8Array[] = []
  let done = 0
  onProgress?.(0)
  await inTurn([...Array(record.chunkCount).keys()], 4, async (n) => {
    const snapshot = await guarded(getDoc(chunkRef(firebase.db, deckId, record.id, n)))
    const data = snapshot.data()?.data
    if (!(data instanceof Bytes)) throw new Error('Part of this deck’s model is missing. Import the model again.')
    pieces[n] = data.toUint8Array()
    onProgress?.(++done / record.chunkCount)
  })
  const bytes = new Uint8Array(pieces.reduce((sum, p) => sum + p.byteLength, 0))
  let at = 0
  for (const piece of pieces) {
    bytes.set(piece, at)
    at += piece.byteLength
  }
  if (bytes.byteLength !== record.byteLength)
    throw new Error('This deck’s model did not download completely. Reload to try again.')
  void cacheModel(record.id, bytes.buffer)
  return bytes.buffer
}

/**
 * Changes a model's record in one step that can't overwrite someone else's change: `change` gets the
 * record as the server has it (null for the brain's, before anyone has named its parts) and returns the
 * new one.
 */
export async function saveModelRecord(
  deckId: string,
  recordId: string,
  change: (current: ModelRecord | null) => Omit<ModelRecord, 'id'>,
): Promise<void> {
  const { db, uid } = connection()
  const ref = recordRef(db, deckId, recordId)
  await guarded(
    runTransaction(db, async (tx) => {
      const snapshot = await tx.get(ref)
      const revision = snapshot.exists() ? Number(snapshot.data().revision) || 0 : 0
      const current = snapshot.exists() ? modelRecordFromDoc(recordId, snapshot.data()) : null
      tx.set(ref, {
        ...modelRecordToDoc(change(current)),
        schemaVersion: SCHEMA_VERSION,
        revision: revision + 1,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      })
    }),
  )
}

/** The brain's record, before anyone has named its parts. */
export const emptyBrainRecord = (): Omit<ModelRecord, 'id'> => ({
  kind: 'builtin',
  name: 'Brain',
  format: '',
  byteLength: 0,
  chunkCount: 0,
  parts: [],
  onboarded: true,
})

/**
 * Copies a deck's model into another deck, which must already exist (when a deck is copied or
 * imported with its model). Keeps the model's id. Returns the card's model for the new deck.
 */
export async function copyModel(fromDeckId: string, toDeckId: string, model: string): Promise<string> {
  const firebase = getFirebase()
  if (!firebase) throw new Error('This app is not connected.')
  const recordId = modelRecordId(model)
  const snapshot = await guarded(getDoc(recordRef(firebase.db, fromDeckId, recordId)))
  const record = snapshot.exists() ? modelRecordFromDoc(recordId, snapshot.data()) : null
  if (!record) return model.startsWith('uploaded:') ? DEFAULT_MODEL : model
  if (record.kind === 'builtin') {
    await saveModelRecord(toDeckId, BRAIN_RECORD_ID, () => record)
    return model
  }
  const bytes = await readModelFile(fromDeckId, record)
  const { name, format, parts, onboarded } = record
  await uploadModel(toDeckId, { name, format: format || 'glb', bytes }, parts, undefined, record.id, onboarded)
  return model
}

/** An imported model's record and file, for writing into a deck file. Null for the brain with no names. */
export async function readModelForExport(
  deckId: string,
  model: string,
): Promise<{ record: ModelRecord; bytes: ArrayBuffer | null } | null> {
  const firebase = getFirebase()
  if (!firebase) return null
  const recordId = modelRecordId(model)
  const snapshot = await guarded(getDoc(recordRef(firebase.db, deckId, recordId)))
  const record = snapshot.exists() ? modelRecordFromDoc(recordId, snapshot.data()) : null
  if (!record) return null
  return { record, bytes: record.kind === 'uploaded' ? await readModelFile(deckId, record) : null }
}

/**
 * Keeps the model store showing the open deck's model: its record, live, and its file once downloaded.
 * Call it again when the card names another model. Returns a function that stops following.
 */
export function followModel(deckId: string, model: string): () => void {
  const firebase = getFirebase()
  const store = useModel.getState()
  const uploaded = model.startsWith('uploaded:')
  const recordId = modelRecordId(model)
  const sameModel = store.model === model
  useModel.setState({
    model,
    ...(!sameModel && { record: null, preview: null }),
    status: uploaded && useModel.getState().file?.modelId !== recordId ? 'loading' : 'ready',
    problem: null,
  })
  if (!firebase) return () => {}

  let stopped = false
  let downloading = false
  const stop = onSnapshot(
    recordRef(firebase.db, deckId, recordId),
    (snapshot) => {
      const record = snapshot.exists() ? modelRecordFromDoc(recordId, snapshot.data()) : null
      useModel.setState({ record })
      if (!uploaded) return
      if (!record) {
        if (!snapshot.metadata.fromCache)
          useModel.setState({ status: 'error', problem: 'This deck’s model is missing. Import it again.' })
        return
      }
      if (downloading || useModel.getState().file?.modelId === recordId) return
      downloading = true
      readModelFile(deckId, record, (progress) => !stopped && useModel.setState({ progress }))
        .then((bytes) => {
          if (!stopped) useModel.setState({ file: { modelId: recordId, bytes }, status: 'ready', progress: null })
        })
        .catch((error: Error) => {
          if (!stopped) useModel.setState({ status: 'error', problem: error.message, progress: null })
        })
        .finally(() => (downloading = false))
    },
    (error) => {
      // A brain deck that nobody has renamed parts in simply has no record to read.
      if (uploaded) useModel.setState({ status: 'error', problem: error.message })
    },
  )
  return () => {
    stopped = true
    stop()
  }
}
