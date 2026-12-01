# Architecture

The deck is a single-page React application. A WebGL stage draws the brain and backdrop, a DOM layer on top holds
the slide text and editing tools, and an optional sync layer keeps the deck in step with Cloud Firestore.

## Layers

```text
┌───────────────────────────────────────────────┐
│  Dialogs: password, conflicts, version history │  src/deck/PasswordGate.tsx, SyncDialogs.tsx
├───────────────────────────────────────────────┤
│  Snow overlay (2D canvas, Red & Green only)    │  src/deck/SnowCover.tsx
├───────────────────────────────────────────────┤
│  Toolbar dock (input mode)                     │  src/deck/toolbar/
├───────────────────────────────────────────────┤
│  Text layer: one layer per slide, text boxes   │  src/deck/TextLayer.tsx, TextBox.tsx
├───────────────────────────────────────────────┤
│  WebGL stage: brain model, backdrop, effects   │  src/stage/
└───────────────────────────────────────────────┘
```

Every layer is fixed to the layout viewport. Code that converts between pixels and layout positions uses
`layoutViewport()` and `unitPx()` from `src/viewport.ts`, not `window.innerWidth`/`innerHeight`. On phones and
tablets the window's inner size follows the pinch zoom and the on-screen keyboard.

## Modules

| Module       | Responsibility                                                                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/stage/` | React Three Fiber scene. `BrainModel` frames and highlights regions; `Backdrop` draws the backdrop and particle field; `materials` implements the glass shell; `useStageGestures` and `gestures` handle turning, pinching, swiping and double taps; `focusStore` holds what the stage shows. |
| `src/brain/` | The brain structures and circuits the app can highlight, with names matching nodes in `brain.glb`, and the camera framing for any combination of them.                                                                                                                                       |
| `src/data/`  | Built-in content: the seed sections, slides and text boxes, and the definitions of slide looks.                                                                                                                                                                                              |
| `src/deck/`  | The deck store (`deckStore`, Zustand with local persistence), text formatting (`format`, `editable`), text boxes and their layer, the toolbar, keyboard shortcuts and the snow overlay.                                                                                                      |
| `src/sync/`  | Cloud sync: the storage schema, the transport-agnostic sync engine, three-way merge, the Firestore transport, Firebase initialisation and the save status.                                                                                                                                   |

`main.tsx` mounts the stage, the text layer, the input controls and the snow overlay. Firebase and the sync code
load in a separate chunk after the first paint, and only when the `VITE_FIREBASE_*` variables are set.

## Data model

The deck is stored as plain data in Cloud Firestore. It is public by design, so it is not encrypted; HTTPS protects
it in transit and Google encrypts it at rest.

| Path                                    | Contents                                                 |
| --------------------------------------- | -------------------------------------------------------- |
| `presentations/{deckId}`                | Index: section order, text box ids, snapshot bookkeeping |
| `presentations/{deckId}/sections/{id}`  | One section and its slides                               |
| `presentations/{deckId}/boxes/{id}`     | One text box                                             |
| `presentations/{deckId}/versions/{seq}` | Append-only snapshots of the whole deck                  |

Every document carries `schemaVersion`, `revision`, `updatedAt` (server time) and `updatedBy`. Removing a section
or box writes it again with `deleted: true`; nothing is ever deleted. The schema and its limits are defined in
`src/sync/schema.ts` and enforced by `firestore.rules`, so the two must change together. A build refuses to save to
a deck stored in a schema version it does not know.

## Sync and conflict handling

`src/sync/engine.ts` keeps the local deck and Firestore in step, one part (section or text box) at a time. It has no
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

## Security

`firestore.rules` enforces, for every write:

- only the shared editor account, pinned by UID, may write;
- documents contain exactly the expected fields, within size limits;
- `updatedBy` is the signed-in account and `updatedAt` is the server time;
- `revision` increases by exactly one;
- no document is ever deleted;
- anyone may read a document, but only the editor may list a collection, and only `versions/`;
- versions can only be added, at most one every few minutes, and never changed.

Editors sign in with the shared team password as the editor account, using session persistence, so a sign-in ends
when the tab closes. App Check with reCAPTCHA Enterprise keeps other clients from using the project's APIs.
Firebase Hosting serves strict security headers and a Content-Security-Policy in report-only mode (`firebase.json`).

## Testing

- **Unit tests** (Vitest, `src/**/*.test.ts`): the sync engine, merging, the storage schema, text formatting, box
  resizing, gestures and the deck store.
- **Rules tests** (`tests/rules/`): the security rules, run against the Firestore emulator under a `demo-` project
  id, which cannot reach a real project.
- **CI** (`.github/workflows/ci.yml`) runs lint, format check, typecheck, unit tests, rules tests and a production
  build on every pull request and every push to `main`.
