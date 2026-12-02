/**
 * What a deck's model offers slides: its parts (each lit as a unit, in its own colour) and, for the
 * built-in brain, its paths. The built-in brain and imported models are described the same way, so
 * framing, glowing and the model settings work for either.
 *
 * No Three.js or Firebase imports, so tests and every bundle can use it.
 */
import { CIRCUITS, REGIONS, type CameraPose, type RegionId } from '../brain/regions'
import type { ModelRecord } from '../sync/schema'

export interface CatalogPart {
  /** The id slides name, and the key its settings are kept under. */
  id: string
  label: string
  /** Mesh nodes that light up with it. For an imported model, the part id itself. */
  nodes: string[]
  /** Glow colour, #rrggbb. */
  color: string
  /** How a slide that lights it is seen, unless the slide has its own view. */
  view?: CameraPose
}

export interface CatalogPath {
  id: string
  label: string
  /** Stops in loop order, each with the nodes and colour it lights. */
  stops: { nodes: string[]; color: string }[]
  view?: CameraPose
}

export interface ModelCatalog {
  kind: 'brain' | 'uploaded'
  /**
   * How far back the camera sits for the whole model, in bounding-sphere fits. The brain is rounded and
   * fills little of its sphere, so it can come closer than a boxy model, whose corners would otherwise
   * crowd the edges as it turns.
   */
  wholeFit: number
  parts: CatalogPart[]
  paths: CatalogPath[]
  part: (id: string) => CatalogPart | undefined
  path: (id: string) => CatalogPath | undefined
}

/** Glow colours given to an imported model's parts in turn, before anyone picks their own. */
export const PART_PALETTE = ['#ff6a2b', '#3fb6ff', '#e8b65f', '#22dcc0', '#a06bff', '#ff5c8a', '#7bd85a', '#5a6dff']

export const isColor = (value: string) => /^#[0-9a-f]{6}$/.test(value)

function catalog(kind: ModelCatalog['kind'], parts: CatalogPart[], paths: CatalogPath[]): ModelCatalog {
  const partById = new Map(parts.map((p) => [p.id, p]))
  const pathById = new Map(paths.map((p) => [p.id, p]))
  const wholeFit = kind === 'brain' ? 0.8 : 1.15
  return { kind, wholeFit, parts, paths, part: (id) => partById.get(id), path: (id) => pathById.get(id) }
}

/** Labels and colours someone has given parts in the model settings, by part id. */
function overrides(record: ModelRecord | null | undefined) {
  return new Map((record?.parts ?? []).map((p) => [p.id, p]))
}

/** The built-in brain, with any names and colours the deck has given its parts. */
export function brainCatalog(settings?: ModelRecord | null): ModelCatalog {
  const own = overrides(settings)
  const parts = Object.values(REGIONS).map((region): CatalogPart => {
    const mine = own.get(region.id)
    return {
      id: region.id,
      label: mine?.label || region.label,
      nodes: region.nodes,
      color: mine?.color && isColor(mine.color) ? mine.color : region.color,
      view: region.view,
    }
  })
  const colorOf = (id: RegionId) => parts.find((p) => p.id === id)!.color
  const paths = Object.values(CIRCUITS).map((circuit): CatalogPath => ({
    id: circuit.id,
    label: circuit.label,
    stops: circuit.stops.map((stop) => ({ nodes: [`${stop}_${circuit.side}`], color: colorOf(stop) })),
    view: circuit.view,
  }))
  return catalog('brain', parts, paths)
}

/** An imported model: one part per named piece found when it was imported. */
export function uploadedCatalog(record: ModelRecord): ModelCatalog {
  const parts = record.parts.map((part, index): CatalogPart => ({
    id: part.id,
    label: part.label || prettyPartName(part.node, index),
    nodes: [part.id],
    color: isColor(part.color) ? part.color : PART_PALETTE[index % PART_PALETTE.length],
  }))
  return catalog('uploaded', parts, [])
}

/**
 * A readable first guess at a part's name from the name its node has in the file: "Wheel_FL.001"
 * becomes "Wheel FL", "leftLung" becomes "Left Lung".
 */
export function prettyPartName(node: string, index: number): string {
  const words = node
    .replace(/\.\d+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!words || /^(mesh|object|node|group|primitive)?\s*\d*$/i.test(words)) return `Part ${index + 1}`
  return words.charAt(0).toUpperCase() + words.slice(1)
}
