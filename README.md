# Anxiety Disorders: 3D Brain Presentation

An interactive presentation on anxiety disorders, built for a nursing mental health course. A 3D brain model moves
to the structures each slide discusses and turns to glass to reveal regions deep inside it. Slides are edited
collaboratively in the browser, and every change appears live for everyone viewing the deck.

**Live deck:** https://anxiety-brain-deck.web.app

## Features

- **Guided 3D anatomy.** Each slide frames and highlights the regions it covers, such as the amygdala, the insula
  and the cortico-striato-thalamo-cortical (CSTC) loop. Viewers can also turn the brain and pull it apart by hand.
- **In-browser editing.** Sections, slides and formatted text boxes can be edited with a mouse or on a touchscreen,
  behind a shared team password.
- **Real-time collaboration.** Each section and text box saves independently, with revision checks, automatic
  merging, conflict resolution and a restorable version history.
- **Per-slide looks.** Each slide has its own backdrop, cursor effect and particle style, including a seasonal
  backdrop with falling and settling snow.
- **Works offline for viewing.** Without cloud configuration the deck runs read-only from the content built into
  the app.

## Tech stack

| Area           | Technology                                                                  |
| -------------- | --------------------------------------------------------------------------- |
| UI             | React 19, TypeScript, Vite                                                  |
| 3D             | Three.js, React Three Fiber, drei, postprocessing                           |
| State          | Zustand                                                                     |
| Backend        | Firebase: Cloud Firestore, Authentication, App Check (reCAPTCHA Enterprise) |
| Hosting        | Firebase Hosting                                                            |
| Quality        | Vitest, Firebase emulator rules tests, ESLint, Prettier, GitHub Actions     |
| Asset pipeline | Python (Blender `bpy`, NumPy, SciPy, trimesh, scikit-image), glTF-Transform |

## Quick start

Requirements: Node.js 22 or later. The Firebase emulators also need Java 21.

```bash
npm install
npm run dev
```

Open http://localhost:5173. Without a `.env` file the deck runs view-only. To edit locally without touching the
production project, run the app against the Firebase emulators:

```bash
npm run emulators       # terminal 1: Auth and Firestore emulators, plus a local editor account
npm run dev:emulators   # terminal 2: the app, connected to the emulators
```

The local team password is `local-password`. See [Operations](docs/operations.md) for configuration and deployment.

## Scripts

| Command                 | Description                                                      |
| ----------------------- | ---------------------------------------------------------------- |
| `npm run dev`           | Start the development server against the project in `.env`       |
| `npm run dev:emulators` | Start the development server against local emulators             |
| `npm run emulators`     | Start the Auth and Firestore emulators with a local editor       |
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
  brain/      Brain regions, circuits and camera framing
  data/       Built-in slide content and slide look settings
  deck/       Text layer, text boxes, toolbar, keyboard shortcuts and the deck store
  stage/      Three.js scene: brain model, backdrop, materials and gestures
  sync/       Sync engine, three-way merge, Firestore transport and storage schema
tests/rules/  Firestore security rules tests
tools/        Emulator launcher and the brain model build pipeline
public/models Web-ready brain model (brain.glb) and its licence
docs/         Project documentation
```

## Documentation

- [User guide](docs/user-guide.md): presenting, editing, collaborating and exploring the brain
- [Architecture](docs/architecture.md): how the app, the sync engine and the data model fit together
- [Operations](docs/operations.md): configuration, deployment, account management and CI
- [Brain model](docs/brain-model.md): how `brain.glb` is built from the anatomy atlas

## Credits and licence

3D anatomy is derived from [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) and BodyParts3D, under
CC BY-SA 4.0. See [`public/models/LICENSE.md`](public/models/LICENSE.md).

This project is for education only and is not medical advice.
