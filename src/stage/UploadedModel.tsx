import { useEffect, useMemo, useRef, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { easing } from 'maath'
import { Box3, Color, Group, Mesh, PerspectiveCamera, Sphere, Vector3, type Material } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { planFocus } from '../brain/focus'
import { IDLE_FOCUS } from '../brain/regions'
import { normalizedScene, parseModel, partMeshes } from '../model/gltfParts'
import { useCatalog, useModel } from '../model/modelStore'
import { ORDER, createPartMaterial, type StructureUniforms } from './materials'
import { SETTLE, useModelMotion, useShownFocus, type MovingPart } from './useModelMotion'

interface Piece {
  mesh: Mesh
  uniforms: StructureUniforms[]
  materials: Material[]
}

/** Loads the deck's imported model from its file. Shows nothing until it has loaded. */
export function UploadedModel({ modelId, bytes }: { modelId: string; bytes: ArrayBuffer }) {
  const [gltf, setGltf] = useState<{ modelId: string; gltf: GLTF } | null>(null)
  useEffect(() => {
    let current = true
    parseModel(bytes).then(
      (loaded) => current && setGltf({ modelId, gltf: loaded }),
      (error: Error) => current && useModel.setState({ status: 'error', problem: error.message }),
    )
    return () => {
      current = false
    }
  }, [modelId, bytes])
  if (!gltf || gltf.modelId !== modelId) return null
  return <LoadedModel key={modelId} gltf={gltf.gltf} />
}

function LoadedModel({ gltf }: { gltf: GLTF }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const focus = useShownFocus()
  const catalog = useCatalog()
  const pivot = useRef<Group>(null!)
  const inner = useRef<Group>(null!)
  const partIds = useMemo(() => catalog.parts.map((p) => p.id), [catalog])
  const partKey = partIds.join(',')

  // Built once per file: the model scaled to the stage, with materials that can glow and fade.
  const built = useMemo(() => {
    const root = normalizedScene(gltf)
    const pieces: Piece[] = []
    root.traverse((object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      const originals = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const made = originals.map((material) => createPartMaterial(material))
      mesh.material = Array.isArray(mesh.material) ? made.map((m) => m.material) : made[0].material
      mesh.renderOrder = ORDER.context
      mesh.frustumCulled = false
      pieces.push({ mesh, uniforms: made.map((m) => m.uniforms), materials: made.map((m) => m.material) })
    })
    root.updateMatrixWorld(true)
    return { root, pieces, whole: new Box3().setFromObject(root) }
  }, [gltf])

  // Which part each piece belongs to, and where the parts are, for the parts the deck knows.
  const stage = useMemo(() => {
    const { root, pieces, whole } = built
    const byPart = partMeshes(gltf, partKey ? partKey.split(',') : [])
    const owner = new Map<Mesh, string>()
    for (const [id, meshes] of byPart) for (const mesh of meshes) owner.set(mesh, id)
    const partOf = pieces.map((piece) => owner.get(piece.mesh) ?? null)

    // Bounds in the shown model's space, by part, for framing a slide's parts.
    const bounds = new Map<string, Box3>()
    for (const [id, meshes] of byPart) {
      const box = new Box3()
      for (const mesh of meshes) box.expandByObject(mesh)
      if (!box.isEmpty()) bounds.set(id, box)
    }

    // Each part moves out from the middle of the model as a unit, when the viewer pulls it apart.
    const middle = whole.getCenter(new Vector3())
    const moving: MovingPart[] = []
    const seen = new Set<Mesh>()
    for (const [id, meshes] of byPart) {
      const centre = bounds.get(id)?.getCenter(new Vector3())
      if (!centre) continue
      for (const mesh of meshes) {
        if (seen.has(mesh)) continue
        seen.add(mesh)
        // The move is in the mesh's parent space, which may be scaled; it is close enough for a pinch.
        const scale = mesh.parent ? mesh.parent.getWorldScale(new Vector3()).x || 1 : 1
        moving.push({ object: mesh, home: mesh.position.clone(), away: centre.clone().sub(middle).divideScalar(scale) })
      }
    }
    return { root, pieces, partOf, bounds, whole, moving }
  }, [built, gltf, partKey])

  // Materials go when the model does.
  useEffect(() => () => built.pieces.forEach((p) => p.materials.forEach((m) => m.dispose())), [built])

  const plan = useMemo(
    () => planFocus(focus, catalog, stage.bounds, camera.fov, stage.whole),
    [focus, catalog, stage, camera.fov],
  )
  const wholeView = useMemo(
    () => planFocus(IDLE_FOCUS, catalog, stage.bounds, camera.fov, stage.whole),
    [catalog, stage, camera.fov],
  )
  const wholeRadius = useMemo(() => stage.whole.getBoundingSphere(new Sphere()).radius, [stage])

  // Lit parts draw first, so the faded glass of the rest blends over them.
  useEffect(() => {
    stage.pieces.forEach((piece, i) => {
      const partId = stage.partOf[i]
      const glow = partId ? plan.targets.get(partId) : undefined
      piece.mesh.renderOrder = glow ? ORDER.target : ORDER.context
      if (glow) for (const u of piece.uniforms) u.uGlow.value = new Color(glow)
    })
  }, [plan, stage])

  useModelMotion(pivot, inner, { pieces: stage.moving, plan, wholeView, wholeRadius }, (t, dt) => {
    stage.pieces.forEach((piece, i) => {
      const partId = stage.partOf[i]
      const isTarget = partId !== null && plan.targets.has(partId)
      for (const u of piece.uniforms) {
        easing.damp(u.uFocus, 'value', isTarget ? 1 : 0, SETTLE.fade, dt)
        easing.damp(u.uDim, 'value', plan.idle ? 0 : 1, SETTLE.fade, dt)
        u.uPulse.value = isTarget ? 0.5 + 0.5 * Math.sin(t * 2.1) : 0
      }
      // Faded glass must not hide what it surrounds.
      const quiet = piece.uniforms[0].uDim.value * (1 - piece.uniforms[0].uFocus.value)
      for (const m of piece.materials) m.depthWrite = quiet < 0.5
    })
  })

  return (
    <group ref={pivot}>
      <group ref={inner}>
        <primitive object={stage.root} />
      </group>
    </group>
  )
}
