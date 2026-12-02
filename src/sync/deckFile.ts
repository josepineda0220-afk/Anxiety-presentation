/**
 * Deck files: a whole deck saved to, or read from, a file on someone's device.
 *
 * A `.deck` file is a zip, like a .pptx, holding `deck.json`. Later versions will add the deck's 3D
 * model beside it, so the file keeps one shape as decks grow. Importing also accepts the plain JSON
 * backups the single-deck version of the app wrote (`format: 'deck-backup'`).
 *
 * This module has no Firebase imports, so tests can use it freely.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  DEFAULT_MODEL,
  MODEL_PATTERN,
  SCHEMA_VERSION,
  cleanTitle,
  deckToSnapshot,
  readSnapshot,
  snapshotProblem,
  snapshotToDeck,
  type DeckSnapshot,
} from './schema'

export const DECK_FILE_EXTENSION = '.deck'
/** Bigger than any deck the rules accept, many times over. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024

const DECK_ENTRY = 'deck.json'
const FORMAT_VERSION = 1

/** What a deck file holds. */
export interface DeckFileContent {
  title: string
  model: string
  deck: DeckSnapshot
}

/** A file that cannot be imported, with the reason in words for the person importing it. */
export class DeckFileError extends Error {}

export function encodeDeckFile(content: DeckFileContent, app: string, now = new Date()): Uint8Array {
  const json = JSON.stringify(
    {
      format: 'deck',
      formatVersion: FORMAT_VERSION,
      app,
      title: content.title,
      model: content.model,
      exportedAt: now.toISOString(),
      schemaVersion: SCHEMA_VERSION,
      deck: content.deck,
    },
    null,
    2,
  )
  return zipSync({ [DECK_ENTRY]: strToU8(json) }, { level: 6 })
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04

function readJson(bytes: Uint8Array): unknown {
  if (isZip(bytes)) {
    let files: Record<string, Uint8Array>
    try {
      files = unzipSync(bytes, {
        filter: (file) => file.name === DECK_ENTRY && file.originalSize <= MAX_FILE_BYTES,
      })
    } catch {
      throw new DeckFileError('This file is damaged, so it cannot be opened.')
    }
    const entry = files[DECK_ENTRY]
    if (!entry) throw new DeckFileError('This zip file is not a deck: it has no deck.json inside.')
    bytes = entry
  }
  try {
    return JSON.parse(strFromU8(bytes)) as unknown
  } catch {
    throw new DeckFileError('This file is not a deck. Choose a .deck file exported from the app.')
  }
}

/** Reads a deck file, checking everything the cloud would refuse. Throws DeckFileError. */
export function decodeDeckFile(bytes: Uint8Array): DeckFileContent {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new DeckFileError('This file is too big to be a deck.')
  const raw = readJson(bytes)
  if (typeof raw !== 'object' || raw === null) throw new DeckFileError('This file is not a deck.')
  const file = raw as Record<string, unknown>
  if (file.format !== 'deck' && file.format !== 'deck-backup') {
    throw new DeckFileError('This file is not a deck. Choose a .deck file exported from the app.')
  }
  if (typeof file.formatVersion !== 'number' || file.formatVersion > FORMAT_VERSION) {
    throw new DeckFileError('This deck was saved by a newer version of the app. Reload the page, then try again.')
  }
  const read = readSnapshot(file.deck)
  if (!read) throw new DeckFileError('This deck file is damaged, so it cannot be opened.')

  // Through the app's own shape and back: positions and sizes come back within range, empty boxes
  // go, and so do boxes on slides the deck does not have.
  const { sections, boxes } = snapshotToDeck(read)
  const slideIds = new Set(sections.flatMap((section) => section.slides.map((slide) => slide.id)))
  const deck = deckToSnapshot(
    sections,
    boxes.filter((box) => slideIds.has(box.slide)),
  )
  const problem = snapshotProblem(deck)
  if (problem) throw new DeckFileError(`This deck can't be imported. ${problem}`)

  const model = typeof file.model === 'string' && MODEL_PATTERN.test(file.model) ? file.model : DEFAULT_MODEL
  return { title: cleanTitle(typeof file.title === 'string' ? file.title : '', 'Imported deck'), model, deck }
}

/** A file name for a deck: its title, without characters file systems refuse. */
export function deckFileName(title: string): string {
  const base =
    title
      .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'Deck'
  return `${base}${DECK_FILE_EXTENSION}`
}

/** Hands the browser a file to save. */
export function downloadFile(name: string, contents: Uint8Array | string, type: string) {
  const url = URL.createObjectURL(new Blob([contents as BlobPart], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
