/**
 * How decks are stored in Firestore, as plain data. firestore.rules enforces every limit here, so
 * keep the two in step.
 *
 *   decks/{deckId}                   the card: title, owner, who else has opened it, model
 *   decks/{deckId}/index/main        the index: section order, box ids, snapshot bookkeeping
 *   decks/{deckId}/sections/{id}     one section and its slides
 *   decks/{deckId}/boxes/{id}        one text box, or an image or a YouTube or Vimeo video on a slide
 *   decks/{deckId}/images/{id}       an image's file, written once and never changed
 *   decks/{deckId}/versions/{seq}    append-only snapshots of the whole deck
 *   decks/{deckId}/models/{modelId}  a model's parts: their names and glow colours
 *   decks/{deckId}/models/{modelId}/chunks/{n}   an imported model's file, in pieces, never changed
 *   decks/{deckId}/presence/{uid}    someone with the deck open: name, role, last seen
 *
 * Anyone signed in who has a deck's link may open and edit it, with a Google account or as a guest
 * (an anonymous account, one per device).
 *
 * Each section and each box is its own document with its own revision, so edits to different parts
 * never collide. Removing a part writes it again with `deleted: true`, since nothing may be deleted.
 *
 * This module has no Firebase imports, so tests and the main bundle can use it freely.
 */
import type { CameraPose, Focus } from '../brain/regions'
import {
  BACKDROP_THEMES,
  BRAIN_SIDES,
  DEFAULT_BRAIN_SIDE,
  DEFAULT_CURSOR_EFFECT,
  DEFAULT_PARTICLE_STYLE,
  type BackdropTheme,
  type BrainSide,
  type Section,
  type SlideSpec,
} from '../data/sections'
import type { TextBox } from '../deck/deckStore'
import { VIDEO_PATTERN } from '../deck/videoLink'

/**
 * 1 was the encrypted single-document envelope, and 2 the single shared deck with brain-only slide
 * focus. 3 has many decks, each with an owner, and slide focus by any model's part ids.
 */
export const SCHEMA_VERSION = 3

export const LIMITS = {
  textLength: 5000,
  /** Characters in each of a box's lists of text sizes and colours. */
  formatListLength: 4000,
  titleLength: 200,
  slidesPerSection: 30,
  sections: 60,
  boxes: 2000,
  /** Width and length of a box, in stage units. */
  boxSize: 200,
  snapshotJsonLength: 900_000,
  /** Model parts one slide can light up. */
  partsPerSlide: 20,
  /** Model paths one slide can trace. */
  pathsPerSlide: 10,
  /** Google accounts besides the owner a deck's card lists, so it shows under their Shared with me. */
  editors: 20,
  /** Guests' devices a deck's card lists, and the characters in a guest's name. */
  guests: 30,
  guestNameLength: 40,
  emailLength: 254,
  /** Parts one model can have. A model with more pieces is grouped into fewer, larger parts. */
  modelParts: 300,
  /** Characters in a part's name, and in the name of the node it came from. */
  partLabelLength: 120,
  partNodeLength: 200,
  /** An imported model file, and the pieces it is stored in (a Firestore document holds 1 MiB). */
  modelBytes: 25 * 1024 * 1024,
  chunkBytes: 900 * 1024,
  modelChunks: 30,
  /** An image's file, in one document. Larger pictures are made smaller before they are saved. */
  imageBytes: 900 * 1024,
  /** The longest side of an image, in pixels. */
  imagePixels: 4096,
} as const

// ---- Images -------------------------------------------------------------------------------------

/** The kinds of image file a deck keeps. Anything else is redrawn as one of these first. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
export type ImageType = (typeof IMAGE_TYPES)[number]

/** An image of a deck: what kind of file it is, its size in pixels, and the file. */
export interface ImageFile {
  id: string
  type: ImageType
  width: number
  height: number
  bytes: Uint8Array
}

/** Reads what an image document or deck file says about an image, or null if it is not one. */
export function imageInfoFromDoc(raw: unknown): Pick<ImageFile, 'type' | 'width' | 'height'> | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { type, width, height } = raw as Record<string, unknown>
  const isSide = (value: unknown): value is number =>
    Number.isInteger(value) && (value as number) >= 1 && (value as number) <= LIMITS.imagePixels
  if (!(IMAGE_TYPES as readonly unknown[]).includes(type) || !isSide(width) || !isSide(height)) return null
  return { type: type as ImageType, width, height }
}

/** The ids of the images a deck's boxes show, each once. */
export function imageIdsOf(boxes: Iterable<{ image?: string }>): string[] {
  const ids = new Set<string>()
  for (const box of boxes) if (box.image) ids.add(box.image)
  return [...ids]
}

/** How often the app saves a version while people edit. The rules allow one every 4 minutes or more. */
export const SNAPSHOT_INTERVAL_MS = 5 * 60_000

export const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** The model a deck shows when it names no other. */
export const DEFAULT_MODEL = 'builtin:brain'
export const MODEL_PATTERN = /^(builtin|uploaded):[A-Za-z0-9_-]{1,64}$/

/** A deck's card: what My decks lists, and who may do what with the deck. */
export interface DeckCard {
  id: string
  title: string
  ownerUid: string
  ownerEmail: string
  /** The Google accounts besides the owner that have opened the deck by its link, lower case. */
  editorEmails: string[]
  /** The anonymous accounts guests opened it with, one per device. */
  guestUids: string[]
  model: string
  trashed: boolean
  createdAt: number
  /** When anyone last saved a change to the deck, in milliseconds. */
  editedAt: number
}

/** The card fields people may change. */
export type CardChange = Partial<Pick<DeckCard, 'title' | 'editorEmails' | 'trashed' | 'model'>>

// ---- Models -------------------------------------------------------------------------------------

/** The settings record of the built-in brain, which holds only the names and colours given to its parts. */
export const BRAIN_RECORD_ID = 'brain'

/** One part of a model, as its settings keep it. */
export interface ModelPartInfo {
  /** For an imported model, `n` and the index of the node it came from; for the brain, the region id. */
  id: string
  /** The node's name in the file, for an imported model. */
  node: string
  /** The name people gave it. Empty until they do. */
  label: string
  /** Glow colour, #rrggbb, or empty for the model's own. */
  color: string
}

/** A model a deck can show, and what people have called its parts. */
export interface ModelRecord {
  id: string
  kind: 'uploaded' | 'builtin'
  /** The imported file's name. */
  name: string
  format: 'glb' | 'gltf' | ''
  byteLength: number
  /** Pieces the file is stored in; 0 for the brain's record. */
  chunkCount: number
  parts: ModelPartInfo[]
  /** Whether someone has confirmed the parts' names since it was imported. */
  onboarded: boolean
}

/** An id nobody can guess, for a deck or an imported model, since anyone with a deck's link can edit it. */
export function newId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(20))
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
}

/** The model a deck card names, as a model record id: `uploaded:abc` is abc, and the brain has its own. */
export function modelRecordId(model: string): string {
  return model.startsWith('uploaded:') ? model.slice('uploaded:'.length) : BRAIN_RECORD_ID
}

const COLOR_PATTERN = /^#[0-9a-f]{6}$/
const oneLine = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/[\n\r]+/g, ' ').slice(0, max) : ''

/** A model record as it is stored: its parts as parallel lists, which the rules can check in one pass. */
export function modelRecordToDoc(record: Omit<ModelRecord, 'id'>): Record<string, unknown> {
  const parts = record.parts.slice(0, LIMITS.modelParts)
  return {
    kind: record.kind,
    name: oneLine(record.name, LIMITS.titleLength) || 'Model',
    format: record.format,
    byteLength: Math.max(0, Math.round(record.byteLength)),
    chunkCount: record.chunkCount,
    partIds: parts.map((p) => p.id),
    partNodes: parts.map((p) => oneLine(p.node, LIMITS.partNodeLength)),
    partLabels: parts.map((p) => oneLine(p.label, LIMITS.partLabelLength).trim()),
    partColors: parts.map((p) => (COLOR_PATTERN.test(p.color) ? p.color : '')),
    onboarded: record.onboarded,
    deleted: false,
  }
}

/** Reads a stored model record, or null if it is removed or not a model record. */
export function modelRecordFromDoc(id: string, raw: unknown): ModelRecord | null {
  if (!isRecord(raw) || raw.deleted === true) return null
  if (raw.kind !== 'uploaded' && raw.kind !== 'builtin') return null
  const ids = Array.isArray(raw.partIds) ? (raw.partIds as unknown[]) : []
  const list = (value: unknown) => (Array.isArray(value) ? (value as unknown[]) : [])
  const [nodes, labels, colors] = [list(raw.partNodes), list(raw.partLabels), list(raw.partColors)]
  const seen = new Set<string>()
  const parts: ModelPartInfo[] = []
  ids.forEach((partId, i) => {
    if (typeof partId !== 'string' || !ID_PATTERN.test(partId) || seen.has(partId)) return
    seen.add(partId)
    const color = typeof colors[i] === 'string' && COLOR_PATTERN.test(colors[i] as string) ? (colors[i] as string) : ''
    parts.push({
      id: partId,
      node: oneLine(nodes[i], LIMITS.partNodeLength),
      label: oneLine(labels[i], LIMITS.partLabelLength),
      color,
    })
  })
  const count = Number(raw.chunkCount)
  return {
    id,
    kind: raw.kind,
    name: oneLine(raw.name, LIMITS.titleLength),
    format: raw.format === 'glb' || raw.format === 'gltf' ? raw.format : '',
    byteLength: Number.isFinite(raw.byteLength) ? (raw.byteLength as number) : 0,
    chunkCount: Number.isInteger(count) && count >= 0 && count <= LIMITS.modelChunks ? count : 0,
    parts: parts.slice(0, LIMITS.modelParts),
    onboarded: raw.onboarded === true,
  }
}

const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

export const normalizeEmail = (email: string) => email.trim().toLowerCase()

export const isEmail = (email: string) => email.length <= LIMITS.emailLength && EMAIL_PATTERN.test(email)

export type PartKind = 'section' | 'box'

/** A section as stored: everything except its id, which is the document id. */
export type SectionData = Omit<Section, 'id'>
/** A text box as stored: everything except its id, which is the document id. */
export type BoxData = Omit<TextBox, 'id'>
export type PartData = SectionData | BoxData

/** The fields every document carries. `updatedAt` is a server timestamp. */
export interface Stamp {
  schemaVersion: number
  revision: number
  updatedBy: string
}

/** What the app knows about one part on the server. Revision 0 means it has never been saved. */
export interface RemotePart<T extends PartData = PartData> {
  revision: number
  /** Null when the part was removed (or never existed). */
  data: T | null
}

export interface DeckIndex {
  revision: number
  sectionOrder: string[]
  boxIds: string[]
  snapshotSeq: number
  /** When the last version was saved, in milliseconds, by the server's clock. */
  lastSnapshotAt: number
}

/** The whole deck at one moment, as a version stores it. */
export interface DeckSnapshot {
  sectionOrder: string[]
  sections: Record<string, SectionData>
  boxes: Record<string, BoxData>
}

export const partKey = (kind: PartKind, id: string) => `${kind}:${id}`

export function parsePartKey(key: string): { kind: PartKind; id: string } {
  const at = key.indexOf(':')
  return { kind: key.slice(0, at) as PartKind, id: key.slice(at + 1) }
}

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high)

/** Unique ids from a list, as many as `max`. */
function idList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return []
  const ids = value.filter((id): id is string => typeof id === 'string' && ID_PATTERN.test(id))
  return [...new Set(ids)].slice(0, max)
}

/** A finite number rounded to 4 places, or undefined. */
const tidy = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : undefined

function cleanPose(raw: unknown): CameraPose | undefined {
  if (!isRecord(raw)) return undefined
  const yaw = tidy(raw.yaw)
  const pitch = tidy(raw.pitch)
  if (yaw === undefined || pitch === undefined || Math.abs(yaw) > 100 || Math.abs(pitch) > 100) return undefined
  const pose: CameraPose = { yaw, pitch }
  const distance = tidy(raw.distance)
  if (distance !== undefined && distance > 0 && distance < 1000) pose.distance = distance
  return pose
}

/**
 * A slide's focus as it is saved: the parts and paths it lights, and its camera view if it has its
 * own. Decks saved before models became pluggable call parts "regions" and paths "circuits".
 */
function cleanFocus(focus: unknown): Focus {
  const raw = isRecord(focus) ? focus : {}
  const clean: Focus = {
    parts: idList(raw.parts ?? raw.regions, LIMITS.partsPerSlide),
    paths: idList(raw.paths ?? raw.circuits, LIMITS.pathsPerSlide),
  }
  const pose = cleanPose(raw.pose)
  if (pose) clean.pose = pose
  return clean
}

const poseToStored = (pose?: CameraPose) =>
  pose ? [pose.yaw, pose.pitch, ...(pose.distance !== undefined ? [pose.distance] : [])].join(',') : ''

function poseFromStored(value: unknown): CameraPose | undefined {
  if (typeof value !== 'string' || !value) return undefined
  const [yaw, pitch, distance] = value.split(',').map(Number)
  return cleanPose({ yaw, pitch, distance })
}

const CURSOR_EFFECTS: readonly string[] = ['part', 'ripple', 'off']
const PARTICLE_STYLES: readonly string[] = ['plain', 'sparkle']

/**
 * A slide as saved. The brain's side is kept only when it is not the default, like the section
 * options, and the slide's own look only where it picked one.
 */
function cleanSlide(slide: SlideSpec): SlideSpec {
  const clean: SlideSpec = {
    id: String(slide.id),
    title: typeof slide.title === 'string' ? slide.title : '',
    focus: cleanFocus(slide.focus),
  }
  if (isStoredSide(slide.side)) clean.side = slide.side
  if ((BACKDROP_THEMES as readonly unknown[]).includes(slide.backdrop)) clean.backdrop = slide.backdrop
  if (CURSOR_EFFECTS.includes(slide.cursorEffect as string)) clean.cursorEffect = slide.cursorEffect
  if (PARTICLE_STYLES.includes(slide.particles as string)) clean.particles = slide.particles
  return clean
}

/** A section's content. Fields that are left out stay left out, because Firestore cannot store undefined. */
export function sectionToData(section: Section): SectionData {
  const data: SectionData = {
    title: section.title,
    backdrop: section.backdrop,
    slides: section.slides.map(cleanSlide),
  }
  if (section.cursorEffect && section.cursorEffect !== DEFAULT_CURSOR_EFFECT) data.cursorEffect = section.cursorEffect
  if (section.particles && section.particles !== DEFAULT_PARTICLE_STYLE) data.particles = section.particles
  return data
}

/**
 * How a section's slides are stored: one list per field, one entry per slide, in order. Rules cannot
 * loop over a list of maps, but they can check a whole list of strings at once, so this lets them
 * check every slide of any length section within their per-request budget.
 */
interface StoredSlides {
  slideIds: string[]
  slideTitles: string[]
  /** The model parts each slide lights, comma separated. */
  slideParts: string[]
  /** The model paths each slide traces, comma separated. */
  slidePaths: string[]
  /** Each slide's own camera view as "yaw,pitch[,distance]", or ''. Left out when no slide has one. */
  slideViews?: string[]
  /** 'left', 'center', 'none' or '' (the right), for where the model sits. Left out when every slide has it on the right. */
  slideSides?: string[]
  /** Each slide's own backdrop, or '' to use the section's. Left out when no slide has its own. */
  slideBackdrops?: string[]
  /** Each slide's own cursor effect, or ''. */
  slideCursors?: string[]
  /** Each slide's own dot style, or ''. */
  slideParticles?: string[]
}

/** A place for the model other than the default, which is stored as ''. */
const isStoredSide = (value: unknown): value is BrainSide =>
  value !== DEFAULT_BRAIN_SIDE && (BRAIN_SIDES as readonly unknown[]).includes(value)

/** The slide fields that are stored as an optional list of their own, with '' for "not set". */
const OPTIONAL_SLIDE_LISTS = [
  ['side', 'slideSides'],
  ['backdrop', 'slideBackdrops'],
  ['cursorEffect', 'slideCursors'],
  ['particles', 'slideParticles'],
] as const

function slidesToStored(slides: SlideSpec[]): StoredSlides {
  const stored: StoredSlides = {
    slideIds: slides.map((slide) => slide.id),
    slideTitles: slides.map((slide) => slide.title),
    slideParts: slides.map((slide) => slide.focus.parts.join(',')),
    slidePaths: slides.map((slide) => slide.focus.paths.join(',')),
  }
  if (slides.some((slide) => slide.focus.pose))
    stored.slideViews = slides.map((slide) => poseToStored(slide.focus.pose))
  for (const [field, list] of OPTIONAL_SLIDE_LISTS) {
    if (slides.some((slide) => slide[field])) stored[list] = slides.map((slide) => slide[field] ?? '')
  }
  return stored
}

function slidesFromStored(raw: Record<string, unknown>): SlideSpec[] | null {
  const { slideIds, slideTitles, slideParts, slidePaths } = raw
  if (![slideIds, slideTitles, slideParts, slidePaths].every(Array.isArray)) return null
  const views = Array.isArray(raw.slideViews) ? (raw.slideViews as unknown[]) : []
  const split = (list: unknown, i: number) => String((list as unknown[])[i] ?? '').split(',')
  const optional = (list: string) => (Array.isArray(raw[list]) ? (raw[list] as unknown[]) : [])
  const [sides, backdrops, cursors, particles] = OPTIONAL_SLIDE_LISTS.map(([, list]) => optional(list))
  const ids = slideIds as unknown[]
  return ids.map((id, i) => {
    const slide: SlideSpec = {
      id: String(id),
      title: String((slideTitles as unknown[])[i] ?? ''),
      focus: cleanFocus({ parts: split(slideParts, i), paths: split(slidePaths, i), pose: poseFromStored(views[i]) }),
    }
    if (isStoredSide(sides[i])) slide.side = sides[i] as BrainSide
    if ((BACKDROP_THEMES as readonly unknown[]).includes(backdrops[i])) slide.backdrop = backdrops[i] as BackdropTheme
    if (CURSOR_EFFECTS.includes(cursors[i] as string)) slide.cursorEffect = cursors[i] as SlideSpec['cursorEffect']
    if (PARTICLE_STYLES.includes(particles[i] as string)) slide.particles = particles[i] as SlideSpec['particles']
    return slide
  })
}

/**
 * A box as stored. Positions are kept on screen and sizes within what the rules accept; a length
 * under one unit means "fit the text", which is the same as leaving it out.
 */
export function boxToData(box: TextBox): BoxData {
  const data: BoxData = {
    slide: box.slide,
    text: box.text,
    x: clamp(box.x, 0, 1),
    y: clamp(box.y, 0, 1),
    style: box.style,
    color: box.color,
    look: box.look,
  }
  if (box.sizes) data.sizes = box.sizes
  if (box.colors) data.colors = box.colors
  if (box.width !== undefined && box.width >= 1) data.width = Math.min(box.width, LIMITS.boxSize)
  if (box.height !== undefined && box.height >= 1) data.height = Math.min(box.height, LIMITS.boxSize)
  if (box.align === 'center' || box.align === 'right') data.align = box.align
  if (box.image !== undefined) data.image = box.image
  else if (box.video !== undefined) data.video = box.video
  return data
}

/** Whether a box has anything to keep: some text, an image or a video. */
export const hasContent = (box: Pick<BoxData, 'text' | 'image' | 'video'>) =>
  box.image !== undefined || box.video !== undefined || box.text.trim() !== ''

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Reads a section from its app shape (`slides`) or its stored shape (`slideIds` and friends). */
function readSection(raw: Record<string, unknown>): SectionData | null {
  if (typeof raw.title !== 'string') return null
  if (!(BACKDROP_THEMES as readonly unknown[]).includes(raw.backdrop)) return null
  const slides = Array.isArray(raw.slides)
    ? (raw.slides as unknown[]).filter(isRecord).map((slide) => cleanSlide(slide as unknown as SlideSpec))
    : slidesFromStored(raw)
  if (!slides) return null
  const section: SectionData = { title: raw.title, backdrop: raw.backdrop as BackdropTheme, slides }
  if (raw.cursorEffect === 'ripple' || raw.cursorEffect === 'off') section.cursorEffect = raw.cursorEffect
  if (raw.particles === 'sparkle') section.particles = raw.particles
  return section
}

/** Reads the content of a stored section document, or null if it is removed or not a section. */
export function sectionFromDoc(raw: unknown): SectionData | null {
  if (!isRecord(raw) || raw.deleted === true) return null
  return readSection(raw)
}

/** Reads the content fields of a stored box, or null if it is removed or not a box. */
export function boxFromDoc(raw: unknown): BoxData | null {
  if (!isRecord(raw) || raw.deleted === true) return null
  if (typeof raw.slide !== 'string' || typeof raw.text !== 'string') return null
  if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null
  const pick = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
    options.includes(value as T) ? (value as T) : fallback
  const box: BoxData = {
    slide: raw.slide,
    text: raw.text,
    x: raw.x as number,
    y: raw.y as number,
    style: pick(raw.style, ['title', 'heading', 'body', 'small'], 'body'),
    color: pick(raw.color, ['white', 'grey', 'black'], 'white'),
    look: pick(raw.look, ['clear', 'frosted'], 'clear'),
  }
  if (typeof raw.sizes === 'string' && raw.sizes) box.sizes = raw.sizes
  if (typeof raw.colors === 'string' && raw.colors) box.colors = raw.colors
  if (Number.isFinite(raw.width)) box.width = raw.width as number
  if (Number.isFinite(raw.height)) box.height = raw.height as number
  if (raw.align === 'center' || raw.align === 'right') box.align = raw.align
  if (typeof raw.image === 'string' && ID_PATTERN.test(raw.image)) box.image = raw.image
  else if (typeof raw.video === 'string' && VIDEO_PATTERN.test(raw.video)) box.video = raw.video
  return box
}

export function partFromDoc(kind: PartKind, raw: unknown): PartData | null {
  return kind === 'section' ? sectionFromDoc(raw) : boxFromDoc(raw)
}

/**
 * The document to save for a part. A removed part is saved with its last content and
 * `deleted: true`, so restoring it later needs nothing but its history.
 */
export function partDocument(
  kind: PartKind,
  data: PartData | null,
  previous: PartData | null,
  revision: number,
  uid: string,
): Record<string, unknown> {
  const content = data ?? previous ?? emptyPart(kind)
  return {
    ...storedContent(kind, content),
    deleted: data === null,
    schemaVersion: SCHEMA_VERSION,
    revision,
    updatedBy: uid,
  }
}

/** A part's content fields as they are stored. */
export function storedContent(kind: PartKind, content: PartData): Record<string, unknown> {
  if (kind === 'box') return { ...content }
  const { slides, ...section } = content as SectionData
  return { ...section, ...slidesToStored(slides) }
}

/** What a tombstone holds for a part that is removed before it was ever saved with content. */
function emptyPart(kind: PartKind): PartData {
  return kind === 'section'
    ? {
        title: 'Removed section',
        backdrop: 'blue',
        slides: [{ id: 'removed', title: '', focus: { parts: [], paths: [] } }],
      }
    : { slide: 'removed', text: '', x: 0, y: 0, style: 'body', color: 'white', look: 'clear' }
}

/** Why a part cannot be saved, in words for the person editing, or null if it is fine. */
export function partProblem(kind: PartKind, data: PartData | null): string | null {
  if (data === null) return null
  if (kind === 'box') {
    const box = data as BoxData
    if (box.text.length > LIMITS.textLength)
      return `A text box can hold up to ${LIMITS.textLength.toLocaleString()} characters.`
    if (Math.max(box.sizes?.length ?? 0, box.colors?.length ?? 0) > LIMITS.formatListLength) {
      return 'This text box changes size or colour too many times. Make more of it match.'
    }
    if (!ID_PATTERN.test(box.slide)) return 'This text box is on a slide the deck does not know.'
    if (box.image !== undefined && !ID_PATTERN.test(box.image)) return 'This image is not one the deck knows.'
    if (box.video !== undefined && (box.image !== undefined || !VIDEO_PATTERN.test(box.video)))
      return 'This video isn’t a YouTube or Vimeo video the app can play.'
    return null
  }
  const section = data as SectionData
  if (!section.title.trim()) return 'A section needs a title.'
  if (section.title.length > LIMITS.titleLength) return `Section titles can be up to ${LIMITS.titleLength} characters.`
  if (section.slides.length === 0) return 'A section needs at least one slide.'
  if (section.slides.length > LIMITS.slidesPerSection)
    return `A section can have up to ${LIMITS.slidesPerSection} slides.`
  if (section.slides.some((slide) => slide.title.length > LIMITS.titleLength || !ID_PATTERN.test(slide.id))) {
    return `Slide titles can be up to ${LIMITS.titleLength} characters.`
  }
  return null
}

/** True when two stored values are the same, whatever the order of their keys. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameData(item, b[i]))
  if (!isRecord(a) || !isRecord(b) || Array.isArray(b)) return false
  const keys = Object.keys(a).filter((key) => a[key] !== undefined)
  const otherKeys = Object.keys(b).filter((key) => b[key] !== undefined)
  return keys.length === otherKeys.length && keys.every((key) => sameData(a[key], b[key]))
}

/**
 * The ids in `ids`, put in the order `wanted` gives them. Ids `wanted` leaves out (say, a section
 * someone else just added) keep their order after the rest.
 */
export function arrangeLike(ids: string[], wanted: string[]): string[] {
  const present = new Set(ids)
  const first = wanted.filter((id, i) => present.has(id) && wanted.indexOf(id) === i)
  const placed = new Set(first)
  return [...first, ...ids.filter((id) => !placed.has(id))]
}

export function encodeSnapshot(snapshot: DeckSnapshot): string {
  return JSON.stringify(snapshot)
}

export function decodeSnapshot(json: string): DeckSnapshot | null {
  try {
    return readSnapshot(JSON.parse(json) as unknown)
  } catch {
    return null
  }
}

/** Reads a whole deck from parsed JSON, keeping only valid sections and boxes. */
export function readSnapshot(raw: unknown): DeckSnapshot | null {
  if (!isRecord(raw) || !Array.isArray(raw.sectionOrder) || !isRecord(raw.sections) || !isRecord(raw.boxes)) return null
  const sections: Record<string, SectionData> = {}
  for (const [id, value] of Object.entries(raw.sections)) {
    const section = sectionFromDoc(value)
    if (section && ID_PATTERN.test(id)) sections[id] = section
  }
  const boxes: Record<string, BoxData> = {}
  for (const [id, value] of Object.entries(raw.boxes)) {
    const box = boxFromDoc(value)
    if (box && ID_PATTERN.test(id)) boxes[id] = box
  }
  const sectionOrder = (raw.sectionOrder as unknown[]).filter(
    (id, i, all): id is string => typeof id === 'string' && Object.hasOwn(sections, id) && all.indexOf(id) === i,
  )
  return { sectionOrder, sections, boxes }
}

/** The deck in the app's own shape, in section order. */
export function snapshotToDeck(snapshot: DeckSnapshot): { sections: Section[]; boxes: TextBox[] } {
  return {
    sections: snapshot.sectionOrder.map((id) => ({ id, ...snapshot.sections[id] })),
    boxes: Object.entries(snapshot.boxes).map(([id, box]) => ({ id, ...box })),
  }
}

export function deckToSnapshot(sections: Section[], boxes: TextBox[]): DeckSnapshot {
  const snapshot: DeckSnapshot = { sectionOrder: [], sections: {}, boxes: {} }
  for (const section of sections) {
    snapshot.sectionOrder.push(section.id)
    snapshot.sections[section.id] = sectionToData(section)
  }
  for (const box of boxes) {
    if (hasContent(box)) snapshot.boxes[box.id] = boxToData(box)
  }
  return snapshot
}

const millisOf = (value: unknown) => {
  const time = value as { toMillis?: () => number } | null
  return typeof time?.toMillis === 'function' ? time.toMillis() : typeof value === 'number' ? value : 0
}

/** Reads a deck card document, or null if it is not one. */
export function cardFromDoc(id: string, raw: unknown): DeckCard | null {
  if (!isRecord(raw) || typeof raw.title !== 'string' || typeof raw.ownerUid !== 'string') return null
  const editorEmails = Array.isArray(raw.editorEmails)
    ? raw.editorEmails.filter((email): email is string => typeof email === 'string')
    : []
  const guestUids = Array.isArray(raw.guestUids)
    ? raw.guestUids.filter((uid): uid is string => typeof uid === 'string')
    : []
  return {
    id,
    title: raw.title,
    ownerUid: raw.ownerUid,
    ownerEmail: typeof raw.ownerEmail === 'string' ? raw.ownerEmail : '',
    editorEmails,
    guestUids,
    model: typeof raw.model === 'string' && MODEL_PATTERN.test(raw.model) ? raw.model : DEFAULT_MODEL,
    trashed: raw.trashed === true,
    createdAt: millisOf(raw.createdAt),
    editedAt: millisOf(raw.editedAt),
  }
}

/** A deck title as stored: trimmed, on one line, and within the limit. */
export function cleanTitle(title: string, fallback = 'Untitled deck'): string {
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, LIMITS.titleLength)
  return clean || fallback
}

/**
 * What the signed-in person may do with a deck. Anyone signed in with its link edits it: as its
 * owner, with a Google account, or as a guest. Nobody edits a deck in the Trash.
 */
export function roleIn(
  card: DeckCard,
  user: { uid: string; isGuest: boolean } | null,
): 'owner' | 'editor' | 'guest' | 'viewer' {
  if (!user) return 'viewer'
  if (card.ownerUid === user.uid) return 'owner'
  if (card.trashed) return 'viewer'
  return user.isGuest ? 'guest' : 'editor'
}

/** The name a guest gives themselves: one line, trimmed, within the limit. */
export function cleanName(name: string): string {
  return (
    name
      // eslint-disable-next-line no-control-regex -- control characters are exactly what goes
      .replace(/[\x00-\x1f\x7f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, LIMITS.guestNameLength)
  )
}

/**
 * Why a whole deck cannot be saved, in words for the person importing or copying it, or null if it
 * is fine. Checks everything the rules check, so a deck that passes here saves.
 */
export function snapshotProblem(snapshot: DeckSnapshot): string | null {
  if (snapshot.sectionOrder.length === 0) return 'The deck has no sections.'
  if (snapshot.sectionOrder.length > LIMITS.sections) return `A deck can have up to ${LIMITS.sections} sections.`
  if (Object.keys(snapshot.boxes).length > LIMITS.boxes) return `A deck can have up to ${LIMITS.boxes} text boxes.`
  for (const id of snapshot.sectionOrder) {
    const problem = partProblem('section', snapshot.sections[id])
    if (problem) return problem
  }
  for (const box of Object.values(snapshot.boxes)) {
    const problem = partProblem('box', box)
    if (problem) return problem
  }
  return null
}
