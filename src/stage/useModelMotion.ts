import { useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { easing } from 'maath'
import { Euler, Group, PerspectiveCamera, Quaternion, Vector3, type Object3D } from 'three'
import { FRONT_VIEW, type FocusPlan } from '../brain/focus'
import type { Focus } from '../brain/regions'
import { useModel } from '../model/modelStore'
import { useStage } from './focusStore'
import { interaction } from './interaction'

/** Seconds to settle. Higher is slower and heavier. */
export const SETTLE = { move: 0.62, fade: 0.42 }
const IDLE_SPIN = 0.16 // radians per second
const IDLE_TILT = FRONT_VIEW.pitch

/** While the viewer is turning the model by hand: how fast it follows, and how far the parts go. */
const EXPLORE = {
  /** Seconds for the model to catch up with the hand. */
  follow: 0.09,
  /** Seconds for the parts to reach where the pinch put them. */
  spread: 0.16,
  /** Each part travels this many times its own distance from the middle of the model. */
  reach: 1.25,
  /** How much further back the camera sits when the parts are fully apart. */
  pullBack: 0.55,
}

const SCREEN_X = new Vector3(1, 0, 0)
const SCREEN_Y = new Vector3(0, 1, 0)

/** One piece of the model that moves as a unit when the parts are pulled apart. */
export interface MovingPart {
  object: Object3D
  home: Vector3
  /** From the middle of the model to the middle of this piece. */
  away: Vector3
}

export interface ModelRig {
  pieces: MovingPart[]
  /** The slide's framing, and the whole model's, for when the viewer takes hold of it. */
  plan: FocusPlan
  wholeView: FocusPlan
  wholeRadius: number
}

/**
 * How any model moves on the stage: it settles on the slide's view or turns slowly when idle, follows
 * the viewer's hand, pulls apart under a pinch, slides aside to clear the text, and reports where it is
 * on screen for double taps. `afterFrame` then fades the model's own materials.
 */
export function useModelMotion(
  pivot: RefObject<Group>,
  inner: RefObject<Group>,
  rig: ModelRig,
  afterFrame: (time: number, dt: number) => void,
) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const size = useThree((state) => state.size)
  const motion = useRef({
    spin: 0,
    spinSpeed: 0,
    idleFor: 0,
    shift: 0.17,
    /** 1 while the model is shown, easing to 0 on a slide that shows none. */
    presence: 1,
    targetQuat: new Quaternion(),
    euler: new Euler(0, 0, 0, 'XYZ'),
    offset: new Vector3(),
    exploring: false,
    /** Where the viewer has turned the model to. */
    userQuat: new Quaternion(),
    turn: new Quaternion(),
    explode: 0,
    appliedExplode: 0,
    projected: new Vector3(),
  })

  useFrame((state, delta) => {
    const m = motion.current
    const dt = Math.min(delta, 1 / 20)
    const { plan, wholeView, wholeRadius, pieces } = rig

    const exploring = useStage.getState().explore
    const hand = interaction.explore

    if (exploring) {
      // Start from wherever the model is right now, so taking hold of it never makes it jump.
      if (!m.exploring) m.userQuat.copy(pivot.current.quaternion)
      if (hand.turnX !== 0 || hand.turnY !== 0) {
        // Turns are around the screen's own axes, so a drag always moves the surface under the finger.
        m.userQuat.premultiply(m.turn.setFromAxisAngle(SCREEN_Y, hand.turnX))
        m.userQuat.premultiply(m.turn.setFromAxisAngle(SCREEN_X, hand.turnY)).normalize()
        hand.turnX = 0
        hand.turnY = 0
      }
      easing.dampQ(pivot.current.quaternion, m.userQuat, EXPLORE.follow, dt)
      m.idleFor = 0
      m.spinSpeed = 0
    } else if (plan.idle) {
      // Idle: come back to the front first, then ease into a slow turn.
      m.idleFor += dt
      const wantSpin = m.idleFor > 1.5 ? IDLE_SPIN : 0
      easing.damp(m, 'spinSpeed', wantSpin, 1.1, dt)
      m.spin += m.spinSpeed * dt
      m.euler.set(IDLE_TILT, m.spin, 0)
    } else {
      m.idleFor = 0
      m.spin = 0
      m.spinSpeed = 0
      m.euler.set(plan.pitch, plan.yaw, 0)
    }
    if (!exploring) {
      m.targetQuat.setFromEuler(m.euler)
      easing.dampQ(pivot.current.quaternion, m.targetQuat, plan.idle && m.idleFor > 1.5 ? 0.25 : SETTLE.move, dt)
    }
    m.exploring = exploring

    // Pull the parts apart as far as the pinch asks, and bring them home when the model is let go.
    easing.damp(m, 'explode', exploring ? hand.explode : 0, EXPLORE.spread, dt)
    if (m.explode !== m.appliedExplode) {
      m.appliedExplode = m.explode
      for (const piece of pieces) {
        piece.object.position.copy(piece.home).addScaledVector(piece.away, m.explode * EXPLORE.reach)
      }
    }

    // Slide the model so the focus point sits on the pivot. In the hand, that is the whole model.
    const framing = exploring ? wholeView : plan
    m.offset.copy(framing.center).negate()
    easing.damp3(inner.current.position, m.offset, SETTLE.move, dt)

    // A slow breath keeps the scene alive when nothing is moving.
    const t = state.clock.elapsedTime
    pivot.current.position.y = Math.sin(t * 0.55) * 0.018

    easing.damp(camera.position, 'z', framing.distance * (1 + m.explode * EXPLORE.pullBack), SETTLE.move, dt)

    // Shift the whole picture to clear the text column, with no parallax. In the middle, or on a
    // slide with no model, it isn't shifted at all.
    const { shift, side } = useStage.getState()
    easing.damp(m, 'shift', side === 'left' ? -shift : side === 'right' ? shift : 0, SETTLE.move, dt)
    camera.setViewOffset(size.width, size.height, -m.shift * size.width, 0, size.width, size.height)

    // A slide with no model shrinks it away, and the next slide with one grows it back.
    easing.damp(m, 'presence', side === 'none' ? 0 : 1, SETTLE.move, dt)
    const scale = m.presence < 0.01 ? 0 : m.presence
    pivot.current.scale.setScalar(Math.max(scale, 1e-4))
    pivot.current.visible = scale > 0

    // Where the model is on screen, so a double tap on it can be told from one beside it.
    m.projected.set(0, 0, 0).project(camera)
    const halfFov = (camera.fov * Math.PI) / 360
    const onScreen = interaction.brainOnScreen
    onScreen.x = ((m.projected.x + 1) / 2) * size.width
    onScreen.y = ((1 - m.projected.y) / 2) * size.height
    onScreen.radius = (wholeRadius / (camera.position.z * Math.tan(halfFov))) * (size.height / 2) * scale

    afterFrame(t, dt)
  })
}

/** The slide's focus, or the one part someone is pointing at in the model settings or setup. */
export function useShownFocus(): Focus {
  const focus = useStage((s) => s.focus)
  const preview = useModel((s) => s.preview)
  return useMemo(() => (preview ? { parts: [preview], paths: [] } : focus), [focus, preview])
}
