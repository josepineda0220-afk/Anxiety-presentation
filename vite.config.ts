import { defineConfig } from 'vitest/config'
import { loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Puts the app's name (VITE_APP_NAME, or "Decks") in index.html, so the tab shows it before the app loads. */
function appName(mode: string): Plugin {
  const name = loadEnv(mode, process.cwd()).VITE_APP_NAME?.trim() || 'Decks'
  const escaped = name.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  return { name: 'app-name', transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', escaped) }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), appName(mode)],
  build: { chunkSizeWarningLimit: 1800 },
  test: {
    // Unit tests only. The rules tests in tests/rules need the emulator: npm run test:rules
    include: ['src/**/*.test.ts'],
  },
}))
