/**
 * Reading an imported glTF model: loading it from its bytes, and finding its parts. A part is a node of
 * the file that has a mesh, with everything beneath it. Its id, `n` and the node's index, stays the
 * same every time the same file is read, so slides and settings can name parts by it.
 */
import { Box3, Group, Mesh, Object3D, Sphere, Vector3 } from 'three'
import type { GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { prettyPartName } from './catalog'

/** Imported models are scaled to this radius, about the brain's, so zooming in on parts works alike. */
export const MODEL_RADIUS = 2.6

let loader: Promise<GLTFLoader> | null = null

/** The loader comes in its own chunk, fetched only for a deck with an imported model. */
function gltfLoader() {
  loader ??= Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
  ]).then(([{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }]) => {
    // three's Draco decoder comes with the app (the bundler copies it beside the loader), so it loads
    // from the app's own origin, and only for a model compressed with Draco.
    return new GLTFLoader().setDRACOLoader(new DRACOLoader()).setMeshoptDecoder(MeshoptDecoder)
  })
  return loader
}

/** A glb file starts with "glTF"; a .gltf file is JSON. */
export function modelFormat(bytes: ArrayBuffer): 'glb' | 'gltf' | null {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength))
  if (head[0] === 0x67 && head[1] === 0x6c && head[2] === 0x54 && head[3] === 0x46) return 'glb'
  const start = new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(64, bytes.byteLength))).trimStart()
  return start.startsWith('{') ? 'gltf' : null
}

/** Loads a model from its file. A .gltf must carry its buffers and textures inside it. */
export async function parseModel(bytes: ArrayBuffer): Promise<GLTF> {
  if (!modelFormat(bytes)) throw new Error('This file is not a glTF model. Choose a .glb or .gltf file.')
  try {
    return await (await gltfLoader()).parseAsync(bytes.slice(0), '')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/uri|fetch|load/i.test(message)) {
      throw new Error('This model refers to other files. Export it as a single .glb file, then import that.', {
        cause: error,
      })
    }
    throw new Error(`This model could not be read: ${message}`, { cause: error })
  }
}

interface GltfNode {
  name?: string
  mesh?: number
  children?: number[]
}

/** The parts found in a model: one per node with a mesh, grouped upward if there are more than `max`. */
export function findParts(gltf: GLTF, max: number): { id: string; node: string; label: string }[] {
  const json = gltf.parser.json as { nodes?: GltfNode[]; meshes?: { name?: string }[] }
  const nodes = json.nodes ?? []
  const parent = new Map<number, number>()
  nodes.forEach((node, i) => node.children?.forEach((child) => parent.set(child, i)))

  // Every node with a mesh is a part, even inside another part (a wheel under a car's body): each
  // mesh belongs to the nearest part above it.
  let chosen = [...new Set(nodes.flatMap((node, i) => (node.mesh !== undefined ? [i] : [])))]
  // Too many pieces (a model of thousands of bolts): their parents stand for them, level by level,
  // and a part inside another then belongs to it.
  if (chosen.length > max) {
    while (chosen.length > max) {
      const lifted = [...new Set(chosen.map((i) => parent.get(i) ?? i))]
      if (lifted.length === chosen.length) break
      chosen = lifted
    }
    const set = new Set(chosen)
    const inside = (i: number) => {
      for (let p = parent.get(i); p !== undefined; p = parent.get(p)) if (set.has(p)) return true
      return false
    }
    chosen = chosen.filter((i) => !inside(i)).slice(0, max)
  }

  return chosen.map((i, index) => {
    const node = nodes[i]
    const name = node.name || (node.mesh !== undefined ? json.meshes?.[node.mesh]?.name : '') || ''
    return { id: `n${i}`, node: name, label: prettyPartName(name, index) }
  })
}

/** Each part's meshes, by part id, from a loaded model. Meshes under no part are left out. */
export function partMeshes(gltf: GLTF, partIds: string[]): Map<string, Mesh[]> {
  const objectOf = new Map<number, Object3D>()
  for (const [object, association] of gltf.parser.associations) {
    const index = (association as { nodes?: number }).nodes
    if (index !== undefined && object instanceof Object3D) objectOf.set(index, object)
  }
  const roots = new Map<Object3D, string>()
  for (const id of partIds) {
    const object = objectOf.get(Number(id.slice(1)))
    if (object) roots.set(object, id)
  }
  const out = new Map<string, Mesh[]>(partIds.map((id) => [id, []]))
  const visit = (object: Object3D, owner: string | undefined) => {
    const mine = roots.get(object) ?? owner
    if ((object as Mesh).isMesh && mine) out.get(mine)!.push(object as Mesh)
    for (const child of object.children) visit(child, mine)
  }
  visit(gltf.scene, undefined)
  return out
}

const normalized = new WeakMap<GLTF, Group>()

/**
 * Centres a loaded model on the origin and scales it to MODEL_RADIUS. Returns the group to show,
 * the same one each time for the same model.
 */
export function normalizedScene(gltf: GLTF): Group {
  const done = normalized.get(gltf)
  if (done) return done
  const scene = gltf.scene
  scene.updateMatrixWorld(true)
  const box = new Box3().setFromObject(scene)
  const sphere = box.isEmpty() ? new Sphere(new Vector3(), 1) : box.getBoundingSphere(new Sphere())
  const scale = sphere.radius > 0 ? MODEL_RADIUS / sphere.radius : 1
  const holder = new Group()
  holder.add(scene)
  scene.position.copy(sphere.center).multiplyScalar(-scale)
  scene.scale.multiplyScalar(scale)
  holder.updateMatrixWorld(true)
  normalized.set(gltf, holder)
  return holder
}
