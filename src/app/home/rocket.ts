/**
 * The home screen's rocket: an idling two-stage rocket on a pad, with exhaust light and smoke, that
 * climbs, separates and launches as a deck's name is swiped to the right.
 *
 * Ported from the cover screen design (ai_studio_code.html). The flight path, the colour reveal, the
 * light falloff and the smoke are the design's own code and numbers; only the swipe target changed:
 * a deck's name, with no pill or thumb, instead of a slider.
 */

// =====================================================
// SMALL MATH HELPERS
// =====================================================
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const rand = (a: number, b: number) => a + Math.random() * (b - a)

// Smooth 1D value noise: organic flame/light flicker instead of a single sine wave
function hash1(n: number) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}
function noise1(x: number) {
  const i = Math.floor(x)
  const f = x - i
  const u = f * f * (3 - 2 * f)
  return lerp(hash1(i), hash1(i + 1), u) * 2 - 1
}

// Seeded PRNG so the baked smoke sprites look identical on every load
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// =====================================================
// PHYSICALLY-MOTIVATED LIGHT FALLOFF
// =====================================================
type Palette = [number, number, number, number][]

// Colour temperature of the exhaust light cools with distance: white-gold core -> amber -> ember red
const POOL_PALETTE: Palette = [
  [0, 255, 246, 228],
  [0.05, 255, 220, 160],
  [0.16, 255, 166, 88],
  [0.38, 238, 104, 46],
  [0.7, 158, 50, 24],
  [1, 86, 24, 14],
]
const AIR_PALETTE: Palette = [
  [0, 255, 204, 140],
  [0.2, 255, 142, 72],
  [0.55, 196, 78, 40],
  [1, 104, 38, 28],
]
const WASH_PALETTE: Palette = [
  [0, 255, 152, 84],
  [0.5, 206, 88, 48],
  [1, 116, 46, 38],
]
const SMOKE_LIT_PALETTE: Palette = [
  [0, 255, 228, 184],
  [0.12, 255, 178, 106],
  [0.35, 236, 116, 58],
  [0.7, 168, 70, 42],
  [1, 108, 50, 42],
]

// Vacuum engine light: hydrolox-blue white, cooling to deep blue
const VAC_PALETTE: Palette = [
  [0, 244, 250, 255],
  [0.18, 176, 216, 255],
  [0.55, 92, 148, 236],
  [1, 40, 74, 170],
]
// Pyrotechnic separation flash: white-hot, a touch warm
const FLASH_PALETTE: Palette = [
  [0, 255, 252, 244],
  [0.25, 255, 226, 190],
  [1, 150, 120, 110],
]

function samplePalette(pal: Palette, t: number): [number, number, number] {
  for (let i = 1; i < pal.length; i++) {
    if (t <= pal[i][0]) {
      const a = pal[i - 1]
      const b = pal[i]
      const u = (t - a[0]) / (b[0] - a[0] || 1)
      return [lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u)]
    }
  }
  const last = pal[pal.length - 1]
  return [last[1], last[2], last[3]]
}

// Radial light with an inverse-square style falloff (saturated hot core, long soft tail)
// rather than a linear gradient. `flatten` squashes it into a ground-plane ellipse.
function fillFalloff(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  flatten: number,
  gain: number,
  palette: Palette,
  core: number,
) {
  if (gain < 0.004 || radius < 1) return
  const tail = 1 / (1 + 1 / (core * core))
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
  const STEPS = 14
  for (let i = 0; i <= STEPS; i++) {
    const t = Math.pow(i / STEPS, 1.8)
    const q = t / core
    const fall = Math.max(0, (1 / (1 + q * q) - tail) / (1 - tail))
    const c = samplePalette(palette, t)
    g.addColorStop(t, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.min(1, fall * gain).toFixed(4)})`)
  }
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, flatten)
  ctx.fillStyle = g
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
  ctx.restore()
}

// =====================================================
// BAKED SMOKE SPRITES (turbulent, faintly sky-lit billows)
// =====================================================
const SPRITE_SIZE = 128

/** Colour ranges of a sprite, from its shadowed folds to its lit tops. */
interface SpriteTint {
  dark: [number, number, number]
  lit: [number, number, number]
}
/** Exhaust smoke: faintly sky-lit, as in the design. */
const SMOKE_TINT: SpriteTint = { dark: [28, 32, 46], lit: [102, 112, 136] }
/** Cold-gas separation vapor: condensed, so it reads pale against the night sky. */
const VAPOR_TINT: SpriteTint = { dark: [118, 132, 158], lit: [222, 232, 246] }

function makeSmokeSprite(seed: number, tint: SpriteTint) {
  const S = SPRITE_SIZE
  const c = document.createElement('canvas')
  c.width = S
  c.height = S
  const g = c.getContext('2d')!
  const rnd = mulberry32(seed)

  // Tileable value-noise lattice -> fractal (fBm) turbulence for an organic billow
  const G = 32
  const lattice = new Float32Array(G * G)
  for (let i = 0; i < lattice.length; i++) lattice[i] = rnd()
  const vnoise = (x: number, y: number) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const xf = x - xi
    const yf = y - yi
    const u = xf * xf * (3 - 2 * xf)
    const v = yf * yf * (3 - 2 * yf)
    const x0 = ((xi % G) + G) % G
    const y0 = ((yi % G) + G) % G
    const x1 = (x0 + 1) % G
    const y1 = (y0 + 1) % G
    const top = lerp(lattice[y0 * G + x0], lattice[y0 * G + x1], u)
    const bottom = lerp(lattice[y1 * G + x0], lattice[y1 * G + x1], u)
    return lerp(top, bottom, v)
  }
  const fbm = (x: number, y: number) => {
    let sum = 0
    let amp = 0.5
    let f = 1
    let norm = 0
    for (let o = 0; o < 4; o++) {
      sum += amp * vnoise(x * f, y * f)
      norm += amp
      amp *= 0.5
      f *= 2.03
    }
    return sum / norm
  }

  const img = g.createImageData(S, S)
  const data = img.data
  const ox = rnd() * 16
  const oy = rnd() * 16

  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const dx = ((px + 0.5) / S) * 2 - 1
      const dy = ((py + 0.5) / S) * 2 - 1
      const d = Math.sqrt(dx * dx + dy * dy)
      if (d >= 1) continue

      const n = fbm(px / 26 + ox, py / 26 + oy)
      // Soft round core eroded by turbulence -> lumpy, billowing silhouette
      let dens = smoothstep(0.08, 0.62, (1 - d) * 1.15 - (1 - n) * 0.45 + 0.12)
      dens *= smoothstep(1, 0.7, d)
      if (dens <= 0.002) continue

      // Faint cool sky light from above, plus self-shadowing in the denser folds
      const lit = clamp01(0.3 + (1 - py / S) * 0.45 + (n - 0.5) * 0.9)
      const i4 = (py * S + px) * 4
      data[i4] = lerp(tint.dark[0], tint.lit[0], lit)
      data[i4 + 1] = lerp(tint.dark[1], tint.lit[1], lit)
      data[i4 + 2] = lerp(tint.dark[2], tint.lit[2], lit)
      data[i4 + 3] = dens * 230
    }
  }

  g.putImageData(img, 0, 0)
  return c
}

const SPRITE_SEEDS = [11, 29, 47, 83, 131, 197]
let spriteCache: { smoke: HTMLCanvasElement[]; vapor: HTMLCanvasElement[] } | null = null
/** Baked once per page: they are the same every time. */
const spritesOnce = () =>
  (spriteCache ??= {
    smoke: SPRITE_SEEDS.map((seed) => makeSmokeSprite(seed, SMOKE_TINT)),
    vapor: SPRITE_SEEDS.map((seed) => makeSmokeSprite(seed + 7, VAPOR_TINT)),
  })

// =====================================================
// WAVY HARD-EDGE COLOR CLIP GENERATOR
// =====================================================
function buildWavyClipPath(waveY: number, amp: number, phase: number) {
  if (waveY <= -114) {
    // Strictly above nose tip (-110): zero color visible -> 100% pure black silhouette
    return 'M -46 -140 L 46 -140 L 46 -128 L -46 -128 Z'
  }
  let d = `M -46 -140 L 46 -140 L 46 ${waveY.toFixed(2)}`
  // Crisp multi-point continuous wave from right (+46) to left (-46)
  const step = 3
  for (let x = 46; x >= -46; x -= step) {
    const wy = waveY + amp * Math.sin(x * 0.165 + phase) + amp * 0.32 * Math.sin(x * 0.33 - phase * 1.35)
    d += ` L ${x} ${wy.toFixed(2)}`
  }
  d += ' Z'
  return d
}

// =====================================================
// TYPES
// =====================================================
interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  buoy: number
  r0: number
  grow: number
  age: number
  life: number
  a: number
  rot: number
  vr: number
  sway: number
  swayF: number
  sprite: number
  /** Pale condensed cold gas rather than exhaust smoke. */
  vapor: boolean
  front: boolean
  pad: boolean
  /** Air drag on each axis, per second. */
  dragX: number
  dragY: number
  /** How quickly the billow reaches its full spread, in seconds. */
  growT: number
  fadeIn: number
  /** Share of its life it holds density before thinning away. */
  hold: number
  rNow: number
  aNow: number
}

/** A light that tints the smoke and vapor it falls on. */
interface SmokeLight {
  x: number
  y: number
  radius: number
  flatten: number
  gain: number
  palette: Palette
  core: number
}

interface Light {
  gx: number
  x: number
  y: number
  ground: number
  poolRadius: number
  air: number
  haloRadius: number
  wash: number
  washRadius: number
}

/** The scene's elements, from the markup in LaunchScene.tsx. */
export interface SceneElements {
  sky: SVGSVGElement
  lightCanvas: HTMLCanvasElement
  smokeBackCanvas: HTMLCanvasElement
  smokeFrontCanvas: HTMLCanvasElement
}

/** A deck's name, swiped to launch it. */
interface SwipeTarget {
  el: HTMLElement
  /** Swiped far enough: the rocket is committed to launch. */
  onLaunch: () => void
  /** The upper stage has left the screen. */
  onGone: () => void
}

const LAUNCH_THRESHOLD = 0.87
const SEP_START = 0.68 // Booster detaches once rocket is high up-right!

/**
 * The rocket's speed limit. The deck's name follows the finger exactly, but the rocket chases it at
 * no more than this much of its climb per second, picking up speed gently, so a flick still reads as
 * a launch rather than a jump. A full climb takes at least about 1.4 s.
 */
const MAX_CLIMB_RATE = 0.85
const MAX_CLIMB_ACCEL = 2.6
/** How eagerly the rocket closes the gap to where the swipe is, per second. */
const CLIMB_FOLLOW = 9
/** Flight past the end of the swipe at which the upper stage is off screen: the deck opens. */
const GONE_AT = 0.8

/**
 * The swipe state and the rocket drawn from it. Deck names attach to it with `attachSwipe`, and the
 * markup attaches with `mount`; either can come first.
 */
export function createLaunchScene() {
  // =====================================================
  // STATE
  // =====================================================
  let progress = 0 // where the rocket is on its climb
  let climbRate = 0 // and how fast it is moving along it, per second
  let targetProgress = 0 // where the rocket is heading
  let swipe = 0 // how far the name has been swiped
  let swipeRest = 0 // where the name settles when let go: 0, or a step taken with the arrow keys
  let isDragging = false
  let isLaunched = false
  let launchStartTime = 0 // set once the rocket reaches the end of its climb and flies on
  let launchSpeed = 0 // the climb speed it carries into that flight
  let gone = false
  let active: SwipeTarget | null = null
  let dragStartX = 0
  let maxSwipeDist = 1

  let lastNow = performance.now()
  // Engine lights a beat after the page appears, then settles into a steady idle on the pad
  let engineStart = lastNow + 420

  /** How far a name has been swiped, for its CSS: it slides along and fades out (see home.css). */
  function updateRowVisuals(el: HTMLElement, p: number) {
    el.style.setProperty('--swipe', p.toFixed(4))
    el.toggleAttribute('data-swiping', p > 0.001)
    el.setAttribute('aria-valuenow', String(Math.round(p * 100)))
  }

  function triggerLaunch() {
    if (isLaunched) return
    isLaunched = true
    targetProgress = 1
    if (active) {
      updateRowVisuals(active.el, 1)
      active.onLaunch()
    }
  }

  // =====================================================
  // SWIPEABLE DECK NAME INTERACTION
  // =====================================================
  function attachSwipe(el: HTMLElement, onLaunch: () => void, onGone: () => void) {
    const target: SwipeTarget = { el, onLaunch, onGone }
    // The name travels as far as its row is wide, less the room the design's thumb took.
    const travel = () => Math.max(1, el.clientWidth - 48)

    const down = (e: PointerEvent) => {
      if (isLaunched || e.button !== 0) return
      e.preventDefault()
      // Keeps the swipe going when the finger leaves the name; harmless if the browser refuses.
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        /* the swipe still follows moves over the name */
      }

      isDragging = true
      // Taking hold of another deck: the last one's name goes home, and this one starts from rest
      if (active && active !== target) {
        updateRowVisuals(active.el, 0)
        swipe = 0
      }
      active = target
      el.classList.add('dragging')
      maxSwipeDist = travel()
      dragStartX = e.clientX - swipe * maxSwipeDist
    }

    const move = (e: PointerEvent) => {
      if (!isDragging || active !== target || isLaunched) return
      const dx = e.clientX - dragStartX
      swipe = Math.max(0, Math.min(1, dx / maxSwipeDist))
      targetProgress = swipe
      updateRowVisuals(el, swipe)
    }

    const end = (e: PointerEvent) => {
      if (!isDragging || active !== target) return
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
      isDragging = false
      el.classList.remove('dragging')
      if (swipe >= LAUNCH_THRESHOLD) triggerLaunch()
      else swipeRest = 0
    }

    const key = (e: KeyboardEvent) => {
      if (isLaunched) return
      if (e.key === 'ArrowRight') {
        e.preventDefault()
        active = target
        swipeRest = Math.min(1, swipeRest + 0.14)
        if (swipeRest >= LAUNCH_THRESHOLD) triggerLaunch()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        swipeRest = Math.max(0, swipeRest - 0.14)
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        active = target
        triggerLaunch()
      }
    }

    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
    el.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
      el.removeEventListener('keydown', key)
      if (active === target) {
        active = null
        isDragging = false
        if (!isLaunched) swipeRest = 0
      }
    }
  }

  /** Draws the rocket into the markup until the returned function is called. */
  function mount({ sky, lightCanvas, smokeBackCanvas, smokeFrontCanvas }: SceneElements) {
    const byId = <T extends Element>(id: string) => sky.querySelector<T>(`#${id}`)!
    const lightCtx = lightCanvas.getContext('2d')!
    const smokeBackCtx = smokeBackCanvas.getContext('2d')!
    const smokeFrontCtx = smokeFrontCanvas.getContext('2d')!

    const boosterNozzleGlow = byId<SVGGElement>('boosterNozzleGlow')
    const stage1Group = byId<SVGGElement>('stage1Group')
    const stage2Group = byId<SVGGElement>('stage2Group')
    const boosterFlameGroup = byId<SVGGElement>('boosterFlameGroup')
    const machDiamonds = byId<SVGGElement>('machDiamonds')
    const boosterUnderglow = byId<SVGGElement>('boosterUnderglow')
    const stage2ThrusterGroup = byId<SVGGElement>('stage2ThrusterGroup')
    const stage2FlameGroup = byId<SVGGElement>('stage2FlameGroup')
    const wavyPathStage1 = byId<SVGPathElement>('wavyPathStage1')
    const wavyPathStage2 = byId<SVGPathElement>('wavyPathStage2')
    const chickGroup = byId<SVGGElement>('chickGroup')

    const sprites = spritesOnce()

    // =====================================================
    // EXHAUST SMOKE PARTICLE STATE
    // =====================================================
    const particles: Particle[] = []
    const MAX_PARTICLES = 340
    let emitAcc = 0
    let trailAcc = 0
    let prevNozzle: { x: number; y: number } | null = null
    let smokeScatter = 0 // how much smoke is banked around the pad (feeds the broad horizon glow)

    // Stage separation
    let prevSep = 0
    let sepTime = -1e9 // when the stages last parted, for the pyro flash
    let vaporAcc = 0
    let boosterHeat = 0 // the booster's nozzle stays hot for a moment after its engine cuts off
    let tailAcc = 0
    let vacTrailAcc = 0
    let prevVacNoz: { x: number; y: number } | null = null

    // =====================================================
    // VIEWPORT & TRAJECTORY GEOMETRY
    // =====================================================
    let vw = window.innerWidth
    let vh = window.innerHeight
    let rocketScale = 1
    let groundY = 0 // pad surface = nozzle exit height while the rocket sits on the pad

    // Quadratic Bezier points for long gravity-turn ascent path
    let P0 = { x: 0, y: 0 }
    let P1 = { x: 0, y: 0 }
    let P2 = { x: 0, y: 0 }

    const LIGHT_RES = 0.5 // light is pure soft gradient, half resolution is plenty
    const SMOKE_RES = Math.min(window.devicePixelRatio || 1, 1.25)

    function sizeCanvas(canvas: HTMLCanvasElement, res: number) {
      canvas.width = Math.max(1, Math.round(vw * res))
      canvas.height = Math.max(1, Math.round(vh * res))
    }

    function updateLayout() {
      const prevPadX = P0.x
      const prevGroundY = groundY

      vw = window.innerWidth
      vh = window.innerHeight
      sky.setAttribute('viewBox', `0 0 ${vw} ${vh}`)

      // Smaller, sleeker rocket (~165px–205px tall)
      const targetHeight = Math.max(150, Math.min(205, vh * 0.235))
      rocketScale = targetHeight / 210 // local rocket height is 210 units (-110 to +100)

      const isMobile = vw < 720

      // Rocket stands near the bottom (long ascent path) with a strip of ground below
      // the pad for the exhaust light to fall on
      const startX = isMobile ? vw * 0.26 : vw * 0.34
      const startY = vh - 100 * rocketScale - Math.max(30, vh * 0.06)

      // High up to the right of the screen at end of swipe
      const endX = isMobile ? vw * 0.8 : vw * 0.77
      const endY = isMobile ? vh * 0.24 : vh * 0.21

      P0 = { x: startX, y: startY }
      P2 = { x: endX, y: endY }
      // Control point rises steeply first, then smoothly curves right (gravity turn)
      P1 = {
        x: startX + (endX - startX) * 0.23,
        y: startY - (startY - endY) * 0.7,
      }

      groundY = startY + 100 * rocketScale

      sizeCanvas(lightCanvas, LIGHT_RES)
      sizeCanvas(smokeBackCanvas, SMOKE_RES)
      sizeCanvas(smokeFrontCanvas, SMOKE_RES)

      // Keep the existing smoke bank anchored to the pad when the viewport changes
      if (prevGroundY) {
        const dx = P0.x - prevPadX
        const dy = groundY - prevGroundY
        for (const p of particles) {
          p.x += dx
          p.y += dy
        }
      }
    }

    window.addEventListener('resize', updateLayout)
    updateLayout()

    // Evaluate Quadratic Bezier position & flight angle (deg clockwise from straight up)
    function sampleTrajectory(t: number) {
      if (t <= 1) {
        const u = 1 - t
        const x = u * u * P0.x + 2 * u * t * P1.x + t * t * P2.x
        const y = u * u * P0.y + 2 * u * t * P1.y + t * t * P2.y
        const dx = 2 * u * (P1.x - P0.x) + 2 * t * (P2.x - P1.x)
        const dy = 2 * u * (P1.y - P0.y) + 2 * t * (P2.y - P1.y)
        const angleRad = Math.atan2(dx, -dy)
        return { x, y, angleRad, dx, dy }
      }
      // Continue cleanly along exit tangent past t = 1 during post-launch exit
      const dx = 2 * (P2.x - P1.x)
      const dy = 2 * (P2.y - P1.y)
      const extra = t - 1
      const x = P2.x + dx * extra
      const y = P2.y + dy * extra
      const angleRad = Math.atan2(dx, -dy)
      return { x, y, angleRad, dx, dy }
    }

    // =====================================================
    // EXHAUST SMOKE: SPAWN, SIMULATE, DRAW
    // =====================================================
    function spawnPadSmoke(x: number, throttle: number) {
      if (particles.length >= MAX_PARTICLES) particles.shift()
      const s = rocketScale
      const side = Math.random() < 0.5 ? -1 : 1
      // Most exhaust is deflected out sideways along the ground; some boils straight up around the vehicle
      const column = Math.random() < 0.2
      const energy = 0.8 + throttle * 0.7
      const speed = (column ? rand(0, 26) : rand(70, 185)) * s * energy
      particles.push({
        x: x + side * rand(6, 20) * s,
        y: groundY + rand(-3, 6) * s,
        vx: side * speed,
        vy: -(column ? rand(28, 64) : rand(4, 26)) * s * energy,
        buoy: rand(4, 8) * s,
        r0: rand(9, 15) * s,
        grow: rand(1.8, 2.6),
        age: 0,
        life: column ? rand(6, 10) : rand(10, 17),
        a: rand(0.26, 0.4),
        rot: rand(-0.4, 0.4),
        vr: rand(-0.12, 0.12),
        sway: rand(0, Math.PI * 2),
        swayF: rand(0.35, 0.8),
        sprite: (Math.random() * SPRITE_SEEDS.length) | 0,
        vapor: false,
        front: Math.random() < 0.36,
        pad: true,
        dragX: 1.15,
        dragY: 0.6,
        growT: 2,
        fadeIn: 0.35,
        hold: 0.4,
        rNow: 0,
        aNow: 0,
      })
    }

    function spawnTrailSmoke(x: number, y: number, dirX: number, dirY: number) {
      if (particles.length >= MAX_PARTICLES) particles.shift()
      const s = rocketScale
      particles.push({
        x: x + rand(-3, 3) * s,
        y: y + rand(-3, 3) * s,
        vx: (dirX * rand(10, 26) + rand(-6, 6)) * s,
        vy: (dirY * rand(10, 26) + rand(-4, 4)) * s,
        buoy: rand(1.5, 3.5) * s,
        r0: rand(6, 10) * s,
        grow: rand(2, 3),
        age: 0,
        life: rand(2.8, 4.5),
        a: rand(0.2, 0.3),
        rot: rand(-0.4, 0.4),
        vr: rand(-0.2, 0.2),
        sway: rand(0, Math.PI * 2),
        swayF: rand(0.5, 1),
        sprite: (Math.random() * SPRITE_SEEDS.length) | 0,
        vapor: false,
        front: Math.random() < 0.4,
        pad: false,
        dragX: 1.15,
        dragY: 0.6,
        growT: 2,
        fadeIn: 0.35,
        hold: 0.4,
        rNow: 0,
        aNow: 0,
      })
    }

    /**
     * Cold gas vented from the interstage as the stages part: it blows out sideways all around the
     * joint, expands fast, stops in the thin air almost at once and is left behind the climbing rocket.
     */
    function spawnSepVapor(x: number, y: number, axisX: number, axisY: number, strength: number) {
      if (particles.length >= MAX_PARTICLES) particles.shift()
      const s = rocketScale
      // Perpendicular to the rocket's axis, either side, with some kick back along the tail
      const side = Math.random() < 0.5 ? -1 : 1
      const perpX = -axisY * side
      const perpY = axisX * side
      const out = rand(70, 170) * s * (0.7 + strength * 0.5)
      const back = rand(-10, 45) * s
      particles.push({
        x: x + perpX * rand(10, 17) * s,
        y: y + perpY * rand(10, 17) * s,
        vx: perpX * out + axisX * back,
        vy: perpY * out + axisY * back,
        buoy: 0,
        r0: rand(3.5, 7) * s,
        grow: rand(2.6, 4),
        age: 0,
        life: rand(0.9, 1.7),
        a: rand(0.32, 0.55) * (0.6 + strength * 0.4),
        rot: rand(-0.6, 0.6),
        vr: rand(-0.5, 0.5),
        sway: rand(0, Math.PI * 2),
        swayF: rand(0.8, 1.6),
        sprite: (Math.random() * SPRITE_SEEDS.length) | 0,
        vapor: true,
        front: Math.random() < 0.55,
        pad: false,
        dragX: 3.4,
        dragY: 3.4,
        growT: 0.32,
        fadeIn: 0.04,
        hold: 0.12,
        rNow: 0,
        aNow: 0,
      })
    }

    /** Sooty tail-off from the booster's engine as it shuts down, and a little after. */
    function spawnTailOff(x: number, y: number, axisX: number, axisY: number) {
      if (particles.length >= MAX_PARTICLES) particles.shift()
      const s = rocketScale
      const v = rand(14, 40) * s
      particles.push({
        x: x + rand(-2, 2) * s,
        y: y + rand(-2, 2) * s,
        vx: axisX * v + rand(-8, 8) * s,
        vy: axisY * v + rand(-8, 8) * s,
        buoy: rand(0.5, 2) * s,
        r0: rand(3, 6) * s,
        grow: rand(1.8, 2.8),
        age: 0,
        life: rand(1.6, 2.8),
        a: rand(0.22, 0.36),
        rot: rand(-0.4, 0.4),
        vr: rand(-0.3, 0.3),
        sway: rand(0, Math.PI * 2),
        swayF: rand(0.5, 1),
        sprite: (Math.random() * SPRITE_SEEDS.length) | 0,
        vapor: false,
        front: Math.random() < 0.5,
        pad: false,
        dragX: 1.6,
        dragY: 1.6,
        growT: 0.9,
        fadeIn: 0.08,
        hold: 0.3,
        rNow: 0,
        aNow: 0,
      })
    }

    /** The upper stage's exhaust at altitude: thin, pale and short-lived. */
    function spawnVacTrail(x: number, y: number, dirX: number, dirY: number) {
      if (particles.length >= MAX_PARTICLES) particles.shift()
      const s = rocketScale
      particles.push({
        x: x + rand(-1.5, 1.5) * s,
        y: y + rand(-1.5, 1.5) * s,
        vx: (dirX * rand(8, 18) + rand(-3, 3)) * s,
        vy: (dirY * rand(8, 18) + rand(-3, 3)) * s,
        buoy: rand(0.5, 1.5) * s,
        r0: rand(2.5, 4.5) * s,
        grow: rand(1.6, 2.4),
        age: 0,
        life: rand(1.4, 2.4),
        a: rand(0.08, 0.15),
        rot: rand(-0.4, 0.4),
        vr: rand(-0.2, 0.2),
        sway: rand(0, Math.PI * 2),
        swayF: rand(0.5, 1),
        sprite: (Math.random() * SPRITE_SEEDS.length) | 0,
        vapor: true,
        front: Math.random() < 0.4,
        pad: false,
        dragX: 1.4,
        dragY: 1.4,
        growT: 1.2,
        fadeIn: 0.1,
        hold: 0.25,
        rNow: 0,
        aNow: 0,
      })
    }

    function updateSmoke(dt: number, padX: number) {
      const s = rocketScale
      const floorY = groundY + 7 * s
      let banked = 0

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.age += dt
        if (p.age >= p.life) {
          particles.splice(i, 1)
          continue
        }

        p.vx = p.vx * Math.exp(-p.dragX * dt) + 2.4 * s * dt // faint breeze drifting the bank to the right
        p.vy = p.vy * Math.exp(-p.dragY * dt) - p.buoy * dt // warm exhaust slowly rises
        p.x += (p.vx + Math.sin(p.age * p.swayF + p.sway) * 5 * s) * dt
        p.y += p.vy * dt
        if (p.pad && p.y > floorY) {
          // Smoke rolls along the ground rather than sinking through it
          p.y = floorY
          if (p.vy > 0) p.vy = 0
        }
        p.rot += p.vr * dt

        // Billows expand quickly, then keep slowly spreading while they thin out
        const k = p.age / p.life
        p.rNow = p.r0 * (1 + p.grow * (1 - Math.exp(-p.age / p.growT))) + p.age * 1.4 * s
        // Holds its density for most of its life so the bank visibly accumulates, then thins away
        p.aNow = p.a * Math.min(1, p.age / p.fadeIn) * (1 - smoothstep(p.hold, 1, k))

        if (p.pad && Math.abs(p.x - padX) < 260 * s) {
          banked += (p.aNow * p.rNow * p.rNow) / (1600 * s * s)
        }
      }

      smokeScatter = lerp(smokeScatter, clamp01(banked / 40), Math.min(1, dt * 1.5))
    }

    function drawSmokeLayer(
      ctx: CanvasRenderingContext2D,
      canvas: HTMLCanvasElement,
      front: boolean,
      lights: SmokeLight[],
    ) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      const res = SMOKE_RES
      const layerAlpha = front ? 0.7 : 1 // keep the base silhouette readable through the front smoke
      let drew = false

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i]
        if (p.front !== front || p.aNow < 0.003) continue
        const r = p.rNow
        const c = Math.cos(p.rot) * res
        const sn = Math.sin(p.rot) * res
        ctx.setTransform(c, sn, -sn, c, p.x * res, p.y * res)
        ctx.globalAlpha = p.aNow * layerAlpha
        ctx.drawImage((p.vapor ? sprites.vapor : sprites.smoke)[p.sprite], -r, -r, r * 2, r * 2)
        drew = true
      }
      ctx.globalAlpha = 1

      if (!drew) return

      // Underlight the smoke with the exhaust: only pixels that already hold smoke take the tint
      ctx.setTransform(res, 0, 0, res, 0, 0)
      ctx.globalCompositeOperation = 'source-atop'
      for (const l of lights) fillFalloff(ctx, l.x, l.y, l.radius, l.flatten, l.gain, l.palette, l.core)
      ctx.globalCompositeOperation = 'source-over'
    }

    // =====================================================
    // EXHAUST LIGHT ON THE PAD, HAZE & HORIZON
    // =====================================================
    function drawLight(L: Light, extra: SmokeLight[]) {
      const ctx = lightCtx
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, lightCanvas.width, lightCanvas.height)
      if (L.ground < 0.004 && L.air < 0.004 && L.wash < 0.004 && extra.every((l) => l.gain < 0.004)) return

      ctx.setTransform(LIGHT_RES, 0, 0, LIGHT_RES, 0, 0)
      ctx.globalCompositeOperation = 'lighter'
      // 1. Broad low warm wash: light scattered sideways by the smoke bank & low haze
      fillFalloff(ctx, L.gx, groundY - 4 * rocketScale, L.washRadius, 0.32, L.wash, WASH_PALETTE, 0.32)
      // 2. Ground pool: foreshortened ellipse on the pad, hot core with a long inverse-square tail
      fillFalloff(ctx, L.gx, groundY, L.poolRadius, 0.2, L.ground, POOL_PALETTE, 0.14)
      // 3. Air-scatter halo around the plume itself
      fillFalloff(ctx, L.x, L.y, L.haloRadius, 0.85, L.air, AIR_PALETTE, 0.14)
      // 4. Separation flash and the upper stage's own engine light, high in the sky
      for (const l of extra) fillFalloff(ctx, l.x, l.y, l.radius, l.flatten, l.gain, l.palette, l.core)
      ctx.globalCompositeOperation = 'source-over'
    }

    // =====================================================
    // MAIN 60FPS ANIMATION LOOP
    // =====================================================
    let frame = 0

    function render(now: number) {
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000))
      lastNow = now
      const time = now / 1000
      const s = rocketScale

      // The name springs back when let go (or rests where the arrow keys left it)
      if (!isDragging && !isLaunched) {
        const diff = swipeRest - swipe
        swipe = Math.abs(diff) > 0.0005 ? swipe + diff * (1 - Math.exp(-dt * 9)) : swipeRest
        targetProgress = swipe
        if (active) updateRowVisuals(active.el, swipe)
      }
      if (isLaunched) targetProgress = 1

      // The rocket chases the swipe under its speed limit. Once launched it keeps its full climb
      // speed to the end of the path rather than easing in, so it flies straight on into the exit.
      const gap = targetProgress - progress
      const wanted = isLaunched
        ? MAX_CLIMB_RATE
        : Math.max(-MAX_CLIMB_RATE, Math.min(MAX_CLIMB_RATE, gap * CLIMB_FOLLOW))
      const accel = MAX_CLIMB_ACCEL * dt
      climbRate += Math.max(-accel, Math.min(accel, wanted - climbRate))
      progress = clamp01(progress + climbRate * dt)
      if (!isLaunched && Math.abs(gap) < 0.0005 && Math.abs(climbRate) < 0.02) {
        progress = targetProgress
        climbRate = 0
      }
      if (!isDragging && !isLaunched && active && swipe === swipeRest && progress === swipeRest && swipeRest === 0) {
        active = null
      }

      // Launch continuation physics: past the end of the swipe, on along the exit tangent
      let postFlightT = 0
      let postLaunchElapsed = 0

      if (isLaunched && progress >= 1 && !launchStartTime) {
        launchStartTime = now
        launchSpeed = Math.max(climbRate, 0.4)
      }
      if (launchStartTime) {
        postLaunchElapsed = (now - launchStartTime) / 1000
        // Carries on at the speed it climbed with, then accelerates away out the upper-right
        postFlightT = launchSpeed * postLaunchElapsed + 1.27 * postLaunchElapsed * postLaunchElapsed
        if (!gone && postFlightT >= GONE_AT) {
          gone = true
          active?.onGone()
        }
      }
      // What follows the moment of launch, and not the climb towards it
      const flying = launchStartTime > 0

      // -----------------------------------------------------
      // 1. WAVY HARD-EDGE COLOR BORDER (top-down from nose tip)
      // -----------------------------------------------------
      // Sweeps completely across rocket from p=0.00 to p=0.80
      const colorP = Math.min(1, progress / 0.8)
      const waveY = progress <= 0.001 ? -125 : -114 + colorP * 224
      // Organic wave amplitude: 0 at pure black rest, swells smoothly to crisp 6.2u wave
      const ampEnv = Math.sin(Math.min(1, colorP) * Math.PI)
      const waveAmp = progress <= 0.001 ? 0 : 2.6 + ampEnv * 4.4
      const wavePhase = now * 0.0046

      const wavyD = buildWavyClipPath(waveY, waveAmp, wavePhase)
      wavyPathStage2.setAttribute('d', wavyD)
      wavyPathStage1.setAttribute('d', wavyD)

      // -----------------------------------------------------
      // 2. LONG GRAVITY-TURN FLIGHT TRAJECTORY
      // -----------------------------------------------------
      const flightT = Math.pow(progress, 1.06) + postFlightT
      const pos = sampleTrajectory(flightT)
      // Stands bolt upright on the pad, then pitches over into the gravity turn as it climbs
      const pitch = smoothstep(0, 0.24, flightT)
      const headingRad = pos.angleRad * pitch
      const angleDeg = (headingRad * 180) / Math.PI

      // Aerodynamic vibration only once the vehicle is actually climbing.
      // Idling on the pad it stays rock steady.
      const rumble = progress > 0.08 && postFlightT < 0.5 ? Math.min(1, (progress - 0.08) / 0.6) * 0.85 : 0
      const rx = rumble ? Math.sin(now * 0.09) * rumble : 0
      const ry = rumble ? Math.cos(now * 0.12) * rumble : 0

      // -----------------------------------------------------
      // 3. HIGH-ALTITUDE BOOSTER DETACHMENT (progress >= 0.68)
      // -----------------------------------------------------
      const sepSwipe = Math.max(0, Math.min(1, (progress - SEP_START) / (1 - SEP_START)))
      const sepExtra = flying ? postLaunchElapsed * 1.45 : 0
      const sep = sepSwipe + sepExtra

      // Upper Crew Capsule (Stage 2) smoothly stays on primary flight path
      const s2x = pos.x + rx
      const s2y = pos.y + ry
      stage2Group.setAttribute(
        'transform',
        `translate(${s2x.toFixed(2)}, ${s2y.toFixed(2)}) rotate(${angleDeg.toFixed(2)}) scale(${s.toFixed(4)})`,
      )

      // Chick perks up subtly once revealed
      const chickLift = Math.max(0, Math.min(1, (colorP - 0.24) / 0.22))
      const chickY = 1.6 - chickLift * 1.6 + (chickLift > 0.5 ? Math.sin(now * 0.011) * 0.3 : 0)
      chickGroup.setAttribute('transform', `translate(0, ${chickY.toFixed(2)})`)

      // Booster nozzle exit + plume direction in screen space (drives smoke & light)
      let nozX: number
      let nozY: number
      let nozAxisX: number
      let nozAxisY: number
      // Upper stage engine and the joint between the stages
      const s2AxisX = -Math.sin(headingRad)
      const s2AxisY = Math.cos(headingRad)
      let s2Ign = 0
      let vacFlicker = 1
      let vacPlumeLen = 0
      let jointX = s2x + s2AxisX * -10 * s
      let jointY = s2y + s2AxisY * -10 * s

      // Lower Booster Capsule (Stage 1): joined seamlessly until sep > 0, then detaches!
      if (sep <= 0.001) {
        stage1Group.setAttribute(
          'transform',
          `translate(${s2x.toFixed(2)}, ${s2y.toFixed(2)}) rotate(${angleDeg.toFixed(2)}) scale(${s.toFixed(4)})`,
        )
        stage1Group.setAttribute('opacity', '1')
        stage2ThrusterGroup.setAttribute('opacity', '0')

        nozAxisX = -Math.sin(headingRad)
        nozAxisY = Math.cos(headingRad)
        nozX = s2x + nozAxisX * 100 * s
        nozY = s2y + nozAxisY * 100 * s
      } else {
        // Detach backward along rocket tail axis + gravity drop + gentle slow tumble
        const tailDist = (Math.pow(sepSwipe, 1.35) * 86 + sepExtra * 115) * s
        const gravityDrop = (Math.pow(sepSwipe, 1.8) * 34 + sepExtra * sepExtra * 92) * s

        // Backward vector opposite rocket heading
        const backX = -Math.sin(headingRad) * tailDist
        const backY = Math.cos(headingRad) * tailDist + gravityDrop

        // Freeze booster drift origin once upper stage accelerates away post-launch
        const s1x = pos.x + backX - postFlightT * 170 * s
        const s1y = pos.y + backY + postFlightT * 110 * s
        const tumbleDeg = angleDeg + Math.pow(sepSwipe, 1.35) * 26 + sepExtra * 34

        const boosterFade = flying ? Math.max(0, 1 - Math.max(0, postLaunchElapsed - 0.15) * 0.95) : 1

        stage1Group.setAttribute(
          'transform',
          `translate(${s1x.toFixed(2)}, ${s1y.toFixed(2)}) rotate(${tumbleDeg.toFixed(2)}) scale(${s.toFixed(4)})`,
        )
        stage1Group.setAttribute('opacity', boosterFade.toFixed(3))

        const tumbleRad = (tumbleDeg * Math.PI) / 180
        nozAxisX = -Math.sin(tumbleRad)
        nozAxisY = Math.cos(tumbleRad)
        nozX = s1x + nozAxisX * 100 * s
        nozY = s1y + nozAxisY * 100 * s

        // The interstage joint, midway across the widening gap
        jointX = (s2x + s2AxisX * -10 * s + s1x + nozAxisX * -10 * s) * 0.5
        jointY = (s2y + s2AxisY * -10 * s + s1y + nozAxisY * -10 * s) * 0.5

        // Stage 2's nozzle shows as soon as the booster clears the interstage; its engine lights a
        // beat later, sputtering briefly before it settles into a steady burn
        stage2ThrusterGroup.setAttribute('opacity', Math.min(1, sep * 6).toFixed(3))
        s2Ign = Math.max(smoothstep(0.1, 0.38, sepSwipe), flying ? smoothstep(0.04, 0.3, postLaunchElapsed) : 0)
        const startup = 1 + noise1(time * 40 + 9) * 0.3 * (1 - s2Ign)
        vacFlicker = (1 + Math.sin(now * 0.085) * 0.07) * startup
        const vacSX = (0.55 + s2Ign * 0.55) * (flying ? 1.15 : 1)
        const vacSY = (0.35 + s2Ign * 0.85) * vacFlicker * (flying ? 1.45 : 1)
        vacPlumeLen = 92 * vacSY * s * s2Ign
        stage2FlameGroup.setAttribute('opacity', Math.min(1, s2Ign * 1.5).toFixed(3))
        stage2FlameGroup.setAttribute('transform', `translate(0, 1) scale(${vacSX.toFixed(3)}, ${vacSY.toFixed(3)})`)
      }

      // Cold-gas separation: a hard burst as the stages part, then venting while the gap opens
      if (prevSep <= 0.001 && sep > 0.001 && now - sepTime > 600) {
        sepTime = now
        for (let i = 0; i < 16; i++) spawnSepVapor(jointX, jointY, s2AxisX, s2AxisY, 1)
      }
      if (sep > 0.001 && sep < 0.6) {
        vaporAcc += Math.max(0, sep - prevSep) * 70 * (1 - sep / 0.6)
        let n = 0
        while (vaporAcc >= 1 && n < 10) {
          vaporAcc -= 1
          n++
          spawnSepVapor(jointX, jointY, s2AxisX, s2AxisY, 0.6)
        }
      } else {
        vaporAcc = 0
      }
      const flashT = (now - sepTime) / 1000
      const sepFlash = flashT >= 0 ? Math.exp(-flashT / 0.075) : 0

      // -----------------------------------------------------
      // 4. STAGE 1 ENGINE: IDLES ON THE PAD, THROTTLES UP WITH THE SWIPE
      // -----------------------------------------------------
      const ignT = (now - engineStart) / 1000
      const ignite = ignT <= 0 ? 0 : 1 - Math.pow(1 - clamp01(ignT / 0.9), 3)
      const ignFlash = ignT > 0 ? Math.exp(-Math.pow((ignT - 0.1) / 0.09, 2)) : 0
      const throttle = smoothstep(0, 0.5, progress)
      const flick = 0.55 * noise1(time * 9) + 0.3 * noise1(time * 23 + 17) + 0.15 * noise1(time * 51 + 5)
      const flickW = noise1(time * 31 + 41)
      // Plume cuts off cleanly on separation (MECO)
      const mecoFade = Math.max(0, 1 - sep * 3.2)
      const burn = ignite * mecoFade

      let plumeLen = 0
      if (burn > 0.01) {
        const sx = lerp(0.56, 1.1, throttle) * lerp(0.6, 1, ignite) * (1 + flickW * 0.04) * mecoFade
        const sy = lerp(0.4, 1.15, Math.pow(throttle, 1.1)) * ignite * (1 + flick * 0.09) * mecoFade
        plumeLen = 128 * sy * s
        boosterFlameGroup.setAttribute(
          'opacity',
          (lerp(0.8, 1, throttle) * Math.min(1, ignite * 1.6) * mecoFade).toFixed(3),
        )
        boosterFlameGroup.setAttribute('transform', `translate(0, 99) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`)
        machDiamonds.setAttribute('opacity', lerp(0.22, 1, throttle).toFixed(3))
      } else {
        boosterFlameGroup.setAttribute('opacity', '0')
        boosterFlameGroup.setAttribute('transform', 'translate(0, 99) scale(0, 0)')
      }

      // Engine shutdown: the nozzle cools slowly and coughs out a little soot as it tails off
      boosterHeat = burn >= boosterHeat ? burn : boosterHeat * Math.exp(-dt / 1.1)
      const residual = boosterHeat * (1 - burn)
      boosterNozzleGlow.setAttribute(
        'opacity',
        clamp01(residual * 0.9 + (burn > 0 && sep > 0 ? 1 - mecoFade : 0) * 0.4).toFixed(3),
      )
      if (sep > 0.001) {
        tailAcc += (36 * (burn > 0.01 ? 1 - mecoFade : 0) + 10 * residual) * dt
        let n = 0
        while (tailAcc >= 1 && n < 6) {
          tailAcc -= 1
          n++
          spawnTailOff(nozX, nozY, nozAxisX, nozAxisY)
        }
      } else {
        tailAcc = 0
      }

      // -----------------------------------------------------
      // 5. EXHAUST LIGHT: GROUND POOL, PLUME HALO, HORIZON WASH
      // -----------------------------------------------------
      const hN = Math.max(0, groundY - nozY) // nozzle height above the pad
      const engineLight = burn * lerp(0.62, 1, throttle) * (1 + flick * 0.13) + ignFlash * 0.6
      // Irradiance on the pad drops off with the square of the plume's height above it
      const groundCouple = 1 / (1 + Math.pow(hN / (70 * s), 2))
      const airCouple = lerp(0.28, 1, 1 / (1 + Math.pow(hN / (260 * s), 2)))
      const groundLight = engineLight * groundCouple

      // Effective light source sits a little way down the plume
      const lx = nozX + nozAxisX * plumeLen * 0.28
      const ly = Math.min(nozY + nozAxisY * plumeLen * 0.28, groundY - 3 * s)

      // The upper stage's blue-white engine light and the separation flash
      const vacX = s2x + s2AxisX * (2 * s + vacPlumeLen * 0.3)
      const vacY = s2y + s2AxisY * (2 * s + vacPlumeLen * 0.3)
      const vacGain = s2Ign * vacFlicker
      const skyLights: SmokeLight[] = [
        { x: vacX, y: vacY, radius: 150 * s, flatten: 0.9, gain: 0.42 * vacGain, palette: VAC_PALETTE, core: 0.16 },
        { x: jointX, y: jointY, radius: 85 * s, flatten: 1, gain: 0.95 * sepFlash, palette: FLASH_PALETTE, core: 0.12 },
      ]

      drawLight(
        {
          gx: lx,
          x: lx,
          y: ly,
          ground: 1.5 * groundLight,
          poolRadius: (230 + 80 * throttle) * s + hN * 1.4,
          air: 0.5 * engineLight * airCouple,
          haloRadius: (260 + 120 * throttle) * s,
          wash: engineLight * (0.16 * groundCouple + 0.45 * smokeScatter),
          washRadius: Math.max(vw * 0.4, 460 * s),
        },
        skyLights,
      )

      // The engine's own light catching the skirt and fins (strongest while the pad bounces it back)
      const underglow = burn * (0.42 + 0.3 * throttle) * (1 + flick * 0.12) + groundLight * 0.25 + ignFlash * 0.35
      boosterUnderglow.setAttribute('opacity', clamp01(underglow).toFixed(3))

      // -----------------------------------------------------
      // 6. EXHAUST SMOKE: PILES UP AROUND THE PAD, TRAILS THE CLIMB
      // -----------------------------------------------------
      // Pad smoke only while the plume still reaches the ground
      const padReach = clamp01(1 - hN / (plumeLen * 1.5 + 36 * s))
      const padContact = clamp01(1 - hN / (60 * s))
      const burst = ignT > 0 ? Math.exp(-ignT / 0.55) : 0 // ignition whoomph
      const emitRate = burn * padReach * (18 + 36 * throttle) + burst * 30 * padContact
      emitAcc += emitRate * dt
      let spawned = 0
      while (emitAcc >= 1 && spawned < 8) {
        emitAcc -= 1
        spawned++
        spawnPadSmoke(nozX, throttle)
      }
      if (spawned >= 8) emitAcc = 0

      // Thin exhaust trail laid down by distance travelled while the booster climbs
      if (prevNozzle && burn > 0.25 && hN > 26 * s) {
        const mdx = nozX - prevNozzle.x
        const mdy = nozY - prevNozzle.y
        const md = Math.hypot(mdx, mdy)
        if (mdy < -0.01 && md > 0) {
          trailAcc += md
          const spacing = 8 * s
          let n = 0
          while (trailAcc >= spacing && n < 40) {
            trailAcc -= spacing
            n++
            const back = Math.min(1, trailAcc / md)
            const tx = nozX - mdx * back + nozAxisX * plumeLen * 0.6
            const ty = nozY - mdy * back + nozAxisY * plumeLen * 0.6
            // Below the pad surface the ground-deflected smoke already covers it
            if (ty < groundY - 4 * s) spawnTrailSmoke(tx, ty, nozAxisX, nozAxisY)
          }
          if (n >= 40) trailAcc = 0
        }
      }
      prevNozzle = { x: nozX, y: nozY }

      // The upper stage leaves a thin, pale trail once its engine is burning steadily
      const vacNozX = s2x + s2AxisX * (2 * s + vacPlumeLen * 0.7)
      const vacNozY = s2y + s2AxisY * (2 * s + vacPlumeLen * 0.7)
      if (s2Ign > 0.5 && prevVacNoz) {
        const mdx = vacNozX - prevVacNoz.x
        const mdy = vacNozY - prevVacNoz.y
        const md = Math.hypot(mdx, mdy)
        if (md > 0) {
          vacTrailAcc += md
          const spacing = 9 * s
          let n = 0
          while (vacTrailAcc >= spacing && n < 30) {
            vacTrailAcc -= spacing
            n++
            const back = Math.min(1, vacTrailAcc / md)
            spawnVacTrail(vacNozX - mdx * back, vacNozY - mdy * back, s2AxisX, s2AxisY)
          }
          if (n >= 30) vacTrailAcc = 0
        }
      }
      prevVacNoz = s2Ign > 0.5 ? { x: vacNozX, y: vacNozY } : null
      prevSep = sep

      updateSmoke(dt, nozX)

      const smokeLights: SmokeLight[] = [
        {
          x: lx,
          y: ly,
          radius: (320 + 110 * throttle) * s,
          flatten: 0.55,
          gain: Math.min(1.3, engineLight * airCouple * 1.25 + groundLight * 0.3),
          palette: SMOKE_LIT_PALETTE,
          core: 0.22,
        },
        { ...skyLights[0], radius: 230 * s, gain: 0.6 * vacGain },
        { ...skyLights[1], radius: 120 * s, gain: 1.1 * sepFlash },
      ]
      drawSmokeLayer(smokeBackCtx, smokeBackCanvas, false, smokeLights)
      drawSmokeLayer(smokeFrontCtx, smokeFrontCanvas, true, smokeLights)

      frame = requestAnimationFrame(render)
    }

    lastNow = performance.now()
    frame = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', updateLayout)
    }
  }

  /** A fresh vehicle on the pad, as after the design's "Back to Cover". */
  function reset() {
    isLaunched = false
    isDragging = false
    launchStartTime = 0
    gone = false
    progress = 0
    climbRate = 0
    targetProgress = 0
    swipe = 0
    swipeRest = 0
    if (active) updateRowVisuals(active.el, 0)
    active = null
    engineStart = performance.now() + 300
  }

  return { attachSwipe, mount, reset }
}

export type LaunchScene = ReturnType<typeof createLaunchScene>
