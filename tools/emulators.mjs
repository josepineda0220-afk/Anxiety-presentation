// Runs the app against local Firebase emulators, so decks can be tried without touching the real
// project. Usage: npm run emulators, then in another terminal: npm run dev:emulators
//
// The Auth emulator's Google sign-in shows a page where you make up accounts (any email), so two
// people sharing a deck can be tried in two browser profiles. Nothing here reaches a real project:
// the project id starts with "demo-", which the Firebase CLI keeps fully offline.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const PROJECT_ID = 'demo-decks'

const root = fileURLToPath(new URL('..', import.meta.url))
const firebase = spawn('npx', ['firebase', 'emulators:start', '--only', 'auth,firestore', '--project', PROJECT_ID], {
  cwd: root,
  stdio: 'inherit',
})
firebase.on('exit', (code) => process.exit(code ?? 0))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => firebase.kill(signal))
