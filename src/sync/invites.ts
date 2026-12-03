/**
 * Guests: people without a Google account who edit a deck after redeeming an invite.
 *
 * The owner makes an invite (a link and a one-time password, see inviteCode.ts) and sends the two
 * separately. The guest opens the link, signs in anonymously and enters the password; one batch
 * then marks the invite used, records the guest and adds their uid to the card. firestore.rules
 * checks the password against a hash nobody can read, so the batch only goes through with the
 * right password, once, before the invite expires.
 *
 * Nothing here may call console.* (eslint enforces it), so a password can't end up in a log.
 * Loads with the Firebase chunk, on demand.
 */
import {
  Bytes,
  Timestamp,
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  increment,
  onSnapshot,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { getFirebase, signInAsGuest } from './firebase'
import { guarded } from './firestoreTransport'
import { generateInviteCode, hashInviteCode, inviteFragment, newSalt, normalizeInviteCode } from './inviteCode'
import { LIMITS, newId } from './schema'

/** How long an invite can wait to be used. The rules allow up to 8 days, for clocks that run fast. */
export const INVITE_DAYS = 7

export interface InviteInfo {
  id: string
  label: string
  createdAt: number
  expiresAt: number
}

export interface GuestInfo {
  uid: string
  inviteId: string
  joinedAt: number
}

function connection(): { db: Firestore; uid: string } {
  const firebase = getFirebase()
  const user = firebase?.auth.currentUser
  if (!firebase || !user) throw new Error('Sign in first.')
  return { db: firebase.db, uid: user.uid }
}

const millis = (value: unknown) => (value as Timestamp | null)?.toMillis?.() ?? 0

/** What someone may call a guest: one line, trimmed, within the limit. */
export function cleanLabel(label: string): string {
  return (
    label
      // eslint-disable-next-line no-control-regex -- control characters are exactly what goes
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, LIMITS.guestLabelLength)
  )
}

/**
 * Makes an invite for the deck's owner. Returns the link and the password, to show once: neither
 * is kept anywhere, and the password can never be read back.
 */
export async function createInvite(deckId: string, label: string): Promise<{ link: string; code: string }> {
  const name = cleanLabel(label)
  if (!name) throw new Error('Give the guest a name, so you can tell invites apart.')
  const { db, uid } = connection()
  const inviteId = newId()
  const code = generateInviteCode()
  const salt = newSalt()
  const hash = await hashInviteCode(salt, code)
  const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_DAYS * 24 * 60 * 60_000)

  const batch = writeBatch(db)
  batch.set(doc(db, 'decks', deckId, 'invites', inviteId), {
    label: name,
    createdBy: uid,
    createdAt: serverTimestamp(),
    expiresAt,
  })
  batch.set(doc(db, 'decks', deckId, 'inviteSecrets', inviteId), {
    salt,
    hash: Bytes.fromUint8Array(hash),
    expiresAt,
    redeemedBy: null,
    redeemedAt: null,
  })
  await guarded(batch.commit())
  return { link: `${location.origin}/join${inviteFragment(deckId, inviteId)}`, code }
}

/**
 * - ok: the guest can now edit the deck
 * - invalid: what was typed can't be a password
 * - refused: a wrong password, or an invite that was used, cancelled or has expired. The rules
 *   refuse them all alike, so there is nothing to tell them apart by.
 */
export type RedeemResult = 'ok' | 'invalid' | 'refused' | 'offline' | 'unavailable'

/** Signs in as a guest if nobody is signed in, then redeems the invite with the typed password. */
export async function redeemInvite(deckId: string, inviteId: string, typed: string): Promise<RedeemResult> {
  const code = normalizeInviteCode(typed)
  if (!code) return 'invalid'
  const signedIn = await signInAsGuest()
  if (signedIn !== 'ok') return signedIn === 'offline' ? 'offline' : 'unavailable'
  const { db, uid } = connection()

  const batch = writeBatch(db)
  batch.update(doc(db, 'decks', deckId, 'inviteSecrets', inviteId), {
    redeemedBy: uid,
    redeemedAt: serverTimestamp(),
    proof: code,
  })
  batch.set(doc(db, 'decks', deckId, 'guests', uid), { inviteId, joinedAt: serverTimestamp() })
  batch.update(doc(db, 'decks', deckId), {
    revision: increment(1),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    guestUids: arrayUnion(uid),
  })
  try {
    await batch.commit()
    return 'ok'
  } catch (error) {
    const reason = (error as { code?: string }).code
    if (reason === 'permission-denied' || reason === 'not-found') return 'refused'
    if (reason === 'unavailable') return 'offline'
    return 'unavailable'
  }
}

/** Takes a guest off the deck, for its owner, along with the invite they joined with. */
export async function removeGuest(deckId: string, guest: { uid: string; inviteId: string | null }): Promise<void> {
  const { db, uid } = connection()
  const batch = writeBatch(db)
  batch.update(doc(db, 'decks', deckId), {
    revision: increment(1),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    guestUids: arrayRemove(guest.uid),
  })
  batch.delete(doc(db, 'decks', deckId, 'guests', guest.uid))
  if (guest.inviteId) {
    batch.delete(doc(db, 'decks', deckId, 'invites', guest.inviteId))
    batch.delete(doc(db, 'decks', deckId, 'inviteSecrets', guest.inviteId))
  }
  await guarded(batch.commit())
}

/** Withdraws an invite nobody has used yet, for the deck's owner. */
export async function cancelInvite(deckId: string, inviteId: string): Promise<void> {
  const { db } = connection()
  const batch = writeBatch(db)
  batch.delete(doc(db, 'decks', deckId, 'invites', inviteId))
  batch.delete(doc(db, 'decks', deckId, 'inviteSecrets', inviteId))
  await guarded(batch.commit())
}

/** Follows a deck's invites and guests, for its members. */
export function watchGuests(
  deckId: string,
  onChange: (state: { invites: InviteInfo[]; guests: GuestInfo[] }) => void,
  onError: (message: string) => void,
): () => void {
  const firebase = getFirebase()
  if (!firebase) return () => {}
  let invites: InviteInfo[] | null = null
  let guests: GuestInfo[] | null = null
  const send = () => {
    if (invites && guests) onChange({ invites, guests })
  }
  const fail = (error: Error) => onError(error.message)
  const stops = [
    onSnapshot(
      collection(firebase.db, 'decks', deckId, 'invites'),
      (snapshot) => {
        invites = snapshot.docs
          .map((d) => ({
            id: d.id,
            label: String(d.data().label ?? ''),
            createdAt: millis(d.data().createdAt),
            expiresAt: millis(d.data().expiresAt),
          }))
          .sort((a, b) => a.createdAt - b.createdAt)
        send()
      },
      fail,
    ),
    onSnapshot(
      collection(firebase.db, 'decks', deckId, 'guests'),
      (snapshot) => {
        guests = snapshot.docs.map((d) => ({
          uid: d.id,
          inviteId: String(d.data().inviteId ?? ''),
          joinedAt: millis(d.data().joinedAt),
        }))
        send()
      },
      fail,
    ),
  ]
  return () => stops.forEach((stop) => stop())
}
