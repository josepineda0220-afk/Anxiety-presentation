/**
 * Firestore rules tests. They run against the emulator only:
 *   npm run test:rules
 * which starts it with a demo project id, so they can never reach a real Firebase project.
 */
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  Bytes,
  Timestamp,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore'
import { blankDeck, type Section } from '../../src/data/sections'
import { hashInviteCode, newSalt } from '../../src/sync/inviteCode'
import type { TextBox } from '../../src/deck/deckStore'
import {
  SCHEMA_VERSION,
  boxToData,
  deckToSnapshot,
  encodeSnapshot,
  modelRecordToDoc,
  partDocument,
  sectionToData,
  storedContent,
} from '../../src/sync/schema'

const PROJECT_ID = 'demo-decks'
const DECK_ID = 'deck-1'
const DECK = `decks/${DECK_ID}`
const INDEX = `${DECK}/index/main`

const OWNER = { uid: 'owner-uid', email: 'owner@example.com' }
const EDITOR = { uid: 'editor-uid', email: 'pal@example.com' }
const STRANGER = { uid: 'stranger-uid', email: 'stranger@example.com' }

let env: RulesTestEnvironment

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') },
  })
})

afterAll(async () => {
  await env?.cleanup()
})

beforeEach(async () => {
  await env.clearFirestore()
})

const as = (user: { uid: string; email: string }, verified = true): Firestore =>
  env
    .authenticatedContext(user.uid, { email: user.email, email_verified: verified })
    .firestore() as unknown as Firestore
const owner = () => as(OWNER)
const editor = () => as(EDITOR)
const stranger = () => as(STRANGER)
/** Someone who signed up with the editor's address but never proved they own it. */
const unverified = () => as({ uid: 'sneaky-uid', email: EDITOR.email }, false)
const anonymous = (): Firestore => env.unauthenticatedContext().firestore() as unknown as Firestore

const sampleSection: Section = {
  id: 'sec-1',
  title: 'Introduction',
  backdrop: 'blue',
  slides: [
    { id: 's1', title: 'One', focus: { parts: ['amygdala', 'insula'], paths: [] } },
    { id: 's2', title: 'Two', focus: { parts: [], paths: ['cstc'], pose: { yaw: -0.95, pitch: 0.32 } }, side: 'left' },
  ],
}
const sampleBox: TextBox = {
  id: 'box-1',
  slide: 's1',
  text: 'Hello',
  style: 'title',
  color: 'white',
  look: 'clear',
  x: 0.05,
  y: 0.05,
  width: 44,
}
const sampleSectionData = sectionToData(sampleSection)
const sampleBoxData = boxToData(sampleBox)

const boxDoc = (revision: number, overrides: Record<string, unknown> = {}, uid = OWNER.uid) => ({
  ...partDocument('box', sampleBoxData, null, revision, uid),
  updatedAt: serverTimestamp(),
  ...overrides,
})

const sectionDoc = (revision: number, overrides: Record<string, unknown> = {}, uid = OWNER.uid) => ({
  ...partDocument('section', sampleSectionData, null, revision, uid),
  updatedAt: serverTimestamp(),
  ...overrides,
})

/**
 * The stored slide lists for a section with this many slides, each lighting parts and paths. Every
 * list the sample section has is replaced, so they all line up with `count`.
 */
const slidesOf = (count: number) =>
  ({
    slideSides: Array.from({ length: count }, (_, i) => (i % 4 ? '' : 'left')),
    ...storedContent('section', {
      ...sampleSectionData,
      slides: Array.from({ length: count }, (_, i) => ({
        id: `s${i}`,
        title: `Slide ${i}`,
        focus: {
          parts: ['amygdala', 'insula', 'acc'],
          paths: i % 2 ? ['cstc'] : [],
          ...(i % 3 === 0 && { pose: { yaw: -1.2345, pitch: 0.5, distance: 12.5 } }),
        },
      })),
    }),
  }) as Record<string, string[]>

const indexDoc = (revision: number, overrides: Record<string, unknown> = {}, uid = OWNER.uid) => ({
  schemaVersion: SCHEMA_VERSION,
  revision,
  updatedAt: serverTimestamp(),
  updatedBy: uid,
  sectionOrder: ['sec-1'],
  boxIds: ['box-1'],
  snapshotSeq: 0,
  lastSnapshotAt: serverTimestamp(),
  ...overrides,
})

const cardDoc = (overrides: Record<string, unknown> = {}, user = OWNER) => ({
  schemaVersion: SCHEMA_VERSION,
  revision: 1,
  updatedAt: serverTimestamp(),
  updatedBy: user.uid,
  title: 'My talk',
  ownerUid: user.uid,
  ownerEmail: user.email,
  editorEmails: [],
  linkAccess: 'none',
  model: 'builtin:brain',
  trashed: false,
  createdAt: serverTimestamp(),
  editedAt: serverTimestamp(),
  ...overrides,
})

/** Writes documents as they would already be on the server, past the rules. */
async function seed(docs: Record<string, Record<string, unknown>>) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(db, path), data)
  })
}

const minutesAgo = (minutes: number) => Timestamp.fromMillis(Date.now() - minutes * 60_000)

/** A saved card, shared with EDITOR to edit unless overridden. */
const seedCard = (overrides: Record<string, unknown> = {}, path = DECK) =>
  seed({
    [path]: {
      ...cardDoc({ editorEmails: [EDITOR.email] }),
      revision: 4,
      updatedAt: minutesAgo(30),
      createdAt: minutesAgo(60),
      editedAt: minutesAgo(30),
      ...overrides,
    },
  })

/** A stored index whose last snapshot was some minutes ago. */
const seedIndex = (minutes = 10, overrides: Record<string, unknown> = {}) =>
  seed({
    [INDEX]: {
      ...indexDoc(3),
      updatedAt: minutesAgo(minutes),
      lastSnapshotAt: minutesAgo(minutes),
      snapshotSeq: 2,
      ...overrides,
    },
  })

const versionDoc = (seq: number, overrides: Record<string, unknown> = {}, uid = OWNER.uid) => {
  const { sections, boxes } = blankDeck('Version')
  return {
    schemaVersion: SCHEMA_VERSION,
    revision: 1,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    seq,
    deckRevision: 3,
    sectionCount: 1,
    boxCount: boxes.length,
    deckJson: encodeSnapshot(deckToSnapshot(sections, boxes)),
    ...overrides,
  }
}

/** The batch the app writes for a snapshot: the version, plus the index bump that names it. */
function snapshotBatch(
  db: Firestore,
  seq: number,
  version = versionDoc(seq),
  indexPatch: Record<string, unknown> = {},
  uid = OWNER.uid,
) {
  const batch = writeBatch(db)
  batch.set(doc(db, `${DECK}/versions/${seq}`), version)
  batch.update(doc(db, INDEX), {
    snapshotSeq: seq,
    lastSnapshotAt: serverTimestamp(),
    revision: increment(1),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...indexPatch,
  })
  return batch.commit()
}

/** The card stamp a change to it carries. */
const cardStamp = (uid: string) => ({ revision: increment(1), updatedAt: serverTimestamp(), updatedBy: uid })

describe('making a deck', () => {
  /** What library.createDeck writes: the card, its parts and its index, in one batch. */
  function createBatch(db: Firestore, card = cardDoc(), uid = OWNER.uid, deckId = DECK_ID) {
    const batch = writeBatch(db)
    batch.set(doc(db, `decks/${deckId}`), card)
    batch.set(doc(db, `decks/${deckId}/sections/sec-1`), sectionDoc(1, {}, uid))
    batch.set(doc(db, `decks/${deckId}/boxes/box-1`), boxDoc(1, {}, uid))
    batch.set(doc(db, `decks/${deckId}/index/main`), indexDoc(1, {}, uid))
    return batch.commit()
  }

  it('lets a signed-in person make a deck they own, card and slides in one batch', async () => {
    await assertSucceeds(createBatch(owner()))
  })

  it('accepts a brand-new deck exactly as createBlankDeck builds it', async () => {
    const db = owner()
    const { sections, boxes } = blankDeck('A fresh start')
    const batch = writeBatch(db)
    batch.set(doc(db, DECK), cardDoc({ title: 'A fresh start' }))
    for (const section of sections) {
      batch.set(doc(db, `${DECK}/sections/${section.id}`), {
        ...partDocument('section', sectionToData(section), null, 1, OWNER.uid),
        updatedAt: serverTimestamp(),
      })
    }
    for (const box of boxes) {
      batch.set(doc(db, `${DECK}/boxes/${box.id}`), {
        ...partDocument('box', boxToData(box), null, 1, OWNER.uid),
        updatedAt: serverTimestamp(),
      })
    }
    batch.set(doc(db, INDEX), indexDoc(1, { sectionOrder: sections.map((s) => s.id), boxIds: boxes.map((b) => b.id) }))
    await assertSucceeds(batch.commit())
  })

  it('refuses a deck made out to someone else, or with the wrong email', async () => {
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ ownerUid: STRANGER.uid })))
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ ownerEmail: STRANGER.email })))
  })

  it('refuses a signed-out visitor, and an account whose email is not verified', async () => {
    await assertFails(setDoc(doc(anonymous(), DECK), cardDoc({ updatedBy: 'nobody' })))
    await assertFails(setDoc(doc(unverified(), DECK), cardDoc({}, { uid: 'sneaky-uid', email: EDITOR.email })))
  })

  it('refuses a new deck that starts in the Trash, or a card with stray fields', async () => {
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ trashed: true })))
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ secret: 1 })))
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ linkAccess: 'edit' })))
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ model: 'https://example.com/x.glb' })))
    await assertFails(setDoc(doc(owner(), DECK), cardDoc({ title: '' })))
  })

  it('refuses slides written into someone else’s deck', async () => {
    await seedCard()
    await assertFails(setDoc(doc(stranger(), `${DECK}/boxes/box-9`), boxDoc(1, {}, STRANGER.uid)))
    await assertFails(setDoc(doc(stranger(), INDEX), indexDoc(1, {}, STRANGER.uid)))
  })

  it('refuses a card that takes over an existing deck', async () => {
    await seedCard()
    await assertFails(setDoc(doc(stranger(), DECK), cardDoc({}, STRANGER)))
  })
})

describe('reading', () => {
  beforeEach(async () => {
    await seedIndex()
    await seed({
      [`${DECK}/boxes/box-1`]: { ...boxDoc(1), updatedAt: minutesAgo(1) },
      [`${DECK}/sections/sec-1`]: { ...sectionDoc(1), updatedAt: minutesAgo(1) },
      [`${DECK}/versions/1`]: { ...versionDoc(1), updatedAt: minutesAgo(20) },
    })
  })

  const readAll = (db: Firestore) =>
    Promise.all([
      getDoc(doc(db, DECK)),
      getDoc(doc(db, INDEX)),
      getDoc(doc(db, `${DECK}/sections/sec-1`)),
      getDoc(doc(db, `${DECK}/boxes/box-1`)),
    ])

  it('lets the owner and editors read a private deck, and nobody else', async () => {
    await seedCard()
    await assertSucceeds(readAll(owner()))
    await assertSucceeds(readAll(editor()))
    await assertFails(getDoc(doc(stranger(), DECK)))
    await assertFails(getDoc(doc(stranger(), `${DECK}/boxes/box-1`)))
    await assertFails(getDoc(doc(anonymous(), INDEX)))
    await assertFails(getDoc(doc(unverified(), `${DECK}/sections/sec-1`)))
  })

  it('lets anyone with the link read a deck shared to view or copy', async () => {
    for (const linkAccess of ['view', 'copy']) {
      await seedCard({ linkAccess })
      await assertSucceeds(readAll(anonymous()))
      await assertSucceeds(readAll(stranger()))
    }
  })

  it('hides a deck in the Trash from its link, but not from its owner', async () => {
    await seedCard({ linkAccess: 'view', trashed: true })
    await assertFails(getDoc(doc(anonymous(), DECK)))
    await assertFails(getDoc(doc(anonymous(), `${DECK}/boxes/box-1`)))
    await assertSucceeds(readAll(owner()))
  })

  it('lets only the owner and editors read and list versions, even when the link is shared', async () => {
    await seedCard({ linkAccess: 'copy' })
    await assertFails(getDoc(doc(anonymous(), `${DECK}/versions/1`)))
    await assertFails(getDocs(collection(stranger(), `${DECK}/versions`)))
    await assertSucceeds(getDocs(collection(owner(), `${DECK}/versions`)))
    await assertSucceeds(getDoc(doc(editor(), `${DECK}/versions/1`)))
  })

  it('lets nobody list sections or boxes, not even the owner', async () => {
    await seedCard()
    for (const db of [anonymous(), owner()]) {
      await assertFails(getDocs(collection(db, `${DECK}/sections`)))
      await assertFails(getDocs(collection(db, `${DECK}/boxes`)))
    }
  })

  it('refuses any path outside the decks', async () => {
    await assertFails(getDoc(doc(anonymous(), 'secrets/anything')))
    await assertFails(setDoc(doc(owner(), 'secrets/anything'), { a: 1 }))
    await assertFails(getDoc(doc(owner(), 'presentations/anxiety-deck')))
  })
})

describe('finding one’s decks', () => {
  beforeEach(async () => {
    await seedCard()
    await seedCard({ ownerUid: STRANGER.uid, ownerEmail: STRANGER.email, editorEmails: [] }, 'decks/deck-2')
  })

  it('lists the decks someone owns', async () => {
    const db = owner()
    const found = await assertSucceeds(getDocs(query(collection(db, 'decks'), where('ownerUid', '==', OWNER.uid))))
    expect(found.docs.map((d) => d.id)).toEqual([DECK_ID])
  })

  it('lists the decks shared with someone to edit', async () => {
    const db = editor()
    const found = await assertSucceeds(
      getDocs(query(collection(db, 'decks'), where('editorEmails', 'array-contains', EDITOR.email))),
    )
    expect(found.docs.map((d) => d.id)).toEqual([DECK_ID])
  })

  it('refuses listing every deck, or someone else’s', async () => {
    await assertFails(getDocs(collection(owner(), 'decks')))
    await assertFails(getDocs(query(collection(owner(), 'decks'), where('ownerUid', '==', STRANGER.uid))))
    await assertFails(
      getDocs(query(collection(stranger(), 'decks'), where('editorEmails', 'array-contains', EDITOR.email))),
    )
    await assertFails(getDocs(query(collection(anonymous(), 'decks'), where('linkAccess', '==', 'view'))))
  })

  it('refuses an unverified account that claims an editor’s email', async () => {
    await assertFails(
      getDocs(query(collection(unverified(), 'decks'), where('editorEmails', 'array-contains', EDITOR.email))),
    )
  })
})

describe('changing a card', () => {
  beforeEach(async () => {
    await seedCard()
  })

  it('lets the owner share, unshare, rename and trash the deck', async () => {
    const db = owner()
    const ref = doc(db, DECK)
    await assertSucceeds(updateDoc(ref, { editorEmails: [EDITOR.email, 'b@example.com'], ...cardStamp(OWNER.uid) }))
    await assertSucceeds(updateDoc(ref, { linkAccess: 'copy', ...cardStamp(OWNER.uid) }))
    await assertSucceeds(updateDoc(ref, { title: 'Renamed', ...cardStamp(OWNER.uid) }))
    await assertSucceeds(updateDoc(ref, { trashed: true, ...cardStamp(OWNER.uid) }))
    await assertSucceeds(updateDoc(ref, { trashed: false, ...cardStamp(OWNER.uid) }))
  })

  it('lets an editor rename the deck and mark it edited, and nothing else', async () => {
    const ref = doc(editor(), DECK)
    await assertSucceeds(updateDoc(ref, { title: 'Our talk', ...cardStamp(EDITOR.uid) }))
    await assertSucceeds(updateDoc(ref, { editedAt: serverTimestamp(), ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(ref, { editorEmails: [EDITOR.email, 'friend@example.com'], ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(ref, { linkAccess: 'view', ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(ref, { trashed: true, ...cardStamp(EDITOR.uid) }))
  })

  it('refuses anyone else, including someone adding themselves as an editor', async () => {
    await assertFails(updateDoc(doc(stranger(), DECK), { title: 'Mine now', ...cardStamp(STRANGER.uid) }))
    await assertFails(
      updateDoc(doc(stranger(), DECK), {
        editorEmails: arrayUnion(STRANGER.email),
        ...cardStamp(STRANGER.uid),
      }),
    )
  })

  it('refuses handing the deck to another owner, or rewriting when it was made', async () => {
    const ref = doc(owner(), DECK)
    await assertFails(updateDoc(ref, { ownerUid: STRANGER.uid, ...cardStamp(OWNER.uid) }))
    await assertFails(updateDoc(ref, { ownerEmail: STRANGER.email, ...cardStamp(OWNER.uid) }))
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp(), ...cardStamp(OWNER.uid) }))
  })

  it('refuses editor lists the app would never make', async () => {
    const ref = doc(owner(), DECK)
    const tooMany = Array.from({ length: 21 }, (_, i) => `p${i}@example.com`)
    for (const editorEmails of [tooMany, ['Upper@Example.com'], ['not an email'], ['a@b.com', 'a@b.com'], 'a@b.com']) {
      await assertFails(updateDoc(ref, { editorEmails, ...cardStamp(OWNER.uid) }))
    }
  })

  it('refuses a stale change and a client-chosen edit time', async () => {
    const ref = doc(owner(), DECK)
    await assertFails(
      updateDoc(ref, { title: 'Stale', revision: 4, updatedAt: serverTimestamp(), updatedBy: OWNER.uid }),
    )
    await assertFails(updateDoc(ref, { editedAt: Timestamp.now(), ...cardStamp(OWNER.uid) }))
  })
})

describe('who may write the slides', () => {
  beforeEach(async () => {
    await seedCard()
  })

  it('lets the owner and editors write; the stamp must name the writer', async () => {
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1)))
    await assertSucceeds(setDoc(doc(editor(), `${DECK}/boxes/box-2`), boxDoc(1, {}, EDITOR.uid)))
    await assertFails(setDoc(doc(editor(), `${DECK}/boxes/box-3`), boxDoc(1, {}, OWNER.uid)))
  })

  it('refuses strangers, signed-out visitors and unverified accounts', async () => {
    await assertFails(setDoc(doc(stranger(), `${DECK}/boxes/box-1`), boxDoc(1, {}, STRANGER.uid)))
    await assertFails(setDoc(doc(anonymous(), `${DECK}/boxes/box-1`), boxDoc(1, { updatedBy: 'nobody' })))
    await assertFails(setDoc(doc(unverified(), `${DECK}/boxes/box-1`), boxDoc(1, {}, 'sneaky-uid')))
  })

  it('refuses link viewers, even when the link lets them copy', async () => {
    await seedCard({ linkAccess: 'copy' })
    await assertFails(setDoc(doc(stranger(), `${DECK}/boxes/box-1`), boxDoc(1, {}, STRANGER.uid)))
  })

  it('stops everyone writing to a deck in the Trash', async () => {
    await seedCard({ trashed: true })
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1)))
    await assertFails(setDoc(doc(editor(), `${DECK}/boxes/box-1`), boxDoc(1, {}, EDITOR.uid)))
  })

  it('stops an editor the owner removed', async () => {
    await seedCard({ editorEmails: [] })
    await assertFails(setDoc(doc(editor(), `${DECK}/boxes/box-1`), boxDoc(1, {}, EDITOR.uid)))
  })

  it('refuses a client-chosen updatedAt, or an unknown schema version', async () => {
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1, { updatedAt: Timestamp.now() })))
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1, { schemaVersion: 2 })))
  })

  it('refuses writes to a deck with no card', async () => {
    await assertFails(setDoc(doc(owner(), `decks/no-card/boxes/box-1`), boxDoc(1)))
  })
})

describe('revisions', () => {
  beforeEach(async () => {
    await seedCard()
    await seed({ [`${DECK}/boxes/box-1`]: { ...boxDoc(4), updatedAt: minutesAgo(1) } })
  })

  it('accepts a save that raises the revision by exactly one', async () => {
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(5, { text: 'Edited' })))
  })

  it('refuses stale, older, skipping or fractional revisions', async () => {
    for (const revision of [4, 3, 6, 5.5]) {
      await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(revision, { text: 'Edited' })))
    }
  })

  it('refuses a new box that does not start at revision 1', async () => {
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-2`), boxDoc(2)))
  })

  it('refuses a partial update that leaves the revision alone', async () => {
    await assertFails(updateDoc(doc(owner(), `${DECK}/boxes/box-1`), { text: 'Sneaky', updatedAt: serverTimestamp() }))
  })
})

describe('document shape', () => {
  beforeEach(async () => {
    await seedCard()
  })

  it('refuses an extra field, a missing field, or a wrong type or value', async () => {
    const { look: _look, ...withoutLook } = boxDoc(1) as Record<string, unknown>
    const bad = [{ owner: 'me' }, { x: 'left' }, { style: 'huge' }, { deleted: 'no' }, { x: 1.5 }]
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-1`), withoutLook))
    for (const [i, fields] of bad.entries()) {
      await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-${i}`), boxDoc(1, fields)))
    }
  })

  it('accepts a removed box saved as deleted, since removing is a save, not a delete', async () => {
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1, { deleted: true })))
  })

  it('accepts optional width and length within limits', async () => {
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1, { width: 44, height: 12.5 })))
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-2`), boxDoc(1, { width: 500 })))
  })

  it('accepts lists of mixed sizes and colours, and refuses lists the app would never make', async () => {
    await assertSucceeds(
      setDoc(
        doc(owner(), `${DECK}/boxes/box-1`),
        boxDoc(1, { sizes: 't0-5,h6-15,s4999-5000', colors: 'g0-4,k9-12,w13-14' }),
      ),
    )
    const bad = [
      { sizes: '' },
      { sizes: 5 },
      { sizes: 'x0-1' },
      { sizes: 'h0-1,' },
      { sizes: 'h0-10000' },
      { colors: 'h0-1' },
      { sizes: Array(400).fill('h1000-1001').join(',') },
    ]
    for (const [i, fields] of bad.entries()) {
      await assertFails(setDoc(doc(owner(), `${DECK}/boxes/bad-${i}`), boxDoc(1, fields)))
    }
  })

  it('refuses a document id the app would never make', async () => {
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/${'x'.repeat(65)}`), boxDoc(1)))
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/bad.id`), boxDoc(1)))
  })

  it('accepts a section exactly as the app saves it, with its parts, paths and camera views', async () => {
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/sections/sec-1`), sectionDoc(1)))
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/sections/sec-2`), sectionDoc(1, slidesOf(30))))
  })

  it('accepts part ids of any model, and refuses lists that are malformed or do not line up', async () => {
    const one = slidesOf(1)
    const ok = { ...one, slideParts: ['Wheel_FL,Door-L,mitochondrion_03'] }
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/sections/sec-1`), sectionDoc(1, ok)))
    const bad = [
      { slideParts: ['wheel FL'] },
      { slideParts: ['amygdala,'] },
      { slideParts: ['x'.repeat(40_000)] },
      { slidePaths: ['loop;loop'] },
      { slideTitles: ['a', 'b'] },
      { slideParts: ['wheel/front'] },
      { slideViews: ['left'] },
      { slideViews: ['1,2,3,4'] },
      { slideRegions: ['amygdala'] },
    ]
    for (const [i, fields] of bad.entries()) {
      await assertFails(setDoc(doc(owner(), `${DECK}/sections/bad-${i}`), sectionDoc(1, { ...one, ...fields })))
    }
  })

  it('accepts each slide’s own backdrop, cursor and dots, and refuses values the app would never make', async () => {
    const two = slidesOf(2)
    const own = { ...two, slideBackdrops: ['pink', ''], slideCursors: ['', 'ripple'], slideParticles: ['sparkle', ''] }
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/sections/sec-1`), sectionDoc(1, own)))
    await assertFails(
      setDoc(doc(owner(), `${DECK}/sections/sec-2`), sectionDoc(1, { ...two, slideBackdrops: ['green', ''] })),
    )
    await assertFails(
      setDoc(doc(owner(), `${DECK}/sections/sec-3`), sectionDoc(1, { ...two, slideCursors: ['ripple'] })),
    )
  })

  it('refuses a section with the nested slides field the app keeps in memory', async () => {
    await assertFails(
      setDoc(doc(owner(), `${DECK}/sections/sec-1`), sectionDoc(1, { slides: sampleSectionData.slides })),
    )
  })

  it('checks every slide of the largest section allowed, down to the last one', async () => {
    const thirty = slidesOf(30)
    const badLast = { ...thirty, slideTitles: [...thirty.slideTitles.slice(0, 29), 'x'.repeat(201)] }
    await assertFails(setDoc(doc(owner(), `${DECK}/sections/sec-2`), sectionDoc(1, badLast)))
    const overLines = { ...thirty, slideTitles: [...thirty.slideTitles.slice(0, 29), `one\n${'x'.repeat(200)}`] }
    await assertFails(setDoc(doc(owner(), `${DECK}/sections/sec-3`), sectionDoc(1, overLines)))
  })
})

describe('size caps', () => {
  beforeEach(async () => {
    await seedCard()
  })

  it('accepts text at the limit and refuses text over it, counting characters, not bytes', async () => {
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-1`), boxDoc(1, { text: 'a'.repeat(5000) })))
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-2`), boxDoc(1, { text: 'a'.repeat(5001) })))
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-3`), boxDoc(1, { text: '🧠'.repeat(2500) })))
  })

  it('refuses a section with too many slides, or none, or an oversized title', async () => {
    await assertFails(setDoc(doc(owner(), `${DECK}/sections/sec-1`), sectionDoc(1, slidesOf(31))))
    await assertFails(setDoc(doc(owner(), `${DECK}/sections/sec-2`), sectionDoc(1, slidesOf(0))))
    await assertFails(setDoc(doc(owner(), `${DECK}/sections/sec-3`), sectionDoc(1, { title: 't'.repeat(201) })))
  })

  it('refuses an index with too many boxes or a bad id in its lists', async () => {
    const tooMany = Array.from({ length: 2001 }, (_, i) => `b${i}`)
    for (const boxIds of [tooMany, ['ok', 'not ok'], ['x'.repeat(10_000)], ['dup', 'dup']]) {
      await assertFails(setDoc(doc(owner(), INDEX), indexDoc(1, { boxIds })))
    }
  })

  it('refuses an oversized version', async () => {
    await seedIndex()
    await assertFails(snapshotBatch(owner(), 3, versionDoc(3, { deckJson: 'x'.repeat(900_001) })))
  })
})

describe('the index', () => {
  beforeEach(async () => {
    await seedCard()
  })

  it('lets an editor create it at revision 1 with no versions yet, only as index/main', async () => {
    await assertSucceeds(setDoc(doc(editor(), INDEX), indexDoc(1, {}, EDITOR.uid)))
    await assertFails(setDoc(doc(owner(), `${DECK}/index/other`), indexDoc(1)))
  })

  it('refuses a create that claims a snapshot already happened', async () => {
    await assertFails(setDoc(doc(owner(), INDEX), indexDoc(1, { snapshotSeq: 5 })))
  })

  it('merges list changes through arrayUnion while still raising the revision by one', async () => {
    await seedIndex()
    await assertSucceeds(
      updateDoc(doc(owner(), INDEX), {
        boxIds: arrayUnion('box-2'),
        revision: increment(1),
        updatedAt: serverTimestamp(),
        updatedBy: OWNER.uid,
      }),
    )
  })

  it('lets an editor put the sections in a new order', async () => {
    await seedIndex(10, { sectionOrder: ['sec-1', 'sec-2', 'sec-3'] })
    await assertSucceeds(
      updateDoc(doc(editor(), INDEX), {
        sectionOrder: ['sec-3', 'sec-1', 'sec-2'],
        revision: increment(1),
        updatedAt: serverTimestamp(),
        updatedBy: EDITOR.uid,
      }),
    )
  })

  it('refuses a stale index write, and moving the snapshot bookkeeping without a version', async () => {
    await seedIndex()
    await assertFails(
      updateDoc(doc(owner(), INDEX), {
        boxIds: ['box-2'],
        revision: 3,
        updatedAt: serverTimestamp(),
        updatedBy: OWNER.uid,
      }),
    )
    await assertFails(
      updateDoc(doc(owner(), INDEX), {
        snapshotSeq: 3,
        lastSnapshotAt: serverTimestamp(),
        revision: increment(1),
        updatedAt: serverTimestamp(),
        updatedBy: OWNER.uid,
      }),
    )
  })
})

describe('snapshot timing', () => {
  beforeEach(async () => {
    await seedCard()
  })

  it('saves a version once 5 minutes have passed since the last one, by the owner or an editor', async () => {
    await seedIndex(5)
    await assertSucceeds(snapshotBatch(editor(), 3, versionDoc(3, {}, EDITOR.uid), {}, EDITOR.uid))
  })

  it('refuses a version 1 minute after the last one', async () => {
    await seedIndex(1)
    await assertFails(snapshotBatch(owner(), 3))
  })

  it('refuses a version on its own, without the index bump', async () => {
    await seedIndex()
    await assertFails(setDoc(doc(owner(), `${DECK}/versions/3`), versionDoc(3)))
  })

  it('refuses a version whose number is not the next one, or a second one right after the first', async () => {
    await seedIndex()
    await assertFails(snapshotBatch(owner(), 5))
    await assertFails(snapshotBatch(owner(), 3, versionDoc(4)))
    await assertSucceeds(snapshotBatch(owner(), 3))
    await assertFails(snapshotBatch(owner(), 4))
  })

  it('refuses a version from someone who may not edit', async () => {
    await seedIndex()
    await assertFails(snapshotBatch(stranger(), 3, versionDoc(3, {}, STRANGER.uid), {}, STRANGER.uid))
  })
})

describe('nothing can be deleted or rewritten', () => {
  beforeEach(async () => {
    await seedCard()
    await seedIndex()
    await seed({
      [`${DECK}/boxes/box-1`]: { ...boxDoc(1), updatedAt: minutesAgo(1) },
      [`${DECK}/sections/sec-1`]: { ...sectionDoc(1), updatedAt: minutesAgo(1) },
      [`${DECK}/versions/2`]: { ...versionDoc(2), updatedAt: minutesAgo(20) },
    })
  })

  it('refuses deleting the card, a box, a section, the index or a version, even for the owner', async () => {
    const db = owner()
    for (const path of [DECK, INDEX, `${DECK}/boxes/box-1`, `${DECK}/sections/sec-1`, `${DECK}/versions/2`]) {
      await assertFails(deleteDoc(doc(db, path)))
    }
  })

  it('refuses editing a saved version', async () => {
    await assertFails(setDoc(doc(owner(), `${DECK}/versions/2`), versionDoc(2, { revision: 2, deckJson: '{}' })))
    await assertFails(updateDoc(doc(owner(), `${DECK}/versions/2`), { deckJson: '{}' }))
  })
})

describe('restoring a version', () => {
  it('writes the restored parts as new revisions in one batch, leaving history alone', async () => {
    await seedCard()
    await seedIndex()
    await seed({
      [`${DECK}/boxes/box-1`]: { ...boxDoc(7, { text: 'Current' }), updatedAt: minutesAgo(1) },
      [`${DECK}/versions/2`]: { ...versionDoc(2), updatedAt: minutesAgo(20) },
    })
    const db = editor()
    const batch = writeBatch(db)
    batch.set(doc(db, `${DECK}/boxes/box-1`), boxDoc(8, { text: 'From version 2' }, EDITOR.uid))
    batch.update(doc(db, INDEX), {
      sectionOrder: ['sec-1'],
      boxIds: ['box-1'],
      revision: increment(1),
      updatedAt: serverTimestamp(),
      updatedBy: EDITOR.uid,
    })
    await assertSucceeds(batch.commit())
    const version = await getDoc(doc(db, `${DECK}/versions/2`))
    expect(version.exists()).toBe(true)
  })

  it('writes a large restore: hundreds of parts in one batch, each checked against the card', async () => {
    await seedCard()
    await seedIndex()
    const db = owner()
    const batch = writeBatch(db)
    const ids = Array.from({ length: 300 }, (_, i) => `box-${i}`)
    for (const id of ids) batch.set(doc(db, `${DECK}/boxes/${id}`), boxDoc(1))
    batch.update(doc(db, INDEX), {
      boxIds: ids,
      revision: increment(1),
      updatedAt: serverTimestamp(),
      updatedBy: OWNER.uid,
    })
    await assertSucceeds(batch.commit())
  })
})

describe('a deck’s 3D model', () => {
  const MODEL = `${DECK}/models/m1`
  const parts = [
    { id: 'n0', node: 'Body', label: '', color: '' },
    { id: 'n3', node: 'Wheel_FL', label: 'Front wheel', color: '#ff6a2b' },
  ]
  const modelDoc = (overrides: Record<string, unknown> = {}, uid = OWNER.uid, revision = 1) => ({
    schemaVersion: SCHEMA_VERSION,
    revision,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...modelRecordToDoc({
      kind: 'uploaded',
      name: 'rover.glb',
      format: 'glb',
      byteLength: 2000,
      chunkCount: 2,
      parts,
      onboarded: false,
    }),
    ...overrides,
  })
  const chunkDoc = (uid = OWNER.uid, size = 1000) => ({
    schemaVersion: SCHEMA_VERSION,
    revision: 1,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    data: Bytes.fromUint8Array(new Uint8Array(size)),
  })
  const brainDoc = (uid = OWNER.uid, revision = 1) => ({
    schemaVersion: SCHEMA_VERSION,
    revision,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    ...modelRecordToDoc({
      kind: 'builtin',
      name: 'Brain',
      format: '',
      byteLength: 0,
      chunkCount: 0,
      parts: [{ id: 'amygdala', node: 'amygdala', label: 'Alarm centre', color: '' }],
      onboarded: true,
    }),
  })
  /** An uploaded model already saved: its two pieces and its record. */
  const seedModel = (overrides: Record<string, unknown> = {}) =>
    seed({
      [`${MODEL}/chunks/0`]: { ...chunkDoc(), updatedAt: minutesAgo(5) },
      [`${MODEL}/chunks/1`]: { ...chunkDoc(), updatedAt: minutesAgo(5) },
      [MODEL]: { ...modelDoc(), updatedAt: minutesAgo(5), ...overrides },
    })

  it('lets the owner and editors save a model file in pieces, then its record', async () => {
    await seedCard()
    for (const [db, uid] of [
      [owner(), OWNER.uid],
      [editor(), EDITOR.uid],
    ] as const) {
      const path = `${DECK}/models/m-${uid}`
      await assertSucceeds(setDoc(doc(db, `${path}/chunks/0`), chunkDoc(uid)))
      await assertSucceeds(setDoc(doc(db, `${path}/chunks/1`), chunkDoc(uid)))
      await assertSucceeds(setDoc(doc(db, path), modelDoc({}, uid)))
    }
  })

  it('refuses a record before its file is saved, and pieces added after it', async () => {
    await seedCard()
    await assertFails(setDoc(doc(owner(), MODEL), modelDoc()))
    await seedModel()
    await assertFails(setDoc(doc(owner(), `${MODEL}/chunks/2`), chunkDoc()))
  })

  it('refuses pieces that are too big, numbered past the limit, or changed later', async () => {
    await seedCard()
    await assertFails(setDoc(doc(owner(), `${MODEL}/chunks/0`), chunkDoc(OWNER.uid, 921601)))
    await assertFails(setDoc(doc(owner(), `${MODEL}/chunks/30`), chunkDoc()))
    await assertFails(setDoc(doc(owner(), `${MODEL}/chunks/x`), chunkDoc()))
    await seedModel()
    await assertFails(setDoc(doc(owner(), `${MODEL}/chunks/0`), chunkDoc()))
  })

  it('refuses strangers and link viewers, but lets link viewers read the model', async () => {
    await seedCard({ linkAccess: 'view' })
    await assertFails(setDoc(doc(stranger(), `${MODEL}/chunks/0`), chunkDoc(STRANGER.uid)))
    await seedModel()
    await assertSucceeds(getDoc(doc(stranger(), MODEL)))
    await assertSucceeds(getDoc(doc(stranger(), `${MODEL}/chunks/1`)))
    await assertFails(updateDoc(doc(stranger(), MODEL), { onboarded: true, ...cardStamp(STRANGER.uid) }))
  })

  it('lets editors rename parts and recolour them, but never swap the file or its parts', async () => {
    await seedCard()
    await seedModel()
    const db = editor()
    const labels = { partLabels: ['Body', 'Front left wheel'], partColors: ['#22dcc0', ''], onboarded: true }
    await assertSucceeds(updateDoc(doc(db, MODEL), { ...labels, ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(doc(db, MODEL), { byteLength: 3000, ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(doc(db, MODEL), { partIds: ['n0', 'n9'], ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(doc(db, MODEL), { partLabels: ['Only one'], ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(doc(db, MODEL), { partColors: ['red', ''], ...cardStamp(EDITOR.uid) }))
  })

  it('keeps the brain’s names under its own id, with no file', async () => {
    await seedCard()
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/models/brain`), brainDoc()))
    await assertFails(setDoc(doc(owner(), `${DECK}/models/other`), brainDoc()))
    await assertFails(setDoc(doc(owner(), `${DECK}/models/brain2`), { ...brainDoc(), chunkCount: 1 }))
  })

  it('lets editors switch the deck to a model it holds, and back to the brain', async () => {
    await seedCard()
    await seedModel()
    const db = editor()
    await assertSucceeds(updateDoc(doc(db, DECK), { model: 'uploaded:m1', ...cardStamp(EDITOR.uid) }))
    await assertSucceeds(updateDoc(doc(db, DECK), { model: 'builtin:brain', ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(doc(db, DECK), { model: 'uploaded:missing', ...cardStamp(EDITOR.uid) }))
    await assertFails(updateDoc(doc(stranger(), DECK), { model: 'uploaded:m1', ...cardStamp(STRANGER.uid) }))
  })
})

describe('guests with the guest link', () => {
  const GUEST = 'guest-uid'
  const GUEST2 = 'guest2-uid'
  const LINK = 'link-1'
  const CODE = '7KQ4MZ2X9TRBWH6F'
  const SECRET = `${DECK}/inviteSecrets/${LINK}`

  /** An anonymous account, as signInAnonymously makes: no email, provider 'anonymous'. */
  const guestAs = (uid: string): Firestore =>
    env.authenticatedContext(uid, { firebase: { sign_in_provider: 'anonymous' } }).firestore() as unknown as Firestore
  const guest = () => guestAs(GUEST)
  /** A signed-in account with no email that isn't anonymous, such as a phone number. */
  const noEmail = () => env.authenticatedContext('phone-uid', {}).firestore() as unknown as Firestore

  /** A guest link as createGuestLink leaves it. */
  async function seedLink(id = LINK, code = CODE) {
    const salt = newSalt()
    const hash = await hashInviteCode(salt, code)
    await seed({
      [`${DECK}/invites/${id}`]: { createdBy: OWNER.uid, createdAt: minutesAgo(5) },
      [`${DECK}/inviteSecrets/${id}`]: { salt, hash: Bytes.fromUint8Array(hash) },
    })
  }

  type Part = 'join' | 'guest' | 'card'

  /** What joinDeck writes, or some of it. */
  function join(
    db: Firestore,
    uid: string,
    {
      code = CODE,
      linkId = LINK,
      name = 'Sam' as unknown,
      parts = ['join', 'guest', 'card'] as Part[],
      guestUids = arrayUnion(uid) as unknown,
    } = {},
  ) {
    const batch = writeBatch(db)
    if (parts.includes('join')) batch.set(doc(db, `${DECK}/joins/${uid}`), { inviteId: linkId, proof: code })
    if (parts.includes('guest')) {
      batch.set(doc(db, `${DECK}/guests/${uid}`), { inviteId: linkId, name, joinedAt: serverTimestamp() })
    }
    if (parts.includes('card')) batch.update(doc(db, DECK), { ...cardStamp(uid), guestUids })
    return batch.commit()
  }

  /** What createGuestLink writes. */
  async function makeLink(db: Firestore, uid: string, { id = 'link-2', withSecret = true } = {}) {
    const salt = newSalt()
    const batch = writeBatch(db)
    batch.set(doc(db, `${DECK}/invites/${id}`), { createdBy: uid, createdAt: serverTimestamp() })
    if (withSecret) {
      batch.set(doc(db, `${DECK}/inviteSecrets/${id}`), {
        salt,
        hash: Bytes.fromUint8Array(await hashInviteCode(salt, CODE)),
      })
    }
    return batch.commit()
  }

  beforeEach(async () => {
    await seedCard()
    await seedIndex()
  })

  it('lets a guest join with the password and their name, then read and edit the deck', async () => {
    await seedLink()
    await assertFails(getDoc(doc(guest(), DECK)))
    await assertSucceeds(join(guest(), GUEST))
    await assertSucceeds(getDoc(doc(guest(), DECK)))
    await assertSucceeds(getDoc(doc(guest(), INDEX)))
    await assertSucceeds(setDoc(doc(guest(), `${DECK}/boxes/box-9`), boxDoc(1, {}, GUEST)))
    await assertSucceeds(updateDoc(doc(guest(), DECK), { title: 'Our talk', ...cardStamp(GUEST) }))
  })

  it('lets the same link and password be used again, by more devices and more people', async () => {
    await seedLink()
    await assertSucceeds(join(guest(), GUEST))
    await assertSucceeds(join(guestAs(GUEST2), GUEST2, { name: 'Sam' }))
    await assertSucceeds(join(guestAs('guest3-uid'), 'guest3-uid', { name: 'Robin' }))
  })

  it('lets a device delete its join record, so the password isn’t kept', async () => {
    await seedLink()
    await assertSucceeds(join(guest(), GUEST))
    await assertSucceeds(deleteDoc(doc(guest(), `${DECK}/joins/${GUEST}`)))
    await assertFails(deleteDoc(doc(guestAs(GUEST2), `${DECK}/guests/${GUEST}`)))
  })

  it('never lets anyone read the password’s hash or a join record', async () => {
    await seedLink()
    await assertSucceeds(join(guest(), GUEST))
    for (const db of [owner(), editor(), guest(), stranger(), anonymous()]) {
      await assertFails(getDoc(doc(db, SECRET)))
      await assertFails(getDocs(collection(db, `${DECK}/inviteSecrets`)))
      await assertFails(getDoc(doc(db, `${DECK}/joins/${GUEST}`)))
      await assertFails(getDocs(collection(db, `${DECK}/joins`)))
    }
  })

  it('refuses a wrong password', async () => {
    await seedLink()
    await assertFails(join(guest(), GUEST, { code: 'ZZZZZZZZZZZZZZZZ' }))
    await assertFails(join(guest(), GUEST, { code: CODE.toLowerCase() }))
    await assertFails(join(guest(), GUEST, { code: `${CODE}0` }))
    await assertSucceeds(join(guest(), GUEST))
  })

  it('refuses a link that was reset or turned off', async () => {
    await seedLink()
    const db = owner()
    const batch = writeBatch(db)
    batch.delete(doc(db, `${DECK}/invites/${LINK}`))
    batch.delete(doc(db, SECRET))
    await assertSucceeds(batch.commit())
    await assertFails(join(guest(), GUEST))
  })

  it('refuses the password of another link, and another deck’s link', async () => {
    await seedLink()
    await seedLink('link-other', 'ABCDEFGHJKMNPQRS')
    await assertFails(join(guest(), GUEST, { linkId: 'link-other' }))
    await assertSucceeds(join(guest(), GUEST, { linkId: 'link-other', code: 'ABCDEFGHJKMNPQRS' }))
  })

  it('refuses joining a deck in the Trash', async () => {
    await seedCard({ trashed: true })
    await seedLink()
    await assertFails(join(guest(), GUEST))
  })

  it('refuses joining without a name, or with one that isn’t a single short line', async () => {
    await seedLink()
    for (const name of ['', '   ', 'x'.repeat(41), 'two\nlines', 42]) {
      await assertFails(join(guest(), GUEST, { name }))
    }
  })

  it('refuses a join that leaves out any of its three writes', async () => {
    await seedLink()
    for (const parts of [['join', 'guest'], ['join', 'card'], ['guest', 'card'], ['card'], ['guest']] as Part[][]) {
      await assertFails(join(guest(), GUEST, { parts }))
    }
    await assertSucceeds(join(guest(), GUEST))
  })

  it('lets a guest add only themselves to the card', async () => {
    await seedLink()
    await assertFails(join(guest(), GUEST, { guestUids: arrayUnion('someone-else') }))
    await assertFails(join(guest(), GUEST, { guestUids: arrayUnion(GUEST, 'someone-else') }))
    await assertFails(join(guest(), GUEST, { guestUids: [] }))
  })

  it('refuses a Google account or a signed-out visitor joining as a guest', async () => {
    await seedLink()
    await assertFails(join(stranger(), STRANGER.uid))
    await assertFails(join(anonymous(), 'nobody'))
  })

  it('refuses a guest who skips the password and adds themselves', async () => {
    await seedLink()
    await assertFails(updateDoc(doc(guest(), DECK), { ...cardStamp(GUEST), guestUids: arrayUnion(GUEST) }))
    await assertFails(
      setDoc(doc(guest(), `${DECK}/guests/${GUEST}`), { inviteId: LINK, name: 'Sam', joinedAt: serverTimestamp() }),
    )
  })

  it('refuses a removed guest using a join record left behind', async () => {
    await seedLink()
    await assertSucceeds(join(guest(), GUEST))
    // The owner removes the guest's device, but its join record somehow stayed.
    const db = owner()
    const batch = writeBatch(db)
    batch.update(doc(db, DECK), { guestUids: [], ...cardStamp(OWNER.uid) })
    batch.delete(doc(db, `${DECK}/guests/${GUEST}`))
    await assertSucceeds(batch.commit())
    const g = guest()
    const back = writeBatch(g)
    back.set(doc(g, `${DECK}/guests/${GUEST}`), { inviteId: LINK, name: 'Sam', joinedAt: serverTimestamp() })
    back.update(doc(g, DECK), { ...cardStamp(GUEST), guestUids: arrayUnion(GUEST) })
    await assertFails(back.commit())
  })

  it('lets a removed guest join again while the link is on, and not once it is reset', async () => {
    await seedLink()
    await assertSucceeds(join(guest(), GUEST))
    const db = owner()
    const remove = writeBatch(db)
    remove.update(doc(db, DECK), { guestUids: [], ...cardStamp(OWNER.uid) })
    remove.delete(doc(db, `${DECK}/guests/${GUEST}`))
    remove.delete(doc(db, `${DECK}/joins/${GUEST}`))
    await assertSucceeds(remove.commit())
    await assertSucceeds(join(guest(), GUEST))

    const reset = writeBatch(db)
    reset.update(doc(db, DECK), { guestUids: [], ...cardStamp(OWNER.uid) })
    reset.delete(doc(db, `${DECK}/guests/${GUEST}`))
    reset.delete(doc(db, `${DECK}/joins/${GUEST}`))
    reset.delete(doc(db, `${DECK}/invites/${LINK}`))
    reset.delete(doc(db, SECRET))
    await assertSucceeds(reset.commit())
    await assertFails(join(guest(), GUEST))
  })

  it('lets guests edit like editors, but not change who the deck is shared with', async () => {
    await seedCard({ editorEmails: [EDITOR.email], guestUids: [GUEST, GUEST2] })
    const db = guest()
    await assertSucceeds(updateDoc(doc(db, DECK), { title: 'Renamed', ...cardStamp(GUEST) }))
    await assertFails(updateDoc(doc(db, DECK), { editorEmails: [], ...cardStamp(GUEST) }))
    await assertFails(updateDoc(doc(db, DECK), { linkAccess: 'view', ...cardStamp(GUEST) }))
    await assertFails(updateDoc(doc(db, DECK), { trashed: true, ...cardStamp(GUEST) }))
    await assertFails(updateDoc(doc(db, DECK), { guestUids: [GUEST], ...cardStamp(GUEST) }))
    await assertSucceeds(getDocs(collection(db, `${DECK}/versions`)))
  })

  it('never lets a guest, or any account without an email, make a deck', async () => {
    for (const [db, uid] of [
      [guest(), GUEST],
      [noEmail(), 'phone-uid'],
    ] as const) {
      await assertFails(setDoc(doc(db, 'decks/deck-new'), cardDoc({}, { uid, email: '' })))
    }
  })

  it('lets the owner remove guests but never add one', async () => {
    await seedCard({ guestUids: [GUEST, GUEST2] })
    await assertFails(updateDoc(doc(owner(), DECK), { guestUids: [GUEST, GUEST2, 'new-uid'], ...cardStamp(OWNER.uid) }))
    await assertFails(updateDoc(doc(editor(), DECK), { guestUids: [GUEST2], ...cardStamp(EDITOR.uid) }))
    await assertSucceeds(updateDoc(doc(owner(), DECK), { guestUids: [GUEST2], ...cardStamp(OWNER.uid) }))
    await assertFails(getDoc(doc(guest(), DECK)))
    await assertFails(setDoc(doc(guest(), `${DECK}/boxes/box-9`), boxDoc(1, {}, GUEST)))
    await assertSucceeds(getDoc(doc(guestAs(GUEST2), DECK)))
  })

  it('lets a guest find their decks, and only theirs', async () => {
    await seedCard({ guestUids: [GUEST] })
    await assertSucceeds(getDocs(query(collection(guest(), 'decks'), where('guestUids', 'array-contains', GUEST))))
    await assertFails(getDocs(query(collection(guest(), 'decks'), where('guestUids', 'array-contains', GUEST2))))
    await assertFails(getDocs(query(collection(guestAs(GUEST2), 'decks'), where('guestUids', 'array-contains', GUEST))))
  })

  it('caps guests at 30 devices', async () => {
    await seedCard({ guestUids: Array.from({ length: 30 }, (_, i) => `g${i}`) })
    await seedLink()
    await assertFails(join(guest(), GUEST))
  })

  it('lets only the owner make a guest link, always with its secret', async () => {
    await seedCard({ guestUids: [GUEST] })
    await assertFails(makeLink(editor(), EDITOR.uid))
    await assertFails(makeLink(guest(), GUEST))
    await assertFails(makeLink(stranger(), STRANGER.uid))
    await assertFails(makeLink(owner(), OWNER.uid, { withSecret: false }))
    await assertSucceeds(makeLink(owner(), OWNER.uid))
  })

  it('refuses a secret with a weak salt, a wrong-size hash or extra fields, and never lets it change', async () => {
    const db = owner()
    const write = (secret: Record<string, unknown>) => {
      const batch = writeBatch(db)
      batch.set(doc(db, `${DECK}/invites/link-3`), { createdBy: OWNER.uid, createdAt: serverTimestamp() })
      batch.set(doc(db, `${DECK}/inviteSecrets/link-3`), {
        salt: newSalt(),
        hash: Bytes.fromUint8Array(new Uint8Array(32)),
        ...secret,
      })
      return batch.commit()
    }
    await assertFails(write({ salt: 'short' }))
    await assertFails(write({ hash: Bytes.fromUint8Array(new Uint8Array(16)) }))
    await assertFails(write({ proof: CODE }))
    await assertSucceeds(write({}))
    await assertFails(updateDoc(doc(db, `${DECK}/inviteSecrets/link-3`), { salt: newSalt() }))
  })

  it('lets members see the link and guests, and only the owner remove them', async () => {
    await seedLink()
    await assertSucceeds(join(guest(), GUEST))
    for (const db of [owner(), editor(), guest()]) {
      await assertSucceeds(getDocs(collection(db, `${DECK}/invites`)))
      await assertSucceeds(getDocs(collection(db, `${DECK}/guests`)))
    }
    await assertFails(getDocs(collection(stranger(), `${DECK}/invites`)))
    await assertFails(getDocs(collection(stranger(), `${DECK}/guests`)))
    await assertFails(deleteDoc(doc(guest(), `${DECK}/guests/${GUEST}`)))
    await assertFails(deleteDoc(doc(editor(), `${DECK}/invites/${LINK}`)))
    await assertFails(deleteDoc(doc(editor(), SECRET)))
    await assertFails(deleteDoc(doc(editor(), `${DECK}/joins/${GUEST}`)))

    // What removeGuest writes.
    const db = owner()
    const batch = writeBatch(db)
    batch.update(doc(db, DECK), { guestUids: [], ...cardStamp(OWNER.uid) })
    batch.delete(doc(db, `${DECK}/guests/${GUEST}`))
    batch.delete(doc(db, `${DECK}/joins/${GUEST}`))
    await assertSucceeds(batch.commit())
    await assertFails(getDoc(doc(guest(), DECK)))
  })
})

describe('who is online', () => {
  const GUEST = 'guest-uid'
  const PRESENCE = (uid: string) => `${DECK}/presence/${uid}`
  /** A Google account's sign-in carries its name. */
  const named = (user: { uid: string; email: string }, name: string): Firestore =>
    env
      .authenticatedContext(user.uid, { email: user.email, email_verified: true, name })
      .firestore() as unknown as Firestore
  const guest = (): Firestore =>
    env.authenticatedContext(GUEST, { firebase: { sign_in_provider: 'anonymous' } }).firestore() as unknown as Firestore
  const here = (db: Firestore, uid: string, name: unknown, role: unknown, extra: Record<string, unknown> = {}) =>
    setDoc(doc(db, PRESENCE(uid)), { name, role, seenAt: serverTimestamp(), ...extra })

  beforeEach(async () => {
    await seedCard({ guestUids: [GUEST] })
    await seed({ [`${DECK}/guests/${GUEST}`]: { inviteId: 'link-1', name: 'Sam', joinedAt: minutesAgo(5) } })
  })

  it('lets each member say they are here, under their own name and role', async () => {
    await assertSucceeds(here(named(OWNER, 'Olivia Owner'), OWNER.uid, 'Olivia Owner', 'owner'))
    await assertSucceeds(here(named(EDITOR, 'Pat Pal'), EDITOR.uid, 'Pat Pal', 'editor'))
    await assertSucceeds(here(guest(), GUEST, 'Sam', 'guest'))
    // Again, as the half-minute beat does.
    await assertSucceeds(here(guest(), GUEST, 'Sam', 'guest'))
  })

  it('uses the email when the account has no name', async () => {
    await assertSucceeds(here(editor(), EDITOR.uid, EDITOR.email, 'editor'))
    await assertFails(here(editor(), EDITOR.uid, 'Pat Pal', 'editor'))
  })

  it('refuses another name, another role or another person’s record', async () => {
    await assertFails(here(named(EDITOR, 'Pat Pal'), EDITOR.uid, 'Olivia Owner', 'editor'))
    await assertFails(here(named(EDITOR, 'Pat Pal'), EDITOR.uid, 'Pat Pal', 'owner'))
    await assertFails(here(guest(), GUEST, 'Olivia Owner', 'guest'))
    await assertFails(here(guest(), GUEST, 'Sam', 'editor'))
    await assertFails(here(named(EDITOR, 'Pat Pal'), OWNER.uid, 'Pat Pal', 'editor'))
  })

  it('refuses a made-up time or extra fields', async () => {
    const db = named(OWNER, 'Olivia Owner')
    await assertFails(
      setDoc(doc(db, PRESENCE(OWNER.uid)), { name: 'Olivia Owner', role: 'owner', seenAt: minutesAgo(-60) }),
    )
    await assertFails(here(db, OWNER.uid, 'Olivia Owner', 'owner', { photo: 'x' }))
  })

  it('refuses anyone who isn’t a member, and a deck in the Trash', async () => {
    await assertFails(here(named(STRANGER, 'Stan'), STRANGER.uid, 'Stan', 'editor'))
    await assertFails(here(anonymous(), 'nobody', 'Nobody', 'guest'))
    await seedCard({ guestUids: [GUEST], linkAccess: 'view' })
    await assertFails(here(named(STRANGER, 'Stan'), STRANGER.uid, 'Stan', 'editor'))
    await seedCard({ guestUids: [GUEST], trashed: true })
    await assertFails(here(named(OWNER, 'Olivia Owner'), OWNER.uid, 'Olivia Owner', 'owner'))
  })

  it('shows members who is here, and nobody else', async () => {
    await assertSucceeds(here(guest(), GUEST, 'Sam', 'guest'))
    for (const db of [owner(), editor(), guest()]) await assertSucceeds(getDocs(collection(db, `${DECK}/presence`)))
    await assertFails(getDocs(collection(stranger(), `${DECK}/presence`)))
    await seedCard({ guestUids: [GUEST], linkAccess: 'view' })
    await assertFails(getDocs(collection(stranger(), `${DECK}/presence`)))
  })

  it('lets each person clear their own record, and the owner clear anyone’s', async () => {
    await assertSucceeds(here(guest(), GUEST, 'Sam', 'guest'))
    await assertSucceeds(here(named(EDITOR, 'Pat Pal'), EDITOR.uid, 'Pat Pal', 'editor'))
    await assertFails(deleteDoc(doc(editor(), PRESENCE(GUEST))))
    await assertFails(deleteDoc(doc(stranger(), PRESENCE(GUEST))))
    await assertSucceeds(deleteDoc(doc(guest(), PRESENCE(GUEST))))
    await assertSucceeds(deleteDoc(doc(owner(), PRESENCE(EDITOR.uid))))
  })

  it('stops a removed guest saying they are here', async () => {
    await seedCard({ guestUids: [] })
    await assertFails(here(guest(), GUEST, 'Sam', 'guest'))
  })
})

describe('images', () => {
  const IMAGE = `${DECK}/images/img-1`
  const GUEST = 'guest-uid'
  const guest = (): Firestore =>
    env.authenticatedContext(GUEST, { firebase: { sign_in_provider: 'anonymous' } }).firestore() as unknown as Firestore
  const imageDoc = (uid = OWNER.uid, overrides: Record<string, unknown> = {}, size = 1000) => ({
    schemaVersion: SCHEMA_VERSION,
    revision: 1,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
    type: 'image/webp',
    width: 1600,
    height: 900,
    data: Bytes.fromUint8Array(new Uint8Array(size)),
    ...overrides,
  })

  it('lets the owner, editors and guests add one, and nobody else', async () => {
    await seedCard({ guestUids: [GUEST] })
    await assertSucceeds(setDoc(doc(owner(), IMAGE), imageDoc()))
    await assertSucceeds(setDoc(doc(editor(), `${DECK}/images/img-2`), imageDoc(EDITOR.uid)))
    await assertSucceeds(setDoc(doc(guest(), `${DECK}/images/img-3`), imageDoc(GUEST)))
    await assertFails(setDoc(doc(stranger(), `${DECK}/images/img-4`), imageDoc(STRANGER.uid)))
    await assertFails(setDoc(doc(anonymous(), `${DECK}/images/img-5`), imageDoc('nobody')))
    await assertFails(setDoc(doc(unverified(), `${DECK}/images/img-6`), imageDoc('sneaky-uid')))
  })

  it('adds none to a deck in the Trash', async () => {
    await seedCard({ trashed: true })
    await assertFails(setDoc(doc(owner(), IMAGE), imageDoc()))
  })

  it('lets whoever may read the deck see its images', async () => {
    await seedCard({ linkAccess: 'view' })
    await seed({ [IMAGE]: { ...imageDoc(), updatedAt: minutesAgo(1) } })
    await assertSucceeds(getDoc(doc(anonymous(), IMAGE)))
    await assertSucceeds(getDoc(doc(editor(), IMAGE)))
    await seedCard()
    await assertFails(getDoc(doc(stranger(), IMAGE)))
    await assertFails(getDocs(collection(owner(), `${DECK}/images`)))
  })

  it('never lets an image be changed or removed, not even by the owner', async () => {
    await seedCard()
    await seed({ [IMAGE]: { ...imageDoc(), updatedAt: minutesAgo(1) } })
    await assertFails(setDoc(doc(owner(), IMAGE), imageDoc(OWNER.uid, { revision: 2 })))
    await assertFails(setDoc(doc(owner(), IMAGE), imageDoc()))
    await assertFails(deleteDoc(doc(owner(), IMAGE)))
  })

  it('accepts only pictures a browser shows as images, in one document of up to 900 KB', async () => {
    await seedCard()
    await assertSucceeds(setDoc(doc(owner(), IMAGE), imageDoc(OWNER.uid, {}, 921600)))
    const refused: [Record<string, unknown>, number?][] = [
      [{}, 921601],
      [{}, 0],
      [{ type: 'image/svg+xml' }],
      [{ type: 'text/html' }],
      [{ width: 0 }],
      [{ height: 4097 }],
      [{ width: 12.5 }],
      [{ data: 'not bytes' }],
      [{ caption: 'extra field' }],
      [{ updatedBy: EDITOR.uid }],
    ]
    for (const [i, [overrides, size]] of refused.entries()) {
      await assertFails(setDoc(doc(owner(), `${DECK}/images/bad-${i}`), imageDoc(OWNER.uid, overrides, size)))
    }
    await assertFails(setDoc(doc(owner(), `${DECK}/images/bad.id`), imageDoc()))
  })

  it('lets a box show an image, and line its text up in the middle or on the right', async () => {
    await seedCard()
    const picture = { text: '', image: 'img-1', width: 30, height: 16.88 }
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/pic-1`), boxDoc(1, picture)))
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/pic-2`), boxDoc(1, { ...picture, image: 'bad/id' })))
    await assertFails(setDoc(doc(owner(), `${DECK}/boxes/pic-3`), boxDoc(1, { ...picture, image: 7 })))
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-2`), boxDoc(1, { align: 'center' })))
    await assertSucceeds(setDoc(doc(owner(), `${DECK}/boxes/box-3`), boxDoc(1, { align: 'right' })))
    for (const align of ['left', 'justify', 1]) {
      await assertFails(setDoc(doc(owner(), `${DECK}/boxes/box-${String(align)}`), boxDoc(1, { align })))
    }
  })
})
