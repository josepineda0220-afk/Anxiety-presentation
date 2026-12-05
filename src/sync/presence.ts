/**
 * Who else has a deck open: the owner, editors and guests, each shown by name.
 *
 * While someone has a deck open and the tab is showing, their device keeps a record at
 * decks/{deckId}/presence/{uid}, rewritten every half minute with the server's time. Hiding the tab
 * or leaving the deck deletes it. Someone counts as online while their record is fresher than
 * STALE_MS, so a device that vanishes without saying goodbye drops off on its own.
 *
 * firestore.rules decide the role a record carries, and a Google account's name (from its sign-in),
 * so no Google account can appear as another. A guest shows by the name they gave on this device.
 * Loads with the Firebase chunk.
 */
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore'
import { getFirebase } from './firebase'
import { cleanName } from './schema'

export type PresenceRole = 'owner' | 'editor' | 'guest'

export interface OnlinePerson {
  uid: string
  name: string
  role: PresenceRole
}

/** How often an open deck says it is still open. */
export const BEAT_MS = 30_000
/** A record older than this is someone who left without saying so. */
export const STALE_MS = 75_000
/** How often the list is rechecked for people who have gone quiet. */
const RECHECK_MS = 10_000

export interface PresenceRecord extends OnlinePerson {
  /** Server time, in milliseconds. */
  seenAt: number
}

/** One person: a Google account by its uid, a guest by name (each of their devices has its own uid). */
const personKey = (p: { uid: string; name: string; role: PresenceRole }) =>
  p.role === 'guest' ? `guest:${p.name}` : p.uid

/**
 * The people online now, other than the one looking, from the records as last read. A guest on
 * several devices shows once. `skew` is the server's clock minus this device's.
 */
export function onlineOthers(records: PresenceRecord[], self: OnlinePerson, now: number, skew: number): OnlinePerson[] {
  const seen = new Set<string>([personKey(self)])
  const people: OnlinePerson[] = []
  for (const record of records) {
    if (record.uid === self.uid || now + skew - record.seenAt > STALE_MS) continue
    const key = personKey(record)
    if (seen.has(key)) continue
    seen.add(key)
    people.push({ uid: record.uid, name: record.name, role: record.role })
  }
  const rank = { owner: 0, editor: 1, guest: 2 }
  return people.sort((a, b) => rank[a.role] - rank[b.role] || a.name.localeCompare(b.name))
}

/**
 * Marks this person as online in the deck and follows who else is, calling back with them now and
 * on every change. Returns a function that stops both and deletes this member's record.
 */
export function watchPresence(
  deckId: string,
  role: PresenceRole,
  onChange: (people: OnlinePerson[]) => void,
): () => void {
  const firebase = getFirebase()
  const user = firebase?.auth.currentUser
  if (!firebase || !user) return () => {}
  const { db } = firebase
  const mine = doc(db, 'decks', deckId, 'presence', user.uid)

  let stopped = false
  let name: string | null = null
  let records: PresenceRecord[] = []
  let skew = 0
  let last = ''

  const send = () => {
    const people = onlineOthers(records, { uid: user.uid, name: name ?? '', role }, Date.now(), skew)
    const key = JSON.stringify(people)
    if (key === last) return
    last = key
    onChange(people)
  }

  // The name the rules expect: the account's own name from its sign-in, or the name a guest gave.
  // A guest who hasn't given one yet doesn't show until they do.
  const nameFor = async (): Promise<string | null> => {
    if (user.isAnonymous) return cleanName(user.displayName ?? '') || null
    const claims = (await user.getIdTokenResult()).claims
    const own = typeof claims.name === 'string' ? claims.name : ''
    return own || (user.emailVerified && user.email ? user.email.toLowerCase() : null)
  }

  const beat = async () => {
    if (stopped || document.visibilityState !== 'visible') return
    name ??= await nameFor().catch(() => null)
    if (!name || stopped) return
    await setDoc(mine, { name, role, seenAt: serverTimestamp() }).catch(() => {})
  }
  const leave = () => void deleteDoc(mine).catch(() => {})

  const stopWatching = onSnapshot(
    collection(db, 'decks', deckId, 'presence'),
    (snapshot) => {
      records = []
      for (const d of snapshot.docs) {
        const data = d.data({ serverTimestamps: 'estimate' })
        const seenAt = (data.seenAt as Timestamp | null)?.toMillis?.() ?? 0
        // Our own record, once the server has stamped it, tells how far apart the two clocks are.
        if (d.id === user.uid && !d.metadata.hasPendingWrites) skew = seenAt - Date.now()
        if (data.role !== 'owner' && data.role !== 'editor' && data.role !== 'guest') continue
        records.push({ uid: d.id, name: String(data.name ?? ''), role: data.role as PresenceRole, seenAt })
      }
      send()
    },
    () => {},
  )

  const onVisibility = () => (document.visibilityState === 'visible' ? void beat() : leave())
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', leave)
  const beating = setInterval(() => void beat(), BEAT_MS)
  const rechecking = setInterval(send, RECHECK_MS)
  void beat()

  return () => {
    stopped = true
    clearInterval(beating)
    clearInterval(rechecking)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', leave)
    stopWatching()
    leave()
  }
}
