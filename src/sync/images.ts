/**
 * A deck's images in Firestore. Loads with the Firebase chunk, on demand.
 *
 *   decks/{deckId}/images/{imageId}   one image: its kind of file, its size in pixels, and the file
 *
 * An image is written once and never changed or removed, like an imported model's pieces: a box that
 * shows it names it by id, so restoring an old version of a deck always finds its pictures. Each file
 * is made small enough for one document (src/deck/imageFile.ts) before it gets here.
 */
import { Bytes, doc, getDoc, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore'
import { getFirebase } from './firebase'
import { guarded } from './firestoreTransport'
import { LIMITS, SCHEMA_VERSION, imageInfoFromDoc, newId, type ImageFile } from './schema'

const imageRef = (db: Firestore, deckId: string, imageId: string) => doc(db, 'decks', deckId, 'images', imageId)

function database(): Firestore {
  const firebase = getFirebase()
  if (!firebase) throw new Error('This app is not connected.')
  return firebase.db
}

/** Saves an image into a deck and returns its id. Keeps `image.id` when it has one (copying a deck). */
export async function uploadImage(deckId: string, image: Omit<ImageFile, 'id'> & { id?: string }): Promise<string> {
  if (image.bytes.byteLength === 0) throw new Error('This image is empty.')
  if (image.bytes.byteLength > LIMITS.imageBytes) throw new Error('This image is too large to save.')
  const firebase = getFirebase()
  const user = firebase?.auth.currentUser
  if (!firebase || !user) throw new Error('Sign in first.')
  const id = image.id ?? newId()
  await guarded(
    setDoc(imageRef(firebase.db, deckId, id), {
      schemaVersion: SCHEMA_VERSION,
      revision: 1,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
      type: image.type,
      width: image.width,
      height: image.height,
      data: Bytes.fromUint8Array(image.bytes),
    }),
  )
  return id
}

/** Downloads one of a deck's images. */
export async function readImage(deckId: string, imageId: string): Promise<ImageFile> {
  const snapshot = await guarded(getDoc(imageRef(database(), deckId, imageId)))
  const raw = snapshot.data()
  const info = imageInfoFromDoc(raw)
  if (!info || !(raw?.data instanceof Bytes)) throw new Error('This image is missing.')
  return { id: imageId, ...info, bytes: raw.data.toUint8Array() }
}

/** The images of a deck that can still be read, for a deck file or a copy. A missing one is left out. */
export async function readImages(deckId: string, imageIds: string[]): Promise<ImageFile[]> {
  const found = await Promise.all(imageIds.map((id) => readImage(deckId, id).catch(() => null)))
  return found.filter((image): image is ImageFile => image !== null)
}

/** Saves images into a deck with the ids they had, a few at a time. Returns how many could not be saved. */
export async function saveImages(deckId: string, images: ImageFile[]): Promise<number> {
  let failed = 0
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(3, images.length) }, async () => {
      while (next < images.length) {
        const image = images[next++]
        await uploadImage(deckId, image).catch(() => failed++)
      }
    }),
  )
  return failed
}
