# Architecture

The app is a single-page React application. A WebGL stage draws the model and backdrop, a DOM layer on top holds the
home screen or the open deck's slide text and editing tools, and a sync layer keeps each open deck in step with
Cloud Firestore.

## Layers

```text
┌───────────────────────────────────────────────┐
│  Dialogs: sharing, conflicts, version history │  src/app/ShareDialog.tsx, src/deck/SyncDialogs.tsx
├───────────────────────────────────────────────┤
│  Home screen (My decks) or deck bar + notices │  src/app/HomeScreen.tsx, src/app/DeckScreen.tsx
├───────────────────────────────────────────────┤
│  Snow overlay (2D canvas, Red & Green only)    │  src/deck/SnowCover.tsx
├───────────────────────────────────────────────┤
│  Toolbar dock (input mode)                     │  src/deck/toolbar/
├───────────────────────────────────────────────┤
│  Text layer: one layer per slide, text boxes   │  src/deck/TextLayer.tsx, TextBox.tsx
├───────────────────────────────────────────────┤
│  WebGL stage: model, backdrop, effects         │  src/stage/
└───────────────────────────────────────────────┘
```

Every layer is fixed to the layout viewport. Code that converts between pixels and layout positions uses
`layoutViewport()` and `unitPx()` from `src/viewport.ts`, not `window.innerWidth`/`innerHeight`. On phones and
tablets the window's inner size follows the pinch zoom and the on-screen keyboard. `layoutViewport()` measures a hidden
element fixed to the screen, like the text layer, and `watchViewport()` sets the CSS stage unit `--u` from the same
measurement, because on iPhone Safari `vh` and the fixed layer disagree while the browser bars move.

`watchViewport()` also marks the root element for the stylesheets: `data-form` is `slab` (an ordinary phone),
`fold` (a folding phone such as iPhone Duo, whose screens are nearly square, with `data-fold` `cover` or `open`),
`tablet` or `desktop`, judged from the shape of the whole screen; `data-tools` is `scroll` where each row of tools
stays on one line and swipes sideways, or `wrap`. Desktop styles never depend on these.

## Modules

| Module       | Responsibility                                                                                                                                                                                                                                                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`   | Routing (`/` is the home screen, `/d/{deckId}` a deck, `/join` a deck's guest link), the join screen, the home screen (its rocket scene and deck menus in `src/app/home/`), the deck screen and its bar, the share and title dialogs, and Google sign-in.                                                                                                                                 |
| `src/stage/` | React Three Fiber scene. `BrainModel` draws the brain and `UploadedModel` an imported model, both moved by `useModelMotion` (framing, idle turn, turning by hand, pulling apart, side shift); `Backdrop` draws the backdrop and particle field; `materials` implements the glass shell and the glow; `useStageGestures` and `gestures` handle turning, pinching, swiping and double taps. |
| `src/brain/` | The built-in brain model: its parts and paths, with names matching nodes in `brain.glb`, and `planFocus`, the camera framing for any combination of a model's parts.                                                                                                                                                                                                                      |
| `src/model/` | What any model offers slides (`catalog`), the open deck's model and its file (`modelStore`), and reading an imported glTF file and its parts (`gltfParts`).                                                                                                                                                                                                                               |
| `src/data/`  | Slide look settings and `blankDeck`, the starting content of a new deck.                                                                                                                                                                                                                                                                                                                  |
| `src/deck/`  | The open deck's store (`deckStore`, Zustand), text formatting (`format`, `editable`), text boxes and their layer, the toolbar, keyboard shortcuts and the snow overlay.                                                                                                                                                                                                                   |
| `src/sync/`  | Sign-in and the open deck (`cloudSync`, `session`), the deck library (`library`), the storage schema, the transport-agnostic sync engine, three-way merge, the Firestore transport, deck files and save status.                                                                                                                                                                           |

`main.tsx` mounts the stage and either the home screen or the deck screen. Firebase and the sync code load in
separate chunks after the first paint, and only when the `VITE_FIREBASE_*` variables are set.

## Data model

Decks are stored as plain data in Cloud Firestore. HTTPS protects them in transit and Google encrypts them at rest.

| Path                                    | Contents                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| `decks/{deckId}`                        | Card: title, owner (uid and email), editor emails, link access, model, trash flag, times |
| `decks/{deckId}/index/main`             | Index: section order, text box ids, snapshot bookkeeping                                 |
| `decks/{deckId}/sections/{id}`          | One section and its slides                                                               |
| `decks/{deckId}/boxes/{id}`             | One text box, or an image on a slide                                                     |
| `decks/{deckId}/images/{id}`            | An image's file (JPEG, PNG, WebP or GIF, up to 900 KB), its type and size; written once  |
| `decks/{deckId}/versions/{seq}`         | Append-only snapshots of the whole deck                                                  |
| `decks/{deckId}/models/{id}`            | A model's parts: ids, names in the file, the names and glow colours people gave them     |
| `decks/{deckId}/models/{id}/chunks/{n}` | An imported model's glTF file, in pieces of up to 900 KB, written once                   |
| `decks/{deckId}/invites/{id}`           | The guest link: who made it and when                                                     |
| `decks/{deckId}/inviteSecrets/{id}`     | The guest link's salt and salted password hash. Never readable                           |
| `decks/{deckId}/joins/{uid}`            | A guest's password, only for the moment of joining from a device. Never readable         |
| `decks/{deckId}/guests/{uid}`           | A device a guest joined from: their name, the link, when                                 |
| `decks/{deckId}/presence/{uid}`         | A member with the deck open: name, role, last seen (see "Who's online")                  |

Deck ids are 20 random characters, since a shared deck can be opened by anyone with its link. Every document carries
`schemaVersion` (3), `revision`, `updatedAt` (server time) and `updatedBy`. Removing a section or box writes it
again with `deleted: true`, and deleting a deck sets `trashed`; nothing is ever deleted. The schema and its limits
are defined in `src/sync/schema.ts` and enforced by `firestore.rules`, so the two must change together.

A new deck (blank, imported or copied) is written by `library.createDeck`: the card, then every part, then the index,
in one batch for decks of up to about 450 parts.

### Images

An image on a slide is a box with an `image` field naming one of the deck's images and empty text, so it moves,
resizes, syncs, merges and goes into versions like any box. The file itself is in `images/{id}`, one document,
written once and never changed or removed, so an old version restored later still finds its pictures.
`src/deck/imageFile.ts` redraws every picture on a canvas before it is saved, at most 2048 pixels on a side and
small enough for the document; this also drops a photo's location and camera metadata. Only a GIF that already
fits is kept as it is. `src/deck/images.ts` downloads each image once per page and shows it from a `blob:` URL.
Copying, exporting and importing a deck bring its images along (`images.json` and `images/{id}` in a `.deck` file).

A box's `align` (`center` or `right`; left when absent) lines up its text.

### Models

A slide's focus names the model's **parts** to light up and **paths** (ordered loops of parts) to trace, by id, plus
an optional camera view. The card's `model` field says which model the ids belong to:

- `builtin:brain`: the parts are the brain regions and the one path is the CSTC loop (`src/brain/regions.ts`). An
  optional record, `models/brain`, holds the names and glow colours the deck gave its parts.
- `uploaded:{id}`: a glTF model imported into the deck. Every node of the file with a mesh is a part, with id `n`
  and the node's index (a model with more than 300 is grouped upward into fewer parts). `models/{id}` lists them,
  and its `chunks` hold the file, so it needs no Firebase Storage. Importing writes the chunks, then the record,
  then switches the card, and a new import is always a new id; the file never changes once saved. Downloaded files
  are kept on the device in IndexedDB (`modelCache`), so a deck opens without downloading its model again.

Ids a model does not know are ignored, so a deck always opens: a slide written for the brain shows a new model
whole. `src/model/catalog.ts` describes either kind of model the same way, so framing, glowing and the model
settings never need to know which it is. `cloudSync.openDeck` follows the card's model through `models.followModel`.
Imported files may be compressed with meshopt or Draco. The glTF loader and its decoders are only downloaded for a
deck that has an imported model, from the app's own origin.

## Sync and conflict handling

`src/sync/engine.ts` keeps the open deck and Firestore in step, one part (section or text box) at a time. It has no
dependency on Firebase or React, so the unit tests run it against a fake server.

1. **Independent saves.** Each part saves on its own, debounced, with at most one save in flight per part.
2. **Optimistic concurrency.** A save states the revision it replaces plus one. The security rules reject it if
   another client saved that part first.
3. **Three-way merge.** On a rejected save or an incoming change, `merge.ts` compares the common base, the local
   version and the remote version field by field. A field changed on only one side takes that side's value; a field
   changed differently on both sides becomes a conflict for the editor to resolve.
4. **Typing protection.** Remote changes to the box being typed in are held until typing stops.
5. **History.** About every five minutes of editing, a snapshot of the whole deck is appended to `versions/`.
   Restoring a snapshot writes every affected part as a new revision.

`cloudSync.openDeck` follows the deck's card, starts the engine once the card shows the deck can be read, and makes
it writable for the owner and editors. Signing in or out applies the new rights at once. If the deck stops being
readable, the engine stops, and it starts afresh if access returns. The engine never creates a deck: one with no
index shows a notice instead.

## Deck files

A `.deck` file is a zip archive (written with fflate) holding `deck.json`: the format and its version, the app,
title, model, export time, schema version and the whole deck as a snapshot. When the deck has them, `model.json`
holds its model record and `model.bin` the imported model's file, so exporting and importing (and copying a deck)
bring the model and its part names along. A file whose model is missing or incomplete opens with the brain. `deckFile.decodeDeckFile` also reads the plain JSON backups written by the earlier single-deck
version of the app, converting brain regions and circuits into parts and paths. Every import is checked against the
same limits as the rules, and always becomes a new deck.

## Security

`firestore.rules` enforces, for every request:

- a deck's **owner**, its **editors** (Google accounts with a verified email in `editorEmails`) and its **guests**
  (anonymous accounts in `guestUids`) may read it and write its slides, index and versions;
- **anyone** may read a deck's card and slides one document at a time when its link access is `view` or `copy`,
  unless it is in the Trash, but never its versions;
- people may list only their own decks and those shared with them, through exactly those two queries;
- a new deck's card must name the signed-in person as owner, who must have a verified email, so guests can never
  make (or copy) a deck; only the owner may change sharing, the trash flag or anything else on the card, and
  editors and guests may only rename the deck and switch its model, to the brain or to a model the deck already
  holds;
- an imported model's pieces can only be written before its record, and its record only once its last piece is
  there; after that, only the names and colours of its parts can change;
- documents contain exactly the expected fields, within size limits; `updatedBy` is the signed-in account,
  `updatedAt` is the server time and `revision` increases by exactly one;
- versions can only be added, at most one every few minutes, and never changed;
- an image can only be added by someone who may edit the deck, as one of the four image types within the size
  limit, and never changed;
- nothing is ever deleted, except the guest link and guests, by the deck's owner, and a guest device's own join
  record.

### Guests and the guest link

People without a Google account can edit a deck through its guest link (`src/sync/invites.ts`,
`src/sync/inviteCode.ts`). There is no server, so the password is checked by the rules themselves:

1. The owner's browser makes a link id and a password: 16 random Crockford base-32 characters (80 bits). It
   stores `SHA-256(salt + ":" + password)` with a random salt in `inviteSecrets/{id}`, and shows the link
   (`/join#<deckId>.<linkId>`) and the password to the owner once. The password is not kept.
2. A guest opens the link on a device, signs in anonymously there, and enters their name and the password. One
   batch creates `joins/{uid}` holding the password (`proof`), creates `guests/{uid}` with their name, and appends
   the device's uid to the card's `guestUids`. The device then deletes `joins/{uid}`.
3. The rules allow that batch only if `hashing.sha256(salt + ":" + proof)` equals the stored hash for that link,
   the join record is new in this batch, the name is one short line, the deck is not in the Trash, the caller is
   anonymous, and all three writes are present.

The link and password work any number of times, for any number of people and devices (up to 30 devices per
deck), until the owner resets the link (new link and password; the old ones stop working) or turns it off.
Guests who already joined keep their access either way; the owner removes them one device at a time. A removed
guest who still has the link and password can join again, so removing someone for good means removing them and
resetting the link.

Why the password cannot leak:

- It is never in the source, the bundle, `.env`, a URL, browser storage, the app's state stores or a log. It lives
  in the owner's dialog until closed and in the guest's input until sent. The modules that handle it may not call
  `console` (eslint).
- No client can read `inviteSecrets` or `joins`, not even the owner. A join record holds the password only for the
  moment of joining; the device deletes it right after, and removing a guest deletes any that was left. A fast
  hash is safe here because the password is random and long, not chosen by a person.
- The link carries ids after the `#`, which browsers never send to a server or in a Referer header, and the
  password travels separately.
- A wrong password and a reset or turned-off link fail with the same permission error and the same message, so
  failures reveal nothing. Guessing needs the deck id, the link id and the 80-bit password, which no amount of
  retrying can find; App Check enforcement keeps scripts from trying at scale.
- There is no server or AI component to ask for a password, and nothing readable holds one, so there is nothing
  for a prompt injection or a curious reader of the code or database to extract. Deck text and guest names render
  as React text, never HTML, and the Content-Security-Policy is enforced, which keeps an injected script from
  reading the password while it is typed.
- Because the password is reusable, it is a standing credential: anyone it is forwarded to can join. The owner
  sees every guest device by name and join date, and resetting the link cuts off everyone who hasn't joined yet.

Sign-in uses Google (or, for guests, an anonymous account) and stays signed in until the person signs out. App
Check with reCAPTCHA Enterprise keeps other clients from using the project's APIs. Firebase Hosting serves strict
security headers and an enforced Content-Security-Policy (`firebase.json`).

### Who's online

While a member has a deck open and its tab is showing, `src/sync/presence.ts` keeps `presence/{uid}` up to date: it
writes `{name, role, seenAt}` on opening and every 30 seconds, and deletes it when the tab is hidden, the page is
left or the deck is closed. Records older than 75 seconds (judged against the server's clock) count as gone, so a
device that vanishes drops off on its own. `src/app/OnlineNow.tsx` shows the others, in input mode only. The rules
take the name from the sign-in (a Google account's name, or its email) or from the guest's own `guests/{uid}`
record, and the role from the card, so nobody can appear as someone else; only members can read or write the
records. Removing a guest deletes theirs.

## Testing

- **Unit tests** (Vitest, `src/**/*.test.ts`): the sync engine, merging, the storage schema, deck files, routing,
  text formatting, box resizing, gestures and the deck store.
- **Rules tests** (`tests/rules/`): the security rules, images included, run against the Firestore emulator under a `demo-` project
  id, which cannot reach a real project. They cover owners, editors, strangers, unverified accounts and signed-out
  visitors against every kind of link access, and guests: joining with the guest link (right and wrong passwords,
  reuse across devices, reset and turned-off links, names, partial batches, left-over join records), that no one
  can read the password's hash or a join record, what guests may change, and who may say they are online and under
  what name.
- **CI** (`.github/workflows/ci.yml`) runs lint, format check, typecheck, unit tests, rules tests and a production
  build on every pull request and every push to `main`.
