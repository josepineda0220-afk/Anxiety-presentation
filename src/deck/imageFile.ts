/**
 * Getting a picture ready to save in a deck: a JPEG, PNG, WebP or GIF file that fits in one Firestore
 * document (LIMITS.imageBytes), no more than LIMITS.imagePixels on a side.
 *
 * Every picture is drawn again, which leaves behind what a camera writes into a photo (where it was
 * taken, the device) before the deck shares it with anyone, and turns an SVG or an iPhone's HEIC
 * (where the browser can read it) into a plain image. Only a GIF that already fits is kept as it is,
 * so it still moves.
 */
import { IMAGE_TYPES, LIMITS, type ImageType } from '../sync/schema'

export interface PreparedImage {
  type: ImageType
  width: number
  height: number
  bytes: Uint8Array
}

/** The longest side a redrawn picture gets, in pixels: sharp on a large screen, and small to store. */
const REDRAW_SIDE = 2048

/** Why a file can't be added as an image, in words for the person adding it. */
export class ImageFileError extends Error {}

function loadElement(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  const element = new Image()
  element.decoding = 'async'
  element.src = url
  return element
    .decode()
    .then(() => element)
    .catch(() => {
      throw new ImageFileError('This file isn’t a picture this browser can open. Try a JPEG, PNG, WebP or GIF.')
    })
    .finally(() => URL.revokeObjectURL(url))
}

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

/** The picture drawn at this size. */
function draw(element: HTMLImageElement, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new ImageFileError('This browser can’t prepare the picture.')
  context.imageSmoothingQuality = 'high'
  context.drawImage(element, 0, 0, width, height)
  return canvas
}

/**
 * The picture as a file that fits, made smaller and more compressed step by step. WebP keeps
 * transparency; a browser that cannot write WebP gets PNG for a picture that might be transparent,
 * and JPEG for a photo.
 */
async function redraw(element: HTMLImageElement, sourceType: string): Promise<PreparedImage> {
  // An SVG with no size of its own reports 0; it is drawn at a size that suits a slide.
  const naturalWidth = element.naturalWidth || 1200
  const naturalHeight = element.naturalHeight || 900
  let scale = Math.min(1, REDRAW_SIDE / Math.max(naturalWidth, naturalHeight))
  const maybeClear = !/jpe?g/i.test(sourceType)
  for (let attempt = 0; attempt < 8; attempt++) {
    const width = Math.max(1, Math.round(naturalWidth * scale))
    const height = Math.max(1, Math.round(naturalHeight * scale))
    const canvas = draw(element, width, height)
    for (const quality of [0.86, 0.74, 0.6]) {
      let blob = await encode(canvas, 'image/webp', quality)
      // Browsers hand back a PNG for a kind of file they cannot write.
      if (blob?.type !== 'image/webp') blob = await encode(canvas, maybeClear ? 'image/png' : 'image/jpeg', quality)
      if (!blob || !(IMAGE_TYPES as readonly string[]).includes(blob.type)) continue
      if (blob.size <= LIMITS.imageBytes) {
        return { type: blob.type as ImageType, width, height, bytes: new Uint8Array(await blob.arrayBuffer()) }
      }
      // A PNG does not get smaller with a lower quality.
      if (blob.type === 'image/png') break
    }
    scale *= 0.75
  }
  throw new ImageFileError('This picture is too detailed to add. Try a smaller one.')
}

/** Reads a picked, pasted or dropped file and returns it ready to save. Throws ImageFileError. */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  if (file.size === 0) throw new ImageFileError('This file is empty.')
  if (file.size > 60 * 1024 * 1024) throw new ImageFileError('This file is too large to be a picture for a slide.')
  const element = await loadElement(file)
  const { naturalWidth: width, naturalHeight: height } = element
  const fits =
    file.type === 'image/gif' &&
    file.size <= LIMITS.imageBytes &&
    width >= 1 &&
    height >= 1 &&
    Math.max(width, height) <= LIMITS.imagePixels
  if (fits) return { type: file.type as ImageType, width, height, bytes: new Uint8Array(await file.arrayBuffer()) }
  return redraw(element, file.type)
}
