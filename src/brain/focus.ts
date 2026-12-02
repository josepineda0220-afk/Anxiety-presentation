import { Box3, Sphere, Vector3 } from 'three'
import type { ModelCatalog } from '../model/catalog'
import type { CameraPose, Focus } from './regions'

export const FRONT_VIEW: CameraPose = { yaw: 0, pitch: -0.06 }

export interface FocusPlan {
  idle: boolean
  /** Mesh node name to glow colour, for everything that should stay solid. */
  targets: Map<string, string>
  center: Vector3
  distance: number
  yaw: number
  pitch: number
}

/** True when the focus lights nothing this model knows, so the whole model shows. */
export const isIdleIn = (focus: Focus, catalog: ModelCatalog) =>
  !focus.parts.some((id) => catalog.part(id)) && !focus.paths.some((id) => catalog.path(id))

/** Every mesh node a focus lights up, with the colour it should glow. */
export function targetNodes(focus: Focus, catalog: ModelCatalog): Map<string, string> {
  const out = new Map<string, string>()
  for (const id of focus.paths) {
    for (const stop of catalog.path(id)?.stops ?? []) for (const node of stop.nodes) out.set(node, stop.color)
  }
  for (const id of focus.parts) {
    const part = catalog.part(id)
    if (part) for (const node of part.nodes) out.set(node, part.color)
  }
  return out
}

function firstView(focus: Focus, catalog: ModelCatalog): CameraPose {
  if (focus.pose) return focus.pose
  for (const id of focus.paths) {
    const view = catalog.path(id)?.view
    if (view) return view
  }
  for (const id of focus.parts) {
    const part = catalog.part(id)
    if (part) return part.view ?? FRONT_VIEW
  }
  return FRONT_VIEW
}

/**
 * Works out where the model should sit for a focus. Framing comes from the bounding sphere of the
 * selected parts, so any combination works without hand-tuned camera positions. `bounds` is keyed
 * by mesh node, as the catalog's parts name them.
 */
export function planFocus(
  focus: Focus,
  catalog: ModelCatalog,
  bounds: Map<string, Box3>,
  fovDegrees: number,
  wholeModel: Box3,
): FocusPlan {
  const halfFov = (fovDegrees * Math.PI) / 360
  const fit = (radius: number) => radius / Math.sin(halfFov)

  const targets = isIdleIn(focus, catalog) ? new Map<string, string>() : targetNodes(focus, catalog)
  const box = new Box3()
  for (const node of targets.keys()) {
    const nodeBox = bounds.get(node)
    if (nodeBox) box.union(nodeBox)
  }

  if (targets.size === 0 || box.isEmpty()) {
    const sphere = wholeModel.getBoundingSphere(new Sphere())
    return {
      idle: true,
      targets: new Map(),
      center: sphere.center.clone(),
      distance: fit(sphere.radius) * catalog.wholeFit,
      yaw: FRONT_VIEW.yaw,
      pitch: FRONT_VIEW.pitch,
    }
  }

  const sphere = box.getBoundingSphere(new Sphere())
  const view = firstView(focus, catalog)
  // Never zoom in so far that a small part loses its surroundings.
  const distance = view.distance ?? Math.max(fit(sphere.radius) * 1.35, fit(1.55))
  return { idle: false, targets, center: sphere.center.clone(), distance, yaw: view.yaw, pitch: view.pitch }
}
