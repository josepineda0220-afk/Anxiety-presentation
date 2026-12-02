/**
 * Deck files: a whole deck saved to, or read from, a file on someone's device.
 *
 * A `.deck` file is a zip, like a .pptx, holding `deck.json` and, when the deck has them, `model.json`
 * (its model's parts and the names given them) and `model.bin` (an imported model's glTF file). Importing also accepts the plain JSON
 * backups the single-deck version of the app wrote (`format: 'deck-backup'`).
 *
 * This module has no Firebase imports, so tests can use it freely.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import {
  DEFAULT_MODEL,
  LIMITS,
  MODEL_PATTERN,
  SCHEMA_VERSION,
  cleanTitle,
  deckToSnapshot,
  readSnapshot,
  snapshotProblem,
  snapshotToDeck,
  modelRecordFromDoc,
  modelRecordId,
  modelRecordToDoc,
  type DeckSnapshot,
  type ModelRecord,
} from './schema'

export const DECK_FILE_EXTENSION = '.deck'
/** Bigger than any deck the rules accept, many times over. */
export const MAX_FILE_BYTES = 40 * 1024 * 1024

const DECK_ENTRY = 'deck.json'
const MODEL_ENTRY = 'model.json'
const MODEL_FILE_ENTRY = 'model.bin'
const FORMAT_VERSION = 1

/** What a deck file holds. */
export interface DeckFileContent {
  title: string
  model: string
  deck: DeckSnapshot
  /** The deck's model record: an imported model's parts, or the names given the brain's. */
  modelRecord?: ModelRecord
  /** An imported model's file. */
  modelBytes?: Uint8Array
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
  const files: Zippable = { [DECK_ENTRY]: strToU8(json) }
  if (content.modelRecord) {
    const { id: _id, ...record } = content.modelRecord
    files[MODEL_ENTRY] = strToU8(JSON.stringify(modelRecordToDoc(record), null, 2))
    // Model files are compressed already.
    if (content.modelBytes) files[MODEL_FILE_ENTRY] = [content.modelBytes, { level: 0 }]
  }
  return zipSync(files, { level: 6 })
}

const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04

const ENTRIES = [DECK_ENTRY, MODEL_ENTRY, MODEL_FILE_ENTRY]

function parseJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(strFromU8(bytes)) as unknown
  } catch {
    throw new DeckFileError('This file is not a deck. Choose a .deck file exported from the app.')
  }
}

/** The deck's JSON, and its model's record and file if it has them. */
function readEntries(bytes: Uint8Array): { deck: unknown; model?: unknown; modelBytes?: Uint8Array } {
  if (!isZip(bytes)) return { deck: parseJson(bytes) }
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: (file) => ENTRIES.includes(file.name) && file.originalSize <= MAX_FILE_BYTES,
    })
  } catch {
    throw new DeckFileError('This file is damaged, so it cannot be opened.')
  }
  const entry = files[DECK_ENTRY]
  if (!entry) throw new DeckFileError('This zip file is not a deck: it has no deck.json inside.')
  let model: unknown
  try {
    model = files[MODEL_ENTRY] ? (JSON.parse(strFromU8(files[MODEL_ENTRY])) as unknown) : undefined
  } catch {
    model = undefined
  }
  return { deck: parseJson(entry), model, modelBytes: files[MODEL_FILE_ENTRY] }
}

/** Reads a deck file, checking everything the cloud would refuse. Throws DeckFileError. */
export function decodeDeckFile(bytes: Uint8Array): DeckFileContent {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new DeckFileError('This file is too big to be a deck.')
  const entries = readEntries(bytes)
  const raw = entries.deck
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
  const title = cleanTitle(typeof file.title === 'string' ? file.title : '', 'Imported deck')
  const content: DeckFileContent = { title, model, deck }
  // The model comes along if it is whole; otherwise the deck opens with the brain.
  const record = entries.model === undefined ? null : modelRecordFromDoc(modelRecordId(model), entries.model)
  if (record?.kind === 'builtin' && !model.startsWith('uploaded:')) content.modelRecord = record
  if (
    record?.kind === 'uploaded' &&
    model.startsWith('uploaded:') &&
    entries.modelBytes &&
    entries.modelBytes.byteLength === record.byteLength &&
    entries.modelBytes.byteLength <= LIMITS.modelBytes
  ) {
    content.modelRecord = record
    content.modelBytes = entries.modelBytes
  }
  if (model.startsWith('uploaded:') && !content.modelBytes) content.model = DEFAULT_MODEL
  return content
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
