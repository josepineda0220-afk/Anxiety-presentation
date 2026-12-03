import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Puts the app's name (VITE_APP_NAME, or "Decks") in index.html, so the tab shows it before the app loads. */
function appName(mode: string): Plugin {
  const name = loadEnv(mode, process.cwd()).VITE_APP_NAME?.trim() || 'Decks'
  const escaped = name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  return { name: 'app-name', transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', escaped) }
}

/**
 * A fingerprint of the built-in brain model's contents. Hosting caches /models/ for a year as immutable, so the
 * app asks for /models/brain.glb?v=<this>: a changed model gets a new address, and every browser fetches it.
 */
const brainModelVersion = createHash('sha256')
  .update(readFileSync(new URL('./public/models/brain.glb', import.meta.url)))
  .digest('hex')
  .slice(0, 12)

export default defineConfig(({ mode }) => ({
  plugins: [react(), appName(mode)],
  define: { __BRAIN_MODEL_VERSION__: JSON.stringify(brainModelVersion) },
  build: { chunkSizeWarningLimit: 1800 },
  test: {
    // Unit tests only. The rules tests in tests/rules need the emulator: npm run test:rules
    include: ['src/**/*.test.ts'],
  },
}))
