// Sculpts gyri and sulci into the smooth patches of the cortex at the temporal poles.
//
// The 2026-11-30 repair (docs/brain-model.md) refilled the crumpled temporal poles with smooth surface, which
// shows up as a featureless blob between the frontal and temporal lobes. This finds that patch on the left
// cortex by its smoothness, folds it like the neighbouring temporal gyri (three ridges running front to back,
// narrow sulci between them, a few short side branches), shades it with the same baked sulcal shading as the
// surface around it, and mirrors the result onto the right cortex. Nothing else in the model changes.
//
// Usage: node tools/fold_temporal_pole.mjs [in.glb] [out.glb]   (both default to public/models/brain.glb)
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const [input = 'public/models/brain.glb', output = input] = process.argv.slice(2)

/** Where the left temporal pole is, in model units (1 unit = 5 cm, +X patient left, +Y up, +Z anterior). */
const REGION = { x: [0.3, 1.25], y: [-0.85, 0.02], z: [0.1, 1.0] }
/** A vertex whose surroundings fold less than this (mean |height| over the smoothed surface) is smooth. */
const SMOOTH_BELOW = 0.009
/** Gyrus spacing, sulcus depth and how far the folds fade in from the patch edge, in model units. */
const GYRUS = 0.2
const DEPTH = 0.095
const FADE = 0.07
/** Iterations of smoothing that give the "unfolded" surface heights are measured from. */
const SMOOTHING = 40

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready])
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)

function meshOf(name) {
  const node = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === name)
  if (!node) throw new Error(`No node ${name}`)
  const prim = node.getMesh().listPrimitives()[0]
  const m = node.getWorldMatrix()
  if (m[1] || m[2] || m[4] || m[6] || m[8] || m[9])
    throw new Error(`${name} is rotated; this tool expects scale and offset only`)
  const position = prim.getAttribute('POSITION')
  const normal = prim.getAttribute('NORMAL')
  const color = prim.getAttribute('COLOR_0')
  const n = position.getCount()
  const P = new Float64Array(n * 3)
  const NR = new Float64Array(n * 3)
  const C = new Float64Array(n * 4)
  const v = [0, 0, 0, 0]
  for (let i = 0; i < n; i++) {
    position.getElement(i, v)
    P[i * 3] = m[0] * v[0] + m[12]
    P[i * 3 + 1] = m[5] * v[1] + m[13]
    P[i * 3 + 2] = m[10] * v[2] + m[14]
    normal.getElement(i, v)
    NR.set(v.slice(0, 3), i * 3)
    color.getElement(i, v)
    C.set(v.slice(0, color.getElementSize()), i * 4)
  }
  const write = (P2, N2, C2) => {
    for (let i = 0; i < n; i++) {
      position.setElement(i, [
        (P2[i * 3] - m[12]) / m[0],
        (P2[i * 3 + 1] - m[13]) / m[5],
        (P2[i * 3 + 2] - m[14]) / m[10],
      ])
      normal.setElement(i, [N2[i * 3], N2[i * 3 + 1], N2[i * 3 + 2]])
      color.setElement(i, Array.from(C2.subarray(i * 4, i * 4 + color.getElementSize())))
    }
  }
  return { n, P, N: NR, C, index: prim.getIndices().getArray(), write }
}

function neighbours(n, index) {
  const sets = Array.from({ length: n }, () => new Set())
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]]
    sets[a].add(b).add(c)
    sets[b].add(a).add(c)
    sets[c].add(a).add(b)
  }
  return sets.map((s) => [...s])
}

function smoothed(P, nbr, iterations) {
  let S = Float64Array.from(P)
  for (let it = 0; it < iterations; it++) {
    const T = new Float64Array(S.length)
    for (let v = 0; v < nbr.length; v++) {
      let x = 0
      let y = 0
      let z = 0
      for (const w of nbr[v]) {
        x += S[w * 3]
        y += S[w * 3 + 1]
        z += S[w * 3 + 2]
      }
      const k = nbr[v].length
      T[v * 3] = 0.5 * S[v * 3] + (0.5 * x) / k
      T[v * 3 + 1] = 0.5 * S[v * 3 + 1] + (0.5 * y) / k
      T[v * 3 + 2] = 0.5 * S[v * 3 + 2] + (0.5 * z) / k
    }
    S = T
  }
  return S
}

/** Area-weighted vertex normals, turned to agree with `reference` (the model's own, outward ones). */
function vertexNormals(P, index, reference) {
  const N = new Float64Array(P.length)
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]]
    const ux = P[b * 3] - P[a * 3]
    const uy = P[b * 3 + 1] - P[a * 3 + 1]
    const uz = P[b * 3 + 2] - P[a * 3 + 2]
    const vx = P[c * 3] - P[a * 3]
    const vy = P[c * 3 + 1] - P[a * 3 + 1]
    const vz = P[c * 3 + 2] - P[a * 3 + 2]
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    for (const p of [a, b, c]) {
      N[p * 3] += nx
      N[p * 3 + 1] += ny
      N[p * 3 + 2] += nz
    }
  }
  let agree = 0
  for (let v = 0; v < N.length / 3; v++) {
    agree += Math.sign(
      N[v * 3] * reference[v * 3] + N[v * 3 + 1] * reference[v * 3 + 1] + N[v * 3 + 2] * reference[v * 3 + 2],
    )
  }
  const flip = agree < 0 ? -1 : 1
  for (let v = 0; v < N.length / 3; v++) {
    const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]) || 1
    N[v * 3] = (flip * N[v * 3]) / l
    N[v * 3 + 1] = (flip * N[v * 3 + 1]) / l
    N[v * 3 + 2] = (flip * N[v * 3 + 2]) / l
  }
  return N
}

/** Height of each vertex over the smoothed surface, along that surface's outward normal. */
function heights(P, S, NS) {
  const h = new Float64Array(P.length / 3)
  for (let v = 0; v < h.length; v++) {
    h[v] =
      (P[v * 3] - S[v * 3]) * NS[v * 3] +
      (P[v * 3 + 1] - S[v * 3 + 1]) * NS[v * 3 + 1] +
      (P[v * 3 + 2] - S[v * 3 + 2]) * NS[v * 3 + 2]
  }
  return h
}

// A small seeded 3D gradient noise, for the wander of the sulci.
const perm = new Uint8Array(512)
{
  let seed = 7
  const p = Array.from({ length: 256 }, (_, i) => i)
  for (let i = 255; i > 0; i--) {
    seed = (seed * 16807) % 2147483647
    const j = seed % (i + 1)
    ;[p[i], p[j]] = [p[j], p[i]]
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10)
const grad = (h, x, y, z) => {
  const u = h < 8 ? x : y
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z
  return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v)
}
function noise(x, y, z) {
  const X = Math.floor(x) & 255
  const Y = Math.floor(y) & 255
  const Z = Math.floor(z) & 255
  x -= Math.floor(x)
  y -= Math.floor(y)
  z -= Math.floor(z)
  const [u, v, w] = [fade(x), fade(y), fade(z)]
  const A = perm[X] + Y
  const AA = perm[A] + Z
  const AB = perm[A + 1] + Z
  const B = perm[X + 1] + Y
  const BA = perm[B] + Z
  const BB = perm[B + 1] + Z
  const lerp = (t, a, b) => a + t * (b - a)
  return lerp(
    w,
    lerp(
      v,
      lerp(u, grad(perm[AA] & 15, x, y, z), grad(perm[BA] & 15, x - 1, y, z)),
      lerp(u, grad(perm[AB] & 15, x, y - 1, z), grad(perm[BB] & 15, x - 1, y - 1, z)),
    ),
    lerp(
      v,
      lerp(u, grad(perm[AA + 1] & 15, x, y, z - 1), grad(perm[BA + 1] & 15, x - 1, y, z - 1)),
      lerp(u, grad(perm[AB + 1] & 15, x, y - 1, z - 1), grad(perm[BB + 1] & 15, x - 1, y - 1, z - 1)),
    ),
  )
}

/**
 * How far to move a point of the unfolded surface along its normal: broad rounded gyri, and narrow sulci
 * between them. The gyri run front to back, rising slightly toward the back like the Sylvian fissure above
 * them; the sulci wander, and short side branches cut into the gyri here and there.
 */
function fold(x, y, z) {
  const tilt = 0.28
  const warp = 0.45 * noise(x * 2.6 + 11, y * 2.6, z * 2.6) + 0.18 * noise(x * 6 + 3, y * 6, z * 6 + 5)
  const across = (y * Math.cos(tilt) - z * Math.sin(tilt)) / GYRUS + warp
  const crown = Math.abs(Math.sin(Math.PI * across))
  let height = Math.pow(crown, 0.42) - 0.62
  // Short side branches: sulci across the gyri, only where a slow noise allows them.
  const along = (z * Math.cos(tilt) + y * Math.sin(tilt)) / (GYRUS * 1.6) + 0.5 * noise(x * 3 + 1, y * 3 + 7, z * 3)
  const branch = Math.pow(1 - Math.abs(Math.sin(Math.PI * along)), 6)
  const allow = Math.max(0, noise(x * 1.7 + 4, y * 1.7 + 2, z * 1.7 + 9) * 2.2 - 0.25)
  height -= 0.75 * branch * Math.min(1, allow) * crown
  // A little unevenness on the crowns.
  height += 0.12 * noise(x * 14, y * 14 + 3, z * 14 + 1)
  return height * DEPTH
}

// ---- The left cortex -----------------------------------------------------------------------------

const left = meshOf('cortex_l')
const nbr = neighbours(left.n, left.index)
const S = smoothed(left.P, nbr, SMOOTHING)
const NS = vertexNormals(S, left.index, left.N)
const h = heights(left.P, S, NS)

// How much each vertex's surroundings fold: mean |height| over its two rings.
const folding = new Float64Array(left.n)
for (let v = 0; v < left.n; v++) {
  const ring = new Set([v, ...nbr[v]])
  for (const w of nbr[v]) for (const u of nbr[w]) ring.add(u)
  let sum = 0
  for (const u of ring) sum += Math.abs(h[u])
  folding[v] = sum / ring.size
}
const inRegion = (v) =>
  left.P[v * 3] >= REGION.x[0] &&
  left.P[v * 3] <= REGION.x[1] &&
  left.P[v * 3 + 1] >= REGION.y[0] &&
  left.P[v * 3 + 1] <= REGION.y[1] &&
  left.P[v * 3 + 2] >= REGION.z[0] &&
  left.P[v * 3 + 2] <= REGION.z[1]

// The patch: smooth vertices in the region, in pieces of a useful size, with small holes closed.
const smooth = new Uint8Array(left.n)
for (let v = 0; v < left.n; v++) if (inRegion(v) && folding[v] < SMOOTH_BELOW) smooth[v] = 1
for (let pass = 0; pass < 2; pass++) {
  const grow = Uint8Array.from(smooth)
  for (let v = 0; v < left.n; v++)
    if (!smooth[v] && inRegion(v) && nbr[v].filter((w) => smooth[w]).length * 2 > nbr[v].length) grow[v] = 1
  smooth.set(grow)
}
const patch = new Uint8Array(left.n)
const seen = new Uint8Array(left.n)
for (let s = 0; s < left.n; s++) {
  if (!smooth[s] || seen[s]) continue
  const piece = []
  const stack = [s]
  seen[s] = 1
  while (stack.length) {
    const v = stack.pop()
    piece.push(v)
    for (const w of nbr[v]) {
      if (smooth[w] && !seen[w]) {
        seen[w] = 1
        stack.push(w)
      }
    }
  }
  if (piece.length >= 200) for (const v of piece) patch[v] = 1
}
const patchCount = patch.reduce((a, b) => a + b, 0)
console.log(`Smooth patch: ${patchCount} of ${left.n} vertices`)
if (patchCount === 0) process.exit(0)

// Distance from the patch's edge, along the surface, so the folds fade in from it.
const edgeLength = (a, b) =>
  Math.hypot(
    left.P[a * 3] - left.P[b * 3],
    left.P[a * 3 + 1] - left.P[b * 3 + 1],
    left.P[a * 3 + 2] - left.P[b * 3 + 2],
  )
const dist = new Float64Array(left.n).fill(Infinity)
const queue = []
for (let v = 0; v < left.n; v++) {
  if (patch[v] && nbr[v].some((w) => !patch[w])) {
    dist[v] = 0
    queue.push(v)
  }
}
// Few enough vertices for a simple label-correcting pass in place of a heap.
for (let i = 0; i < queue.length; i++) {
  const v = queue[i]
  for (const w of nbr[v]) {
    if (!patch[w]) continue
    const d = dist[v] + edgeLength(v, w)
    if (d < dist[w] - 1e-9) {
      dist[w] = d
      queue.push(w)
    }
  }
}

const P2 = Float64Array.from(left.P)
const weight = new Float64Array(left.n)
for (let v = 0; v < left.n; v++) {
  if (!patch[v]) continue
  const t = Math.min(1, dist[v] / FADE)
  weight[v] = t * t * (3 - 2 * t)
  // Measured from the smoothed surface, so the patch's own leftover bumps don't add to the folds.
  const target = fold(S[v * 3], S[v * 3 + 1], S[v * 3 + 2])
  const move = weight[v] * (target - h[v] * 0.5)
  P2[v * 3] += NS[v * 3] * move
  P2[v * 3 + 1] += NS[v * 3 + 1] * move
  P2[v * 3 + 2] += NS[v * 3 + 2] * move
}

// One light smoothing pass inside the patch takes the facets off the new folds.
for (let pass = 0; pass < 2; pass++) {
  const T = Float64Array.from(P2)
  for (let v = 0; v < left.n; v++) {
    if (!patch[v] || weight[v] === 0) continue
    let x = 0
    let y = 0
    let z = 0
    for (const w of nbr[v]) {
      x += P2[w * 3]
      y += P2[w * 3 + 1]
      z += P2[w * 3 + 2]
    }
    const k = nbr[v].length
    const a = 0.35 * weight[v]
    T[v * 3] = (1 - a) * P2[v * 3] + (a * x) / k
    T[v * 3 + 1] = (1 - a) * P2[v * 3 + 1] + (a * y) / k
    T[v * 3 + 2] = (1 - a) * P2[v * 3 + 2] + (a * z) / k
  }
  P2.set(T)
}

// Normals: new ones on the patch and the ring around it; the model's own everywhere else.
const fresh = vertexNormals(P2, left.index, left.N)
const N2 = Float64Array.from(left.N)
for (let v = 0; v < left.n; v++) {
  if (patch[v] || nbr[v].some((w) => patch[w])) N2.set(fresh.subarray(v * 3, v * 3 + 3), v * 3)
}

// Shading: the baked crown and crease channels follow height over the smoothed surface, as they do
// on the folds around the patch. Fitted there, applied here, blended in with the same fade.
const S2 = smoothed(P2, nbr, SMOOTHING)
const h2 = heights(P2, S2, vertexNormals(S2, left.index, left.N))
const fit = [0, 1].map((channel) => {
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  let k = 0
  for (let v = 0; v < left.n; v++) {
    if (patch[v] || !inRegion(v)) continue
    const x = h[v]
    const y = left.C[v * 4 + channel]
    sx += x
    sy += y
    sxx += x * x
    sxy += x * y
    k++
  }
  const slope = (k * sxy - sx * sy) / (k * sxx - sx * sx)
  return { slope, offset: (sy - slope * sx) / k }
})
console.log(
  `Shading fit: r = ${fit[0].offset.toFixed(3)} + ${fit[0].slope.toFixed(1)}h, g = ${fit[1].offset.toFixed(3)} + ${fit[1].slope.toFixed(1)}h`,
)
const C2 = Float64Array.from(left.C)
for (let v = 0; v < left.n; v++) {
  if (!patch[v]) continue
  for (const channel of [0, 1]) {
    const shade = Math.min(1, Math.max(0, fit[channel].offset + fit[channel].slope * h2[v]))
    C2[v * 4 + channel] = left.C[v * 4 + channel] * (1 - weight[v]) + shade * weight[v]
  }
}

let deepest = 0
for (let v = 0; v < left.n; v++) if (patch[v]) deepest = Math.min(deepest, h2[v])
console.log(`Folded: deepest sulcus ${(-deepest * 5).toFixed(2)} cm below the smoothed surface`)
left.write(P2, N2, C2)

// ---- The right cortex: the mirror image, vertex for vertex by position -----------------------------

const right = meshOf('cortex_r')
const key = (x, y, z) => `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`
const byPlace = new Map()
for (let v = 0; v < left.n; v++)
  if (patch[v] || nbr[v].some((w) => patch[w])) byPlace.set(key(left.P[v * 3], left.P[v * 3 + 1], left.P[v * 3 + 2]), v)
const RP = Float64Array.from(right.P)
const RN = Float64Array.from(right.N)
const RC = Float64Array.from(right.C)
let mirrored = 0
for (let r = 0; r < right.n; r++) {
  const v = byPlace.get(key(-right.P[r * 3], right.P[r * 3 + 1], right.P[r * 3 + 2]))
  if (v === undefined) continue
  RP[r * 3] = -P2[v * 3]
  RP[r * 3 + 1] = P2[v * 3 + 1]
  RP[r * 3 + 2] = P2[v * 3 + 2]
  RN[r * 3] = -N2[v * 3]
  RN[r * 3 + 1] = N2[v * 3 + 1]
  RN[r * 3 + 2] = N2[v * 3 + 2]
  RC.set(C2.subarray(v * 4, v * 4 + 4), r * 4)
  mirrored++
}
console.log(`Right cortex: ${mirrored} of ${byPlace.size} vertices mirrored`)
if (mirrored < byPlace.size * 0.98)
  throw new Error('The right cortex is not a mirror of the left here; nothing written.')
right.write(RP, RN, RC)

await io.write(output, doc)
console.log(`Wrote ${output}`)
