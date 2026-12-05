# Operations

How to set up, configure, run, deploy and maintain the app. It runs on Firebase's no-cost Spark plan.

## Setting up a Firebase project

In the [Firebase console](https://console.firebase.google.com):

1. **Add project.** Choose an existing Google Cloud project or make a new one. Google Analytics is not needed.
2. **Register a web app** (Project settings → General → Your apps → Web). Copy its config values into `.env`.
   The console's menu has changed over time, so each step gives the page's address. Replace `<project-id>` with yours.

3. **Firestore** (`console.firebase.google.com/project/<project-id>/firestore`): Create database, in production
   mode. The location cannot be changed later.
4. **Authentication** (`…/project/<project-id>/authentication`): Get started → Sign-in method. Enable **Google**
   and set the support email. Enable **Anonymous** too: guests (people without a Google account) sign in that way,
   once per device, when they open a deck's link. Under Settings → Authorized domains, the project's `web.app` and `firebaseapp.com` domains and
   `localhost` are listed by default. Add any custom domain.
5. **App Check** (`…/project/<project-id>/appcheck`). Register the web app with **reCAPTCHA Enterprise**. In Google Cloud console →
   Security → reCAPTCHA, the key's allowed domains must include `<project-id>.web.app`,
   `<project-id>.firebaseapp.com` and `localhost`. Put the site key in `.env`. Turn on enforcement for Cloud
   Firestore and Authentication once the deployed app works. **Keep enforcement on**: any anonymous account can
   edit a deck whose link it has, and App Check keeps scripts from making those accounts in bulk.
6. Set the project id in `.firebaserc` (`"default"`), then deploy as described below.

## Configuration

Copy `.env.example` to `.env` and fill it in. Every `VITE_` value is compiled into the browser bundle, so none of
them is a secret; access is controlled by `firestore.rules`.

| Variable                    | Purpose                                                                          |
| --------------------------- | -------------------------------------------------------------------------------- |
| `VITE_APP_NAME`             | The app's name, shown in the page title and on the home screen                   |
| `VITE_FIREBASE_API_KEY`     | Firebase web app config (Project settings → Your apps → Web app)                 |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase web app config                                                          |
| `VITE_FIREBASE_PROJECT_ID`  | Firebase web app config                                                          |
| `VITE_FIREBASE_APP_ID`      | Firebase web app config                                                          |
| `VITE_APPCHECK_SITE_KEY`    | reCAPTCHA Enterprise site key for App Check                                      |
| `VITE_APPCHECK_DEBUG_TOKEN` | Development only: an App Check debug token. Keep it in `.env.development.local`. |

Without the `VITE_FIREBASE_*` variables the app has no decks and says so on the home screen.

## Local development

To work without a real project, use the emulators (they need Java 21):

```bash
npm run emulators       # terminal 1
npm run dev:emulators   # terminal 2
```

The Auth emulator's Google sign-in page lets you make up accounts, so sharing between two people can be tried in two
browser profiles. The emulators use the real `firestore.rules`.

To develop against a real project with App Check enforced, register a debug token in the Firebase console (App
Check → Apps → ⋮ → _Manage debug tokens_) and set it as `VITE_APPCHECK_DEBUG_TOKEN` in `.env.development.local`.

## Deployment

Deploys use the Firebase CLI (`npx firebase login` once per machine) and go to the project in `.firebaserc`.

```bash
npx firebase deploy --only firestore:rules   # security rules
npx firebase deploy --only hosting           # the app; builds first from .env
```

**When a change touches both `firestore.rules` and the app, deploy the rules first.** New app versions may write
fields that the old rules reject. Open the deployed app after each deploy and check that a deck opens and saves.

The Content-Security-Policy in `firebase.json` is **enforced**, not report-only: it keeps an injected script from
running in the app. After a deploy that changes what the app loads (a new Google endpoint, font or image host), open
the browser console and check for `Content-Security-Policy` errors while signing in and opening a deck, both signed
in with Google and as a guest (in a private window).

`index.html` is served with `Cache-Control: no-cache`, so a new deploy reaches every browser on its next load.
Hashed assets under `/assets/` are cached for a year.

## Accounts and data

- **Signing in** uses Google accounts, for making, importing and copying decks.
- **A deck's link is its access.** Anyone who opens `/d/<deckId>` can edit the deck: with their Google account if
  they are signed in, otherwise as a guest (an anonymous account on that device, under a name they type). There is
  no password and no view-only link. The deck id is 20 random characters and decks can't be listed, so nobody can
  find a deck without being sent its link, but a link can't be taken back once sent. Moving a deck to the Trash
  closes it to everyone but its owner. Old guest links (`/join#…`) open their deck the same way.
- **Who has opened a deck** is kept on its card, so it shows in their decks: Google accounts in `editorEmails`
  (up to 20) and guests' devices in `guestUids` (up to 30). Being listed gives no extra access. The
  `invites`, `inviteSecrets`, `joins` and `guests` collections from the old password-protected guest links are no
  longer used, and the rules let nobody read or write them; they can be deleted in the Firebase console.
- **Retired secrets:** git history still holds the old shared edit password and encryption key from before
  sign-in (`VITE_EDIT_PASSWORD`, `VITE_DECK_ENCRYPTION_KEY`, commit `5b6e0f0`). Nothing uses them now. Never reuse
  them, anywhere.
- **Deleted decks** stay in the owner's Trash and can be restored. The rules never delete documents; an owner who
  wants a deck gone for good can delete it in the Firebase console (Firestore → `decks` → the deck id), including
  its subcollections.
- **Storage** stays well inside the Spark plan's limits: a typical deck is under 100 KB, plus about the same for
  each saved version.
- **Who's online** costs one write every 30 seconds per person with a deck open, plus one read for each other
  person watching it: a few hundred writes and reads an hour for a small group, well inside Spark's daily 20,000
  writes and 50,000 reads.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and every push to `main`:

1. `npm run lint`
2. `npm run format:check`
3. `npm run typecheck`
4. `npm test`
5. `npm run test:rules` (Firestore emulator under a `demo-` project id)
6. `npm run build` (without `VITE_*` settings)

Run the same commands locally before opening a pull request. `npm run format` fixes formatting.
