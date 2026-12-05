/**
 * The open deck's images, as the slides show them: each one downloaded once and kept as a local URL
 * for as long as the page is open (an image never changes once saved). Adding a picture: preparing the
 * file, saving it into the deck, and putting it on the slide. No Firebase imports; the Firebase side
 * (src/sync/images.ts) loads on demand.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { useSession } from '../sync/session'
import { layoutViewport, unitPx } from '../viewport'
import { imageBoxSize, useDeck } from './deckStore'
import { ImageFileError, prepareImage } from './imageFile'

const sync = () => import('../sync/images')

export type ImageState = { status: 'loading' } | { status: 'ready'; url: string } | { status: 'missing' }

interface ImageStore {
  /** By deck id and image id. */
  images: Record<string, ImageState>
  /** Pictures being saved into the deck, and why the last one could not be. */
  adding: number
  problem: string | null
  /** Whether the box for pasting a YouTube or Vimeo link is open. */
  askingVideo: boolean
}

export const useImages = create<ImageStore>(() => ({ images: {}, adding: 0, problem: null, askingVideo: false }))

const keyOf = (deckId: string, imageId: string) => `${deckId}/${imageId}`

function setImage(key: string, state: ImageState) {
  useImages.setState((s) => ({ images: { ...s.images, [key]: state } }))
}

function showBytes(key: string, bytes: Uint8Array, type: string) {
  setImage(key, { status: 'ready', url: URL.createObjectURL(new Blob([bytes as BlobPart], { type })) })
}

/** Starts downloading an image, unless it is here already or on its way. */
function load(deckId: string, imageId: string) {
  const key = keyOf(deckId, imageId)
  const known = useImages.getState().images[key]
  if (known && known.status !== 'missing') return
  setImage(key, { status: 'loading' })
  sync()
    .then(({ readImage }) => readImage(deckId, imageId))
    .then((image) => showBytes(key, image.bytes, image.type))
    .catch(() => setImage(key, { status: 'missing' }))
}

/** One of the open deck's images, downloading it the first time it is asked for. */
export function useDeckImage(imageId: string): ImageState {
  const deckId = useSession((s) => s.deckId)
  const state = useImages((s) => (deckId ? s.images[keyOf(deckId, imageId)] : undefined))
  useEffect(() => {
    if (deckId) load(deckId, imageId)
  }, [deckId, imageId])
  return state ?? { status: 'loading' }
}

/** Tries again to download an image that could not be, as when the connection came back. */
export function retryImage(imageId: string) {
  const deckId = useSession.getState().deckId
  if (deckId) load(deckId, imageId)
}

const isPicture = (file: File) => file.type.startsWith('image/') || /\.(heic|heif|avif|svg)$/i.test(file.name)

/** Whether a paste or drop carries pictures. */
export const hasPictures = (files: FileList | File[] | undefined | null) => Array.from(files ?? []).some(isPicture)

/**
 * Saves pictures into the open deck and puts each on the current slide, selected. `at` is the point
 * on screen, in pixels, that the first one is centred on (a drop); left out, they go where a new box
 * would. Returns once all are added or have failed; a failure shows in `problem`.
 */
export async function addPictures(files: FileList | File[], at?: { x: number; y: number }) {
  const deckId = useSession.getState().deckId
  const pictures = Array.from(files).filter(isPicture)
  if (!deckId || pictures.length === 0) return
  useImages.setState((s) => ({ adding: s.adding + pictures.length, problem: null }))
  const slide = useDeck.getState().slide
  for (const [n, file] of pictures.entries()) {
    try {
      const prepared = await prepareImage(file)
      const { uploadImage } = await sync()
      const id = await uploadImage(deckId, prepared)
      // Shown straight from this device, with no download.
      showBytes(keyOf(deckId, id), prepared.bytes, prepared.type)
      const deck = useDeck.getState()
      // Still the same deck and slide, and still editing: otherwise the picture is saved but not placed.
      if (useSession.getState().deckId !== deckId || deck.slide !== slide || !deck.inputMode) continue
      deck.addImage(
        { id, width: prepared.width, height: prepared.height },
        at && n === 0 ? corner(prepared, at) : undefined,
      )
    } catch (error) {
      const message =
        error instanceof ImageFileError ? error.message : `The picture couldn’t be added. ${(error as Error).message}`
      useImages.setState({ problem: message })
    } finally {
      useImages.setState((s) => ({ adding: s.adding - 1 }))
    }
  }
}

/**
 * Where the top left corner of a new image goes, as fractions of the screen, so that it is centred on
 * a point in pixels and stays on screen.
 */
function corner(image: { width: number; height: number }, at: { x: number; y: number }) {
  const screen = layoutViewport()
  const unit = unitPx()
  const size = imageBoxSize(image)
  const width = (size.width * unit) / screen.width
  const height = (size.height * unit) / screen.height
  const within = (value: number, room: number) => Math.min(Math.max(value, 0), Math.max(0, 1 - room))
  return { x: within(at.x / screen.width - width / 2, width), y: within(at.y / screen.height - height / 2, height) }
}
