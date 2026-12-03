// @ts-check
import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import reactHooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['dist', 'node_modules', 'backups', 'public', '.firebase']),
  {
    files: ['**/*.{js,mjs,ts,mts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
  },
  {
    // The app runs in the browser.
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
    languageOptions: { globals: globals.browser },
  },
  {
    // The 3D stage mutates Three.js objects every frame inside useFrame, as React Three Fiber intends.
    files: ['src/stage/**'],
    rules: { 'react-hooks/immutability': 'off' },
  },
  {
    rules: {
      // A leading underscore marks a value left out on purpose, such as a field dropped from a copy.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
    },
  },
  {
    // Guest invite passwords pass through these files. No logging at all, so one can't end up in a log.
    files: ['src/sync/inviteCode.ts', 'src/sync/invites.ts', 'src/app/JoinScreen.tsx', 'src/app/GuestInvites.tsx'],
    rules: { 'no-console': 'error' },
  },
  {
    // Tools, tests and config files run in Node.
    files: ['tools/**', 'tests/**', '*.{js,ts}'],
    languageOptions: { globals: globals.node },
  },
  // Formatting is Prettier's job; turn off every rule that would fight it.
  prettier,
])
