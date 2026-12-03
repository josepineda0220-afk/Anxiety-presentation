import { useEffect, useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import { easing } from 'maath'
import { Box3, Color, Group, Mesh, PerspectiveCamera, Sphere, Vector3, type Material } from 'three'
import { planFocus } from '../brain/focus'
import { IDLE_FOCUS, SHELL_NODES, isPatchNode } from '../brain/regions'
import { useCatalog } from '../model/modelStore'
import {
  ORDER,
  createShellDepthMaterial,
  createShellMaterial,
  createStructureMaterial,
  type StructureUniforms,
} from './materials'
import { SETTLE, useModelMotion, useShownFocus, type MovingPart } from './useModelMotion'

// Versioned by content (see vite.config.ts): /models/ is cached as immutable, so a changed model needs a new address.
const MODEL_URL = `/models/brain.glb?v=${__BRAIN_MODEL_VERSION__}`
useGLTF.preload(MODEL_URL)

interface Structure {
  name: string
  uniforms: StructureUniforms
  mesh: Mesh
}

/** The built-in brain: a glass cortex shell over structures that glow when a slide lights them. */
export function BrainModel() {
  const { scene } = useGLTF(MODEL_URL)
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const focus = useShownFocus()
  const catalog = useCatalog()

  const pivot = useRef<Group>(null!)
  const inner = useRef<Group>(null!)

  const stage = useMemo(() => {
    const shell = createShellMaterial()
    const shellDepth = createShellDepthMaterial()
    const structures: Structure[] = []
    const bounds = new Map<string, Box3>()
    const whole = new Box3()
    const root = new Group()
    const meshes: Mesh[] = []
    const pieces: (MovingPart & { name: string })[] = []
    scene.traverse((object) => {
      if ((object as Mesh).isMesh) meshes.push(object as Mesh)
    })

    scene.updateMatrixWorld(true)

    // Compression stores vertices in a normalised box, and each node's transform restores the
    // true position and size. Every copy has to carry that transform.
    const placed = (source: Mesh, material: Material) => {
      const mesh = new Mesh(source.geometry, material)
      source.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale)
      return mesh
    }

    for (const source of meshes) {
      const name = source.name.replace(/\.\d+$/, '') || source.parent?.name || ''
      source.geometry.computeBoundingBox()
      const box = source.geometry.boundingBox!.clone().applyMatrix4(source.matrixWorld)
      bounds.set(name, box)
      whole.union(box)

      if (SHELL_NODES.includes(name)) {
        const depth = placed(source, shellDepth)
        depth.renderOrder = ORDER.shellDepth
        const color = placed(source, shell.material)
        color.renderOrder = ORDER.shell
        root.add(depth, color)
        for (const mesh of [depth, color])
          pieces.push({ name, object: mesh, home: mesh.position.clone(), away: new Vector3() })
      } else {
        const { material, uniforms } = createStructureMaterial({ patch: isPatchNode(name) })
        const mesh = placed(source, material)
        mesh.renderOrder = ORDER.context
        root.add(mesh)
        structures.push({ name, uniforms, mesh })
        pieces.push({ name, object: mesh, home: mesh.position.clone(), away: new Vector3() })
      }
    }

    // Each piece moves straight out from the middle of the brain. A patch is a piece of cortex
    // surface, so it goes wherever its hemisphere goes.
    const middle = whole.getCenter(new Vector3())
    for (const piece of pieces) {
      const side = piece.name.slice(-2)
      const carrier = isPatchNode(piece.name) ? bounds.get(`cortex${side}`) : undefined
      ;(carrier ?? bounds.get(piece.name)!).getCenter(piece.away).sub(middle)
    }
    return { shell, structures, bounds, whole, root, pieces }
  }, [scene])

  const plan = useMemo(
    () => planFocus(focus, catalog, stage.bounds, camera.fov, stage.whole),
    [focus, catalog, stage, camera.fov],
  )

  /** How the whole brain is framed, for when the viewer takes hold of it on a close-up slide. */
  const wholeView = useMemo(
    () => planFocus(IDLE_FOCUS, catalog, stage.bounds, camera.fov, stage.whole),
    [catalog, stage, camera.fov],
  )
  const wholeRadius = useMemo(() => stage.whole.getBoundingSphere(new Sphere()).radius, [stage])

  // Targets draw first so the glass can blend over them.
  useEffect(() => {
    for (const { name, mesh, uniforms } of stage.structures) {
      const glow = plan.targets.get(name)
      mesh.renderOrder = glow ? ORDER.target : ORDER.context
      if (glow) uniforms.uGlow.value = new Color(glow)
    }
  }, [plan, stage])

  useModelMotion(pivot, inner, { pieces: stage.pieces, plan, wholeView, wholeRadius }, (t, dt) => {
    const ghost = plan.idle ? 0 : 1
    easing.damp(stage.shell.uniforms.uGhost, 'value', ghost, SETTLE.fade, dt)
    for (const { name, uniforms, mesh } of stage.structures) {
      const isTarget = plan.targets.has(name)
      easing.damp(uniforms.uFocus, 'value', isTarget ? 1 : 0, SETTLE.fade, dt)
      easing.damp(uniforms.uDim, 'value', plan.idle ? 0 : 1, SETTLE.fade, dt)
      uniforms.uPulse.value = isTarget ? 0.5 + 0.5 * Math.sin(t * 2.1) : 0
      // A hidden patch must not write depth, or it would punch a hole in the glass.
      if (isPatchNode(name)) mesh.visible = uniforms.uFocus.value > 0.004
    }
  })

  return (
    <group ref={pivot}>
      <group ref={inner}>
        <primitive object={stage.root} />
      </group>
    </group>
  )
}
