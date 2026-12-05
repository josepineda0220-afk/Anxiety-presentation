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

| Module       | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/`   | Routing (`/` is the home screen, `/d/{deckId}` a deck; old `/join#…` guest links open their deck), the home screen (its rocket scene and deck menus in `src/app/home/`), the deck screen and its bar, the share, title and guest-name dialogs, and Google sign-in.                                                                                                                                                                                     |
| `src/stage/` | React Three Fiber scene. `BrainModel` draws the brain and `UploadedModel` an imported model, both moved by `useModelMotion` (framing, idle turn, turning by hand, pulling apart, its position on the slide: left, center, right, or shrunk away for none); `Backdrop` draws the backdrop and particle field; `materials` implements the glass shell and the glow; `useStageGestures` and `gestures` handle turning, pinching, swiping and double taps. |
| `src/brain/` | The built-in brain model: its parts and paths, with names matching nodes in `brain.glb`, and `planFocus`, the camera framing for any combination of a model's parts.                                                                                                                                                                                                                                                                                   |
| `src/model/` | What any model offers slides (`catalog`), the open deck's model and its file (`modelStore`), and reading an imported glTF file and its parts (`gltfParts`).                                                                                                                                                                                                                                                                                            |
| `src/data/`  | Slide look settings and `blankDeck`, the starting content of a new deck.                                                                                                                                                                                                                                                                                                                                                                               |
| `src/deck/`  | The open deck's store (`deckStore`, Zustand), text formatting (`format`, `editable`), text boxes and their layer, the toolbar, keyboard shortcuts and the snow overlay.                                                                                                                                                                                                                                                                                |
| `src/sync/`  | Sign-in and the open deck (`cloudSync`, `session`), the deck library (`library`), the storage schema, the transport-agnostic sync engine, three-way merge, the Firestore transport, deck files and save status.                                                                                                                                                                                                                                        |

`main.tsx` mounts the stage and either the home screen or the deck screen. Firebase and the sync code load in
separate chunks after the first paint, and only when the `VITE_FIREBASE_*` variables are set.

## Data model

Decks are stored as plain data in Cloud Firestore. HTTPS protects them in transit and Google encrypts them at rest.

| Path                                    | Contents                                                                                |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `decks/{deckId}`                        | Card: title, owner (uid and email), who has opened it, model, trash flag, times         |
| `decks/{deckId}/index/main`             | Index: section order, text box ids, snapshot bookkeeping                                |
| `decks/{deckId}/sections/{id}`          | One section and its slides                                                              |
| `decks/{deckId}/boxes/{id}`             | One text box, or an image or a YouTube or Vimeo video on a slide                        |
| `decks/{deckId}/images/{id}`            | An image's file (JPEG, PNG, WebP or GIF, up to 900 KB), its type and size; written once |
| `decks/{deckId}/versions/{seq}`         | Append-only snapshots of the whole deck                                                 |
| `decks/{deckId}/models/{id}`            | A model's parts: ids, names in the file, the names and glow colours people gave them    |
| `decks/{deckId}/models/{id}/chunks/{n}` | An imported model's glTF file, in pieces of up to 900 KB, written once                  |
| `decks/{deckId}/presence/{uid}`         | A member with the deck open: name, role, last seen (see "Who's online")                 |

Deck ids are 20 random characters, since anyone with a deck's link can edit it. Every document carries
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

### Videos

A video on a slide is a box with a `video` field and empty text, handled like an image box. Nothing is uploaded:
the field holds a reference to a YouTube or Vimeo video, never a web address (`youtube:<id>` or
`vimeo:<id>[:<hash>]`, with `@<seconds>` for a start time). `src/deck/videoLink.ts` turns a pasted link into a
reference and a reference into the player's address, and `firestore.rules` checks every reference against the same
pattern, so a box can't point a frame at any other site. A box has an image or a video, never both.

`TextBox.tsx` shows the player in an `<iframe>` from `www.youtube-nocookie.com` or `player.vimeo.com` (with
`dnt=1`), the only two video hosts the Content-Security-Policy's `frame-src` allows. The frame is sandboxed without
top navigation, and sends the page's origin as its referrer, which YouTube requires. Presenting, it autoplays and
shows the site's controls; the slide's boxes unmount when the slide changes, which stops it. In input mode it
doesn't autoplay, and a cover over it takes the pointer so the box moves and resizes like an image. The text layer passes presses through to the model when presenting, but the player takes its own, so its controls work. A click in the player gives it the keyboard; the next pointer move or press on the page takes it back, so keys and presentation clickers change slides again.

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
it writable for whoever opened it. Someone who isn't signed in is signed in anonymously first, as a guest, and asked
for a name. The first time a person opens a deck, they are added to its card (a Google account to `editorEmails`, a
guest's device to `guestUids`), so it shows in their decks. Signing in or out applies the new rights at once. If the deck stops being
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

- **anyone signed in** (with Google, or anonymously as a guest) may read a deck one document at a time, given its
  id, and write its slides, index, versions, images and models, unless it is in the Trash, where only its owner
  can read it. The deck id, 20 random characters, is the only secret: whoever has the link can edit;
- people may list only their own decks and those they have opened by link, through exactly those queries
  (`ownerUid`, `editorEmails` or `guestUids`);
- a new deck's card must name the signed-in person as owner, who must have a verified email, so guests can never
  make (or copy) a deck. Anyone with the link may rename the deck, switch its model (to the brain or to a model
  the deck already holds) and add exactly themselves to the card: a Google account its own verified email, a guest
  its own uid. Everything else on the card, the trash flag and removing people, is the owner's, and the owner can
  never add a guest;
- an imported model's pieces can only be written before its record, and its record only once its last piece is
  there; after that, only the names and colours of its parts can change;
- documents contain exactly the expected fields, within size limits; `updatedBy` is the signed-in account,
  `updatedAt` is the server time and `revision` increases by exactly one;
- versions can only be added, at most one every few minutes, and never changed;
- an image can only be added by someone who may edit the deck, as one of the four image types within the size
  limit, and never changed;
- nothing is ever deleted, except presence records.

Cards made before every link could edit keep a `linkAccess` field (`none`, `view` or `copy`). It no longer means
anything and nobody can change it. The old guest link's `invites`, `inviteSecrets`, `joins` and `guests`
collections are closed to everyone.

Because the link is the access, sending it is the decision of who may edit, and it can't be taken back: anyone it
is forwarded to can edit too. Moving the deck to the Trash closes it to everyone but the owner. Paths carry the deck
id, so it reaches Firebase Hosting's logs, which only the project's owners can see.

Sign-in uses Google (or, for guests, an anonymous account) and stays signed in until the person signs out. App
Check with reCAPTCHA Enterprise keeps other clients from using the project's APIs, and keeps scripts from making
anonymous accounts in bulk. Firebase Hosting serves strict security headers and an enforced
Content-Security-Policy (`firebase.json`).

### Who's online

While someone has a deck open and its tab is showing, `src/sync/presence.ts` keeps `presence/{uid}` up to date: it
writes `{name, role, seenAt}` on opening and every 30 seconds, and deletes it when the tab is hidden, the page is
left or the deck is closed. Records older than 75 seconds (judged against the server's clock) count as gone, so a
device that vanishes drops off on its own. `src/app/OnlineNow.tsx` shows the others, in input mode only. The rules
set the role (owner, editor for a Google account, guest for an anonymous one) and take a Google account's name from
its sign-in (its name, or its email), so no Google account can appear as another. A guest shows by the name they
typed on that device, kept on their anonymous account; it must be one short line, and their role always says
guest. Everyone who may read the deck can read the records.

## Testing

- **Unit tests** (Vitest, `src/**/*.test.ts`): the sync engine, merging, the storage schema, deck files, routing,
  text formatting, box resizing, gestures and the deck store.
- **Rules tests** (`tests/rules/`): the security rules, images included, run against the Firestore emulator under a `demo-` project
  id, which cannot reach a real project. They cover owners, Google accounts and guests opening a deck by its link,
  signed-out visitors, the Trash, decks with an old link setting, who may add themselves to a card and how, what
  each may change, the closed old guest link collections, and who may say they are online and under what name.
- **CI** (`.github/workflows/ci.yml`) runs lint, format check, typecheck, unit tests, rules tests and a production
  build on every pull request and every push to `main`.
