# Operations

How to configure, run, deploy and maintain the deck. The production Firebase project is `anxiety-brain-deck`, served
at https://anxiety-brain-deck.web.app.

## Configuration

Copy `.env.example` to `.env` and fill it in. Every `VITE_` value is compiled into the browser bundle, so none of
them is a secret; write access is controlled by `firestore.rules`.

| Variable                    | Purpose                                                                          |
| --------------------------- | -------------------------------------------------------------------------------- |
| `VITE_FIREBASE_API_KEY`     | Firebase web app config (Project settings → Your apps → Web app)                 |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase web app config                                                          |
| `VITE_FIREBASE_PROJECT_ID`  | Firebase web app config                                                          |
| `VITE_FIREBASE_APP_ID`      | Firebase web app config                                                          |
| `VITE_EDITOR_EMAIL`         | The shared editor account. Leave it out to build a view-only deck.               |
| `VITE_APPCHECK_SITE_KEY`    | reCAPTCHA Enterprise site key for App Check                                      |
| `VITE_APPCHECK_DEBUG_TOKEN` | Development only: an App Check debug token. Keep it in `.env.development.local`. |
| `VITE_PRESENTATION_ID`      | Optional: the deck's document id in `presentations` (default `anxiety-deck`)     |

Without the `VITE_FIREBASE_*` variables the app runs view-only from its built-in content.

## Local development

```bash
npm run dev             # against the project configured in .env
```

To develop against a real project with App Check enforced, register a debug token in the Firebase console (App
Check → Apps → ⋮ → _Manage debug tokens_) and set it as `VITE_APPCHECK_DEBUG_TOKEN` in `.env.development.local`.

To work without a real project, use the emulators (they need Java 21):

```bash
npm run emulators       # terminal 1
npm run dev:emulators   # terminal 2
```

`tools/emulators.mjs` copies `firestore.rules` with the editor UID replaced by a local account, starts the Auth and
Firestore emulators, and creates that account with the password `local-password`. The first unlock saves the deck
on screen to the emulator.

## Deployment

Deploys use the Firebase CLI (`npx firebase login` once per machine).

```bash
npx firebase deploy --only firestore:rules   # security rules
npx firebase deploy --only hosting           # the app; builds first from .env
```

**When a change touches both `firestore.rules` and the app, deploy the rules first.** New app versions may write
fields that the old rules reject. Check the deck at https://anxiety-brain-deck.web.app after each deploy.

`index.html` is served with `Cache-Control: no-cache`, so a new deploy reaches every browser on its next load.
Hashed assets under `/assets/` are cached for a year.

## Editor account

Editing signs in as a single Firebase Authentication user, `editors@anxiety-presentation.invalid`, using the team
password.

- **Change the team password:** Firebase console → Authentication → Users → the editor account → _Reset password_.
  Sessions signed in with the old password stop being able to save within about an hour.
- **UID pinning:** `editorUid()` in `firestore.rules` returns the editor account's UID. If the account is ever
  deleted and recreated, it gets a new UID. Update `editorUid()` and deploy the rules, or nobody can save.
- Keep _Email enumeration protection_ on (Authentication → Settings → User actions).

## App Check

App Check uses reCAPTCHA Enterprise and is enforced for Cloud Firestore and Authentication. The reCAPTCHA key
allows only `anxiety-brain-deck.web.app` and `anxiety-brain-deck.firebaseapp.com`. To serve the deck from another
domain, add that domain to the key in Google Cloud console → Security → reCAPTCHA.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

1. `npm run lint`
2. `npm run format:check`
3. `npm run typecheck`
4. `npm test`
5. `npm run test:rules` (Firestore emulator under a `demo-` project id)
6. `npm run build` (view-only, without `VITE_*` settings)

Run the same commands locally before opening a pull request. `npm run format` fixes formatting.
