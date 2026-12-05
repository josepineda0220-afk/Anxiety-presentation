# Decks: 3D model presentations

A presentation app built around an interactive 3D model. Each slide frames and lights up the parts of the model it
covers, and turns the rest to glass to reveal structures inside it. People sign in with Google, keep their decks in
**My decks**, edit them together live, share them by link, and move them between accounts as `.deck` files.

The built-in model is a human brain. Support for importing any 3D model is planned (see
[Architecture](docs/architecture.md#models)).

## Features

- **Guided 3D model.** Each slide frames and highlights the parts it covers. Viewers can turn the model and pull it
  apart by hand.
- **My decks.** Google sign-in, any number of decks per person, a Trash with restore, and duplicating decks.
- **Sharing.** Anyone editing a deck can send its link, and whoever opens it can edit too, with or without a
  Google account.
- **Real-time collaboration.** Each section and text box saves independently, with revision checks, automatic
  merging, conflict resolution and a restorable version history.
- **Media.** Images from your device, and YouTube or Vimeo videos that play on the slide when presenting.
- **Export and import.** A deck downloads as a single `.deck` file that anyone can import as a new deck.
- **Per-slide looks.** Each slide has its own model position (left, center, right or none), backdrop, cursor effect and particle style, including a seasonal
  backdrop with falling and settling snow.

## Tech stack

| Area           | Technology                                                                  |
| -------------- | --------------------------------------------------------------------------- |
| UI             | React 19, TypeScript, Vite                                                  |
| 3D             | Three.js, React Three Fiber, drei, postprocessing                           |
| State          | Zustand                                                                     |
| Backend        | Firebase: Cloud Firestore, Authentication, App Check (reCAPTCHA Enterprise) |
| Hosting        | Firebase Hosting                                                            |
| Files          | fflate (`.deck` files are zip archives)                                     |
| Quality        | Vitest, Firebase emulator rules tests, ESLint, Prettier, GitHub Actions     |
| Asset pipeline | Python (Blender `bpy`, NumPy, SciPy, trimesh, scikit-image), glTF-Transform |

## Quick start

Requirements: Node.js 22 or later. The Firebase emulators also need Java 21.

```bash
npm install
npm run emulators       # terminal 1: Auth and Firestore emulators
npm run dev:emulators   # terminal 2: the app, connected to the emulators
```

Open http://localhost:5173 and sign in with Google: the Auth emulator lets you make up test accounts. See
[Operations](docs/operations.md) to connect a real Firebase project and deploy.

## Scripts

| Command                 | Description                                                      |
| ----------------------- | ---------------------------------------------------------------- |
| `npm run dev`           | Start the development server against the project in `.env`       |
| `npm run dev:emulators` | Start the development server against local emulators             |
| `npm run emulators`     | Start the Auth and Firestore emulators                           |
| `npm run build`         | Typecheck and build for production into `dist/`                  |
| `npm run preview`       | Serve the production build locally                               |
| `npm run typecheck`     | Typecheck the app, tests and configuration                       |
| `npm run lint`          | Lint with ESLint                                                 |
| `npm run format`        | Format every file with Prettier                                  |
| `npm run format:check`  | Check formatting without changing files                          |
| `npm test`              | Run the unit tests                                               |
| `npm run test:rules`    | Run the Firestore security rules tests in the emulator (Java 21) |

## Project structure

```text
src/
  app/        Screens and routing: home (My decks), the deck screen, sharing and sign-in
  brain/      The built-in brain model's parts, paths and camera framing
  data/       Slide look settings and the starting content of a new deck
  deck/       Text layer, text boxes, toolbar, keyboard shortcuts and the deck store
  stage/      Three.js scene: model, backdrop, materials and gestures
  sync/       Sign-in, decks, sync engine, three-way merge, Firestore transport, schema and deck files
tests/rules/  Firestore security rules tests
tools/        Emulator launcher and the brain model build pipeline
public/models Web-ready brain model (brain.glb) and its licence
docs/         Project documentation
```

## Documentation

- [User guide](docs/user-guide.md): decks, sharing, presenting, editing and collaborating
- [Architecture](docs/architecture.md): how the app, the sync engine and the data model fit together
- [Operations](docs/operations.md): Firebase setup, configuration, deployment and CI
- [Brain model](docs/brain-model.md): how `brain.glb` is built from the anatomy atlas

## Credits and licence

3D anatomy is derived from [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) and BodyParts3D, under
CC BY-SA 4.0. See [`public/models/LICENSE.md`](public/models/LICENSE.md).

This project is for education only and is not medical advice.
