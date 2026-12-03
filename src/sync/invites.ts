/**
 * Guests: people without a Google account who edit a deck through its guest link.
 *
 * The owner makes the link and gets a password with it, shown once (see inviteCode.ts), and sends
 * the two separately. A guest opens the link on any device, signs in anonymously there, and enters
 * their name and the password. One batch then writes a join record carrying the password, records
 * the guest's device under their name, and adds the device's uid to the card. firestore.rules
 * checks the password against a hash nobody can read, so the batch only goes through with the
 * right one. The device deletes its join record straight after, so the password isn't kept.
 *
 * The link and password keep working, for more people and more devices, until the owner resets
 * the link (a new link and password) or turns it off. Removing a guest doesn't stop them joining
 * again while they still have both.
 *
 * Nothing here may call console.* (eslint enforces it), so a password can't end up in a log.
 * Loads with the Firebase chunk, on demand.
 */
import {
  Bytes,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  type Firestore,
  type Timestamp,
} from 'firebase/firestore'
import { getFirebase, signInAsGuest } from './firebase'
import { guarded } from './firestoreTransport'
import { generateInviteCode, guestLink, hashInviteCode, newSalt, normalizeInviteCode } from './inviteCode'
import { LIMITS, newId } from './schema'

export interface GuestLinkInfo {
  id: string
  createdAt: number
}

export interface GuestInfo {
  uid: string
  name: string
  joinedAt: number
}

function connection(): { db: Firestore; uid: string } {
  const firebase = getFirebase()
  const user = firebase?.auth.currentUser
  if (!firebase || !user) throw new Error('Sign in first.')
  return { db: firebase.db, uid: user.uid }
}

const millis = (value: unknown) => (value as Timestamp | null)?.toMillis?.() ?? 0

/** The name a guest gives: one line, trimmed, within the limit. */
export function cleanName(name: string): string {
  return (
    name
      // eslint-disable-next-line no-control-regex -- control characters are exactly what goes
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, LIMITS.guestNameLength)
  )
}

/**
 * Makes the deck's guest link, for its owner, in place of any it had: the old link and password
 * stop working, and guests who already joined keep their access. Returns the link and the
 * password, to show once; the password is never stored and can't be shown again.
 */
export async function createGuestLink(deckId: string, replacing: string[]): Promise<{ link: string; code: string }> {
  const { db, uid } = connection()
  const inviteId = newId()
  const code = generateInviteCode()
  const salt = newSalt()
  const hash = await hashInviteCode(salt, code)

  const batch = writeBatch(db)
  for (const old of replacing) {
    batch.delete(doc(db, 'decks', deckId, 'invites', old))
    batch.delete(doc(db, 'decks', deckId, 'inviteSecrets', old))
  }
  batch.set(doc(db, 'decks', deckId, 'invites', inviteId), { createdBy: uid, createdAt: serverTimestamp() })
  batch.set(doc(db, 'decks', deckId, 'inviteSecrets', inviteId), { salt, hash: Bytes.fromUint8Array(hash) })
  await guarded(batch.commit())
  return { link: guestLink(deckId, inviteId), code }
}

/** Turns the guest link off, for the deck's owner. Guests who already joined keep their access. */
export async function turnOffGuestLink(deckId: string, inviteIds: string[]): Promise<void> {
  const { db } = connection()
  const batch = writeBatch(db)
  for (const id of inviteIds) {
    batch.delete(doc(db, 'decks', deckId, 'invites', id))
    batch.delete(doc(db, 'decks', deckId, 'inviteSecrets', id))
  }
  await guarded(batch.commit())
}

/**
 * - ok: this device can now edit the deck (or already could)
 * - noName: no name was given
 * - invalid: what was typed can't be a password
 * - refused: a wrong password, or a link that was reset or turned off. The rules refuse them
 *   alike, so there is nothing to tell them apart by.
 * - full: the deck has as many guest devices as it can take
 */
export type JoinResult = 'ok' | 'noName' | 'invalid' | 'refused' | 'full' | 'offline' | 'unavailable'

/** Signs this device in as a guest if nobody is signed in, then joins the deck with the typed password. */
export async function joinDeck(deckId: string, inviteId: string, name: string, typed: string): Promise<JoinResult> {
  const guestName = cleanName(name)
  if (!guestName) return 'noName'
  const code = normalizeInviteCode(typed)
  if (!code) return 'invalid'
  const signedIn = await signInAsGuest()
  if (signedIn !== 'ok') return signedIn === 'offline' ? 'offline' : 'unavailable'
  const { db, uid } = connection()
  const cardRef = doc(db, 'decks', deckId)
  const joinRef = doc(db, 'decks', deckId, 'joins', uid)

  // Already a guest on this device: nothing to do. (Before joining, the card usually can't be read.)
  const card = await getDoc(cardRef).catch(() => null)
  const guestUids = (card?.data()?.guestUids as string[] | undefined) ?? []
  if (guestUids.includes(uid)) return 'ok'
  if (guestUids.length >= LIMITS.guests) return 'full'
  // A join record left by an earlier attempt that didn't finish would block this one.
  await deleteDoc(joinRef).catch(() => {})

  const batch = writeBatch(db)
  batch.set(joinRef, { inviteId, proof: code })
  batch.set(doc(db, 'decks', deckId, 'guests', uid), { inviteId, name: guestName, joinedAt: serverTimestamp() })
  batch.update(cardRef, {
    revision: increment(1),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    guestUids: arrayUnion(uid),
  })
  try {
    await batch.commit()
  } catch (error) {
    const reason = (error as { code?: string }).code
    if (reason === 'permission-denied' || reason === 'not-found') return 'refused'
    if (reason === 'unavailable') return 'offline'
    return 'unavailable'
  }
  // The password has done its job: don't keep it. If this fails, removing the guest clears it.
  await deleteDoc(joinRef).catch(() => {})
  return 'ok'
}

/**
 * Takes one of a guest's devices off the deck, for its owner. While the guest link is on, the guest
 * can join again with the password; reset the link to stop that.
 */
export async function removeGuest(deckId: string, guestUid: string): Promise<void> {
  const { db, uid } = connection()
  const batch = writeBatch(db)
  batch.update(doc(db, 'decks', deckId), {
    revision: increment(1),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    guestUids: arrayRemove(guestUid),
  })
  batch.delete(doc(db, 'decks', deckId, 'guests', guestUid))
  batch.delete(doc(db, 'decks', deckId, 'joins', guestUid))
  batch.delete(doc(db, 'decks', deckId, 'presence', guestUid))
  await guarded(batch.commit())
}

/** Follows a deck's guest link and guests, for its members. */
export function watchGuests(
  deckId: string,
  onChange: (state: { links: GuestLinkInfo[]; guests: GuestInfo[] }) => void,
  onError: (message: string) => void,
): () => void {
  const firebase = getFirebase()
  if (!firebase) return () => {}
  let links: GuestLinkInfo[] | null = null
  let guests: GuestInfo[] | null = null
  const send = () => {
    if (links && guests) onChange({ links, guests })
  }
  const fail = (error: Error) => onError(error.message)
  const stops = [
    onSnapshot(
      collection(firebase.db, 'decks', deckId, 'invites'),
      (snapshot) => {
        links = snapshot.docs
          .map((d) => ({ id: d.id, createdAt: millis(d.data().createdAt) }))
          .sort((a, b) => b.createdAt - a.createdAt)
        send()
      },
      fail,
    ),
    onSnapshot(
      collection(firebase.db, 'decks', deckId, 'guests'),
      (snapshot) => {
        guests = snapshot.docs.map((d) => ({
          uid: d.id,
          name: String(d.data().name ?? ''),
          joinedAt: millis(d.data().joinedAt),
        }))
        send()
      },
      fail,
    ),
  ]
  return () => stops.forEach((stop) => stop())
}
