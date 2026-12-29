/**
 * Stress estimate for one printed part: small cubes, solid walls around a weak infill core, linear elastic plastic.
 * Ported from projects/printing/golf-bag-wall-mount/revisions/v002/work/sim/fea.py, with supports and loads picked on the surface.
 */
import { boundsOf, buildMesh, growRegion, pointTriangle, refine, volumeOf, type Mesh, type Region, type Vec3 } from './mesh.ts'
import { Multigrid, type Spring } from './multigrid.ts'

export interface Support extends Region {
  /** fixed: held in every direction. push: rests against something that can push back but not hold on. */
  kind: 'fixed' | 'push'
}

export interface Setup {
  v: 1
  supports: Support[]
  load: Region & { kg: number; down: Vec3 }
  print: PrintSettings
  limits: Limits
}

export interface PrintSettings {
  mode: Mode
  /** Solid wall thickness in mm. null: solid all the way through. */
  wall: number | null
  /** Stiffness of the infill compared with solid plastic. */
  core: number
}

export interface Limits {
  /** MPa, long-term, along the layers and across them. */
  along: number
  across: number
}

export type Mode = 'balanced' | 'strong' | 'fast' | 'solid'

/** Walls from the loop counts in P1P.md. Infill stiffness is an estimate: 15% gyroid as in fea.py, the others scaled from it. */
export const MODES: Record<Mode, { label: string; wall: number | null; core: number }> = {
  balanced: { label: 'Balanced: 3 walls, 15% infill', wall: 1.29, core: 0.03 },
  strong: { label: 'Strong: 6 walls, 25% infill', wall: 2.64, core: 0.07 },
  fast: { label: 'Fast: 2 walls, 12% infill', wall: 0.84, core: 0.02 },
  solid: { label: 'Solid plastic', wall: null, core: 1 },
}
export const PLA_LIMITS: Limits = { along: 20, across: 10 }

/** What the estimate leaves out. Shown with every result. */
export const LEFT_OUT = [
  'slow sagging over months, and heat',
  'drops, knocks and repeated loading',
  'screws, wall anchors, glue and whatever the part is attached to',
  'the whole thing tipping over',
  'print flaws, such as a weak layer',
]

export interface GridResult {
  cell: number
  cells: number
  volumeError: number
  /** MPa, with the smallest hot spots and the marked spots themselves left out. */
  along: number
  across: number
  alongAt: Vec3
  acrossAt: Vec3
  /** Largest movement anywhere, and the average where the load sits, in mm. */
  movement: number
  loadMovement: number
  /** Total push of each support on the part, in newtons, in the file's axes. */
  reactions: Vec3[]
  /** How far the support forces are from carrying the load exactly, as a share of it. */
  imbalance: number
  /** Force from "can only push" supports that pull, as a share of the load. */
  pull: number
}

export interface StressResult {
  v: 1
  /** Settled: both grids agree within 15%. Without that there is no margin to quote. */
  settled: boolean
  disagreement: number
  loadN: number
  /** Limit divided by stress, whichever direction is worse. null when not settled. */
  margin: number | null
  governs: 'along' | 'across'
  fine: GridResult
  coarse: GridResult
  leftOut: string[]
}

export interface Field {
  /** Refined triangles, their movement, and the share of the limit reached at each corner. */
  pos: Float32Array
  move: Float32Array
  load: Float32Array
}

const E0 = 2800 // short-term stiffness of PLA in MPa, and its Poisson ratio
const NU = 0.35
const G = 9.81
export const SETTLED = 0.15

type Progress = (share: number, text: string) => void

export function runStress(pos: Float32Array, setup: Setup, progress: Progress = () => {}, cells = 35_000): { result: StressResult; field: Field } {
  check(setup)
  const mesh = buildMesh(pos)
  if (mesh.openEdges) throw new Error(`This mesh has ${mesh.openEdges} open edges, so inside and outside are not clear. Repair the part first.`)
  const volume = volumeOf(pos)
  if (!(volume > 0)) throw new Error('This mesh is inside out or flat.')
  const h = Math.cbrt(volume / cells)
  // Marked spots are left out of the peak: a hard edge there reads higher the finer the grid. Both grids leave out the same area.
  const skip = h * 1.4 * 1.5
  const coarse = solveGrid(mesh, volume, setup, h * 1.4, skip, (s, t) => progress(s * 0.25, t))
  const fine = solveGrid(mesh, volume, setup, h, skip, (s, t) => progress(0.25 + s * 0.75, t), coarse.resting)
  const off = (k: 'along' | 'across') => Math.abs(fine.out[k] - coarse.out[k]) / Math.max(fine.out[k], coarse.out[k], 1e-9)
  const reached = (k: 'along' | 'across') => fine.out[k] / setup.limits[k]
  const governs = reached('along') >= reached('across') ? 'along' : 'across'
  // The direction far from its limit does not have to settle.
  const other = governs === 'along' ? 'across' : 'along'
  const matters = Math.max(reached(other), coarse.out[other] / setup.limits[other]) > reached(governs) / 2
  const disagreement = Math.max(off(governs), matters ? off(other) : 0)
  const settled = disagreement <= SETTLED
  const result: StressResult = {
    v: 1,
    settled,
    disagreement,
    loadN: setup.load.kg * G,
    margin: settled ? 1 / reached(governs) : null,
    governs,
    fine: fine.out,
    coarse: coarse.out,
    leftOut: LEFT_OUT,
  }
  return { result, field: fine.field(refine(pos, Math.max(fine.out.cell * 2.5, 1))) }
}

function check(s: Setup) {
  const num = (v: unknown, lo: number, hi: number) => typeof v === 'number' && v >= lo && v <= hi
  if (s.v !== 1) throw new Error('Unknown stress test format')
  if (!s.supports.length) throw new Error('Mark at least one place that holds the part.')
  if (!num(s.load.kg, 0.001, 1000)) throw new Error('Give a load between 0.001 and 1000 kg.')
  if (Math.abs(Math.hypot(...s.load.down) - 1) > 0.01) throw new Error('Choose which way is down.')
  if (!num(s.limits.along, 0.1, 1000) || !num(s.limits.across, 0.1, 1000)) throw new Error('Limits must be between 0.1 and 1000 MPa.')
  if (s.print.wall !== null && !num(s.print.wall, 0.2, 100)) throw new Error('Wall thickness must be at least 0.2 mm.')
  if (!num(s.print.core, 0.001, 1)) throw new Error('Infill stiffness must be between 0.001 and 1.')
}

// ------------------------------------------------------------------ cubes
interface Grid {
  n: Vec3
  lo: Vec3
  s: Vec3
  solid: Uint8Array
}

/** Fills the part with cells, by counting surface crossings along Z. */
function voxels(pos: Float32Array, h: number): Grid {
  const { min: lo, max: hi } = boundsOf(pos)
  const n = [0, 1, 2].map((k) => Math.max(1, Math.round((hi[k] - lo[k]) / h))) as Vec3
  const s = [0, 1, 2].map((k) => (hi[k] - lo[k]) / n[k]) as Vec3
  const solid = new Uint8Array(n[0] * n[1] * n[2])
  const X = (i: number) => lo[0] + (i + 0.5) * s[0] + 1.3e-5 // off the grid, so no ray runs along an edge
  const Y = (j: number) => lo[1] + (j + 0.5) * s[1] + 1.7e-5
  for (let p = 0; p < pos.length; p += 9) {
    const ax = pos[p], ay = pos[p + 1], az = pos[p + 2], bx = pos[p + 3], by = pos[p + 4], bz = pos[p + 5], dx = pos[p + 6], dy = pos[p + 7], dz = pos[p + 8]
    const det = (bx - ax) * (dy - ay) - (dx - ax) * (by - ay)
    if (Math.abs(det) < 1e-12) continue
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, dx) - X(0)) / s[0])), i1 = Math.min(n[0] - 1, Math.floor((Math.max(ax, bx, dx) - X(0)) / s[0]))
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, dy) - Y(0)) / s[1])), j1 = Math.min(n[1] - 1, Math.floor((Math.max(ay, by, dy) - Y(0)) / s[1]))
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const x = X(i), y = Y(j)
        const u = ((x - ax) * (dy - ay) - (dx - ax) * (y - ay)) / det
        const w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det
        if (u < 0 || w < 0 || u + w > 1) continue
        const z = az + u * (bz - az) + w * (dz - az)
        const at = (i * n[1] + j) * n[2]
        for (let k = Math.max(0, Math.floor((z - lo[2]) / s[2] - 0.5) + 1); k < n[2]; k++) solid[at + k] ^= 1
      }
  }
  return { n, lo, s, solid }
}

/** Distance in mm from each solid cell's centre to the nearest empty cell's centre (the space around the part is empty). */
function depth({ n, s, solid }: Grid): Float64Array {
  const m = [n[0] + 2, n[1] + 2, n[2] + 2]
  const f = new Float64Array(m[0] * m[1] * m[2])
  for (let i = 0; i < n[0]; i++)
    for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) if (solid[(i * n[1] + j) * n[2] + k]) f[((i + 1) * m[1] + j + 1) * m[2] + k + 1] = 1e20
  const step = [m[1] * m[2], m[2], 1]
  const longest = Math.max(...m)
  const line = new Float64Array(longest), v = new Int32Array(longest), z = new Float64Array(longest + 1)
  // Exact distance, one axis at a time (Felzenszwalb and Huttenlocher).
  for (let a = 0; a < 3; a++) {
    const len = m[a], st = step[a], w = s[a] * s[a]
    for (let start = 0; start < f.length; start++) {
      if (Math.floor(start / st) % len) continue
      for (let q = 0; q < len; q++) line[q] = f[start + q * st]
      let k = 0
      v[0] = 0
      z[0] = -Infinity
      z[1] = Infinity
      for (let q = 1; q < len; q++) {
        let x: number
        for (;;) {
          x = (line[q] - line[v[k]] + w * (q * q - v[k] * v[k])) / (2 * w * (q - v[k]))
          if (x > z[k] || k === 0) break
          k--
        }
        if (x <= z[k]) x = z[k]
        k++
        v[k] = q
        z[k] = x
        z[k + 1] = Infinity
      }
      k = 0
      for (let q = 0; q < len; q++) {
        while (z[k + 1] < q) k++
        f[start + q * st] = line[v[k]] + w * (q - v[k]) ** 2
      }
    }
  }
  const out = new Float64Array(solid.length)
  for (let i = 0; i < n[0]; i++)
    for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) out[(i * n[1] + j) * n[2] + k] = Math.sqrt(f[((i + 1) * m[1] + j + 1) * m[2] + k + 1])
  return out
}

/** Stiffness of one cell (24 x 24) and its centre stress from corner movements (6 x 24), for stiffness 1. */
function element(s: Vec3): { K: Float64Array; S: Float64Array } {
  const D = Array.from({ length: 6 }, (_, i) => Array.from({ length: 6 }, (_, j) => (i < 3 && j < 3 ? (i === j ? 1 - NU : NU) : i === j ? (1 - 2 * NU) / 2 : 0) / ((1 + NU) * (1 - 2 * NU))))
  const C = Array.from({ length: 8 }, (_, i) => [i & 4 ? 1 : -1, i & 2 ? 1 : -1, i & 1 ? 1 : -1])
  const B = (p: number[]) => {
    const M = Array.from({ length: 6 }, () => new Float64Array(24))
    C.forEach((c, n) => {
      const g = [0, 1, 2].map((a) => (c[a] * [0, 1, 2].reduce((v, b) => (b === a ? v : v * (1 + c[b] * p[b])), 1)) / 4 / s[a])
      const [x, y, z] = g
      ;[[x, 0, 0], [0, y, 0], [0, 0, z], [y, x, 0], [0, z, y], [z, 0, x]].forEach((r, i) => r.forEach((v, a) => (M[i][3 * n + a] = v)))
    })
    return M
  }
  const q = 1 / Math.sqrt(3)
  const Bs = [-q, q].flatMap((a) => [-q, q].flatMap((b) => [-q, q].map((c) => B([a, b, c]))))
  const Bm = Bs[0].map((_, i) => Bs[0][i].map((_, j) => Bs.reduce((v, M) => v + M[i][j] / 8, 0)))
  const times = (M: Float64Array[]) => D.map((r) => new Float64Array(24).map((_, j) => r.reduce((v, d, k) => v + d * M[k][j], 0)))
  const K = new Float64Array(576)
  for (const full of Bs) {
    // Averaged volume change and mostly centre-point shear keep thin sections from reading too stiff.
    const M = full.map((r) => Float64Array.from(r))
    for (let j = 0; j < 24; j++) {
      const shift = (Bm[0][j] + Bm[1][j] + Bm[2][j] - full[0][j] - full[1][j] - full[2][j]) / 3
      for (let i = 0; i < 3; i++) M[i][j] += shift
      for (let i = 3; i < 6; i++) M[i][j] = 0.9 * Bm[i][j] + 0.1 * full[i][j]
    }
    const DM = times(M)
    for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) for (let k = 0; k < 6; k++) K[i * 24 + j] += (M[k][i] * DM[k][j] * s[0] * s[1] * s[2]) / 8
  }
  const S = new Float64Array(144)
  times(Bm).forEach((r, i) => S.set(r, i * 24))
  return { K, S }
}

// ------------------------------------------------------------------ one grid
function solveGrid(mesh: Mesh, volume: number, setup: Setup, h: number, skip: number, progress: Progress, guess?: Resting) {
  progress(0, 'Filling the part with cells')
  const grid = voxels(mesh.pos, h)
  const { n, lo, s, solid } = grid
  const cellVolume = s[0] * s[1] * s[2]
  let count = 0
  for (const v of solid) count += v
  const volumeError = (count * cellVolume) / volume - 1
  if (!count || Math.abs(volumeError) > 0.08 || !connected(grid, count)) throw new Error('The part is too thin or too detailed for this estimate. Test a simpler or thicker section.')

  const d = depth(grid)
  const small = Math.min(...s)
  const { wall, core } = setup.print
  // Share of each cell that is printed wall, so any cell size works.
  const cell = new Int32Array(count) // grid index of each solid cell
  const E = new Float64Array(count)
  const skin = new Float64Array(count)
  for (let i = 0, c = 0; i < solid.length; i++)
    if (solid[i]) {
      const share = wall === null ? 1 : Math.min(1, Math.max(0, (wall - (d[i] - small)) / small))
      cell[c] = i
      skin[c] = share > 0 ? E0 : E0 * core
      E[c++] = E0 * (share + (1 - share) * core)
    }

  // Corners shared between cells
  const N = [n[0] + 1, n[1] + 1, n[2] + 1]
  const node = new Int32Array(N[0] * N[1] * N[2]).fill(-1)
  const con = new Int32Array(count * 8)
  let nodes = 0
  const places: number[] = []
  const ijk = (g: number, a: number, b: number) => [Math.floor(g / (a * b)), Math.floor(g / b) % a, g % b]
  for (let c = 0; c < count; c++) {
    const [i, j, k] = ijk(cell[c], n[1], n[2])
    for (let q = 0; q < 8; q++) {
      const g = ((i + (q >> 2)) * N[1] + j + ((q >> 1) & 1)) * N[2] + k + (q & 1)
      if (node[g] < 0) {
        node[g] = nodes++
        places.push(lo[0] + (i + (q >> 2)) * s[0], lo[1] + (j + ((q >> 1) & 1)) * s[1], lo[2] + (k + (q & 1)) * s[2])
      }
      con[c * 8 + q] = node[g]
    }
  }
  const at = Float64Array.from(places)
  const shared = new Uint8Array(nodes)
  for (const i of con) shared[i]++
  const surface: number[] = []
  for (let i = 0; i < nodes; i++) if (shared[i] < 8) surface.push(i)

  // Marked spots
  const near = (r: Region, name: string) => {
    const spot = nodesNear(mesh, r, at, surface, Math.max(...s) * 0.95)
    if (spot.ids.length < 3) throw new Error(`${name} is too small for this estimate. Make the spot larger.`)
    return spot
  }
  const marked = new Uint8Array(nodes)
  const supports = setup.supports.map((p, i) => ({ ...near(p, `Support ${i + 1}`), kind: p.kind }))
  const load = near(setup.load, 'The load')
  const fixed = new Uint8Array(nodes)
  for (const p of supports)
    for (const i of p.ids) {
      marked[i] = 1
      if (p.kind === 'fixed') fixed[i] = 1
    }
  for (const i of load.ids) marked[i] = 1
  const W = setup.load.kg * G
  const f = new Float64Array(nodes * 3)
  for (const i of load.ids) for (let a = 0; a < 3; a++) f[i * 3 + a] += (W * setup.load.down[a]) / load.ids.length

  // Supports are stiff springs: three per corner where fixed, or one along the surface direction, on only while the part leans into it.
  const { K, S } = element(s)
  const stiff = E0 * small * 30
  const rows: { spring: Spring; push: boolean; of: number }[] = []
  const claimed = new Uint8Array(nodes)
  supports.forEach((p, k) => {
    if (p.kind !== 'fixed') return
    for (const i of p.ids) {
      if (claimed[i]) continue
      claimed[i] = 1
      for (let a = 0; a < 3; a++) rows.push({ spring: { at: [i * 3 + a], r: [1], k: stiff }, push: false, of: k })
    }
  })
  supports.forEach((p, k) => {
    if (p.kind !== 'push') return
    p.ids.forEach((i, q) => !fixed[i] && rows.push({ spring: { at: [i * 3, i * 3 + 1, i * 3 + 2], r: p.dirs.slice(q * 3, q * 3 + 3), k: stiff }, push: true, of: k }))
  })
  const pushing = rows.filter((r) => r.push)
  refuseIfLoose(at, fixed, pushing.map((r) => r.spring.at[0] / 3), pushing.flatMap((r) => r.spring.r), f)

  const weak = fixed.includes(1) ? 0 : (E0 * small * 1e-4) / nodes // stops harmless sliding, such as along a rail; what it carries is checked below
  progress(0.05, 'Preparing')
  const grids = new Multigrid(n, cell, con, nodes, node, K, E, weak)
  const u = new Float64Array(nodes * 3)
  const lean = ({ spring: { at, r } }: (typeof rows)[number]) => at.reduce((v, o, a) => v + u[o] * r[a], 0)
  let on = guess ? rows.filter((r) => !r.push || guess(r.of, at.subarray(r.spring.at[0], r.spring.at[0] + 3))) : rows
  const text = `Solving ${count.toLocaleString('en-US')} cells`
  const solve = (tolerance: number, from: number, to: number) => {
    if (grids.solve(f, u, tolerance, (x) => progress(from + (to - from) * x, text)) < 0) throw new Error(SLIPS)
  }
  grids.setSprings(on.map((r) => r.spring))
  // First find which corners rest against something, roughly, then solve closely.
  for (let round = 0; pushing.length; round++) {
    const from = 0.1 + 0.7 * (round / (round + 2))
    solve(1e-3, from, 0.1 + 0.7 * ((round + 1) / (round + 3)))
    const now = rows.filter((r) => !r.push || lean(r) > 0)
    const was = new Set(on)
    const changed = now.filter((r) => !was.has(r)).length + on.length - now.filter((r) => was.has(r)).length
    if (!changed || (round > 12 && changed <= pushing.length * 0.01)) break
    if (round === 30) throw new Error('The resting spots never settled. Check that the part would stay put, or fix one of them.')
    if (!now.length) throw new Error(SLIPS)
    on = now
    grids.setSprings(on.map((r) => r.spring))
  }
  solve(1e-5, 0.8, 0.95)

  // Do the supports carry the load?
  const reactions = supports.map((): Vec3 => [0, 0, 0])
  const total: Vec3 = [0, 0, 0]
  let pull = 0
  for (const r of on) {
    const p = r.spring.k * lean(r)
    if (r.push && p < 0) pull -= p
    r.spring.at.forEach((o, a) => (reactions[r.of][o % 3] -= p * r.spring.r[a]))
  }
  for (const r of reactions) for (let a = 0; a < 3; a++) total[a] += r[a]
  const imbalance = Math.hypot(...total.map((v, a) => v + W * setup.load.down[a])) / W
  let movement = 0
  for (let i = 0; i < nodes; i++) movement = Math.max(movement, Math.hypot(u[i * 3], u[i * 3 + 1], u[i * 3 + 2]))
  if (!Number.isFinite(movement) || imbalance > 0.01) throw new Error(SLIPS)
  let loadMovement = 0
  for (const i of load.ids) for (let a = 0; a < 3; a++) loadMovement += (u[i * 3 + a] * setup.load.down[a]) / load.ids.length

  // Stress in the plastic itself. The centre of a cell misses the most bent plastic at the surface, by a third where a wall is
  // three cells thick, so each cell also counts how its stretch differs from corner to corner.
  progress(0.97, 'Working out the stress')
  const along = new Float64Array(count)
  const across = new Float64Array(count)
  const share = new Float64Array(nodes) // of the limit, averaged over the cells that meet at a corner
  const t = new Float64Array(6)
  for (let c = 0; c < count; c++) {
    t.fill(0)
    for (let q = 0; q < 24; q++) {
      const x = u[con[c * 8 + ((q / 3) | 0)] * 3 + (q % 3)] * skin[c]
      for (let i = 0; i < 6; i++) t[i] += S[i * 24 + q] * x
    }
    // Stretch along each axis differs over the cell only with the other two axes: the average of its four edges against each edge.
    for (let q = 0; q < 8; q++) {
      const e = con[c * 8 + q] * 3
      const x = [0, 1, 2].map((a) => {
        const bit = 4 >> a
        const stretch = (o: number) => u[con[c * 8 + (o | bit)] * 3 + a] - u[con[c * 8 + (o & ~bit)] * 3 + a]
        let mean = 0
        for (let o = 0; o < 8; o++) mean += stretch(o) / 8
        return t[a] + (skin[c] * (stretch(q) - mean)) / s[a]
      })
      const slide = t[3] ** 2 + t[4] ** 2 + t[5] ** 2
      const one = Math.sqrt(((x[0] - x[1]) ** 2 + (x[1] - x[2]) ** 2 + (x[2] - x[0]) ** 2) / 2 + 3 * slide)
      // Layers are stacked along Z: pull and slide between them. Pressing them together does no harm.
      const two = Math.max(0, x[2] / 2 + Math.sqrt((x[2] / 2) ** 2 + t[4] ** 2 + t[5] ** 2))
      along[c] = Math.max(along[c], one)
      across[c] = Math.max(across[c], two)
      share[e / 3] += Math.max(one / setup.limits.along, two / setup.limits.across) / shared[e / 3]
    }
  }
  const counted = farFrom(marked, at, cell, grid, skip)
  const spot = Math.max(1, Math.round(Math.max(volume * 0.0002, cellVolume) / cellVolume))
  const centre = (c: number): Vec3 => {
    const g = ijk(cell[c], n[1], n[2])
    return [0, 1, 2].map((a) => Math.round((lo[a] + (g[a] + 0.5) * s[a]) * 10) / 10) as Vec3
  }
  const peak = (v: Float64Array): { value: number; at: Vec3 } => {
    const order = counted.toSorted((a, b) => v[b] - v[a])
    if (!order.length) throw new Error('The marked spots cover the whole part. Make them smaller.')
    return { value: v[order[Math.min(spot, order.length) - 1]], at: centre(order[0]) }
  }
  const pa = peak(along)
  const pc = peak(across)
  const out: GridResult = {
    cell: h, cells: count, volumeError, along: pa.value, across: pc.value, alongAt: pa.at, acrossAt: pc.at,
    movement, loadMovement, reactions, imbalance, pull: pull / W,
  }
  progress(1, 'Done')

  /** Carries the answer from the cells to the corners of a surface mesh. */
  const field = (pos: Float32Array): Field => {
    const move = new Float32Array(pos.length)
    const load = new Float32Array(pos.length / 3)
    for (let v = 0; v < load.length; v++) {
      const g = [0, 1, 2].map((a) => (pos[v * 3 + a] - lo[a]) / s[a])
      for (let r = 1; r < 5; r++) {
        let sum = 0, l = 0, x = 0, y = 0, z = 0
        const from = g.map((q) => Math.floor(q) - r + 1)
        for (let i = Math.max(0, from[0]); i <= Math.min(N[0] - 1, from[0] + 2 * r - 1); i++)
          for (let j = Math.max(0, from[1]); j <= Math.min(N[1] - 1, from[1] + 2 * r - 1); j++)
            for (let k = Math.max(0, from[2]); k <= Math.min(N[2] - 1, from[2] + 2 * r - 1); k++) {
              const o = node[(i * N[1] + j) * N[2] + k]
              if (o < 0) continue
              const w = 1 / (0.05 + (i - g[0]) ** 2 + (j - g[1]) ** 2 + (k - g[2]) ** 2)
              sum += w
              l += w * share[o]
              x += w * u[o * 3]
              y += w * u[o * 3 + 1]
              z += w * u[o * 3 + 2]
            }
        if (!sum) continue
        load[v] = l / sum
        move.set([x / sum, y / sum, z / sum], v * 3)
        break
      }
    }
    return { pos, move, load }
  }
  /** Whether the part rests on a support at the corner nearest to a place. */
  const kept = new Set(on)
  const resting: Resting = (of, [x, y, z]) => {
    let best = Infinity
    let yes = true
    for (const r of pushing) {
      const i = r.spring.at[0]
      const d = r.of === of ? (at[i] - x) ** 2 + (at[i + 1] - y) ** 2 + (at[i + 2] - z) ** 2 : Infinity
      if (d < best) [best, yes] = [d, kept.has(r)]
    }
    return yes
  }
  return { out, field, resting }
}

type Resting = (support: number, place: Float64Array) => boolean

const SLIPS = 'The part would slide, turn or fall with these supports. Mark every place that holds it, or set one to Fixed.'

/** Refuses a part that can still move under this load, before spending time on it. */
function refuseIfLoose(at: Float64Array, fixed: Uint8Array, ids: number[], dirs: number[], f: Float64Array) {
  if (fixed.includes(1)) return // a fixed spot covers at least three corners
  // Each push is worth one row over the six ways a stiff body can move.
  let size = 0
  const mid = [0, 1, 2].map((a) => ids.reduce((v, i) => v + at[i * 3 + a], 0) / ids.length)
  for (const i of ids) size = Math.max(size, Math.hypot(at[i * 3] - mid[0], at[i * 3 + 1] - mid[1], at[i * 3 + 2] - mid[2]))
  const row = (i: number, d: number[]) => {
    const r = [0, 1, 2].map((a) => (at[i * 3 + a] - mid[a]) / (size || 1))
    return [...d, r[1] * d[2] - r[2] * d[1], r[2] * d[0] - r[0] * d[2], r[0] * d[1] - r[1] * d[0]]
  }
  const M = Array.from({ length: 6 }, () => new Array<number>(6).fill(0))
  ids.forEach((i, k) => {
    const r = row(i, dirs.slice(k * 3, k * 3 + 3))
    for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) M[a][b] += (r[a] * r[b]) / ids.length
  })
  const g = new Array<number>(6).fill(0)
  for (let i = 0; i < fixed.length; i++) {
    if (!f[i * 3] && !f[i * 3 + 1] && !f[i * 3 + 2]) continue
    row(i, [f[i * 3], f[i * 3 + 1], f[i * 3 + 2]]).forEach((v, a) => (g[a] += v))
  }
  const eps = 1e-7
  const A = M.map((r, a) => [...r.map((v, b) => v + (a === b ? eps : 0)), g[a]])
  for (let c = 0; c < 6; c++) {
    const p = [c, 1, 2, 3, 4, 5].filter((i) => i >= c).reduce((b, i) => (Math.abs(A[i][c]) > Math.abs(A[b][c]) ? i : b), c)
    ;[A[c], A[p]] = [A[p], A[c]]
    for (let i = 0; i < 6; i++) if (i !== c) for (let j = 6, k = A[i][c] / A[c][c]; j >= c; j--) A[i][j] -= k * A[c][j]
  }
  const x = A.map((r, i) => r[6] / r[i])
  const left = Math.hypot(...x.map((v) => v * eps)) // what no support takes up
  if (left > 0.01 * Math.hypot(...g)) throw new Error(SLIPS)
}

function connected({ n, solid }: Grid, count: number): boolean {
  const seen = new Uint8Array(solid.length)
  const list = [solid.indexOf(1)]
  seen[list[0]] = 1
  for (let q = 0; q < list.length; q++) {
    const g = list[q]
    const k = g % n[2], j = Math.floor(g / n[2]) % n[1], i = Math.floor(g / n[2] / n[1])
    const go = (ok: boolean, o: number) => {
      if (!ok || !solid[o] || seen[o]) return
      seen[o] = 1
      list.push(o)
    }
    go(k > 0, g - 1)
    go(k < n[2] - 1, g + 1)
    go(j > 0, g - n[2])
    go(j < n[1] - 1, g + n[2])
    go(i > 0, g - n[1] * n[2])
    go(i < n[0] - 1, g + n[1] * n[2])
  }
  return list.length > count * 0.995
}

/** Surface corners within `reach` of a marked spot, with the outward direction of the face there. */
function nodesNear(mesh: Mesh, region: Region, at: Float64Array, surface: number[], reach: number): { ids: number[]; dirs: number[] } {
  const { pos, normals } = mesh
  const tris = growRegion(mesh, region)
  const [x, y, z] = region.point
  const max = (region.radius ?? Infinity) + 1e-6
  const box = new Float64Array(tris.length * 6)
  tris.forEach((t, q) => {
    for (let a = 0; a < 3; a++) {
      const p = t * 9 + a
      box[q * 6 + a] = Math.min(pos[p], pos[p + 3], pos[p + 6]) - reach
      box[q * 6 + 3 + a] = Math.max(pos[p], pos[p + 3], pos[p + 6]) + reach
    }
  })
  const ids: number[] = []
  const dirs: number[] = []
  for (const i of surface) {
    const px = at[i * 3], py = at[i * 3 + 1], pz = at[i * 3 + 2]
    const off = [px - x, py - y, pz - z]
    if (region.band != null) off[region.band] = 0
    if (Math.hypot(...off) > max + reach / 2) continue
    let best = reach
    let hit = -1
    for (let q = 0, b = 0; q < tris.length; q++, b += 6) {
      if (px < box[b] || py < box[b + 1] || pz < box[b + 2] || px > box[b + 3] || py > box[b + 4] || pz > box[b + 5]) continue
      const d = pointTriangle(px, py, pz, pos, tris[q] * 9)
      if (d < best) {
        best = d
        hit = tris[q]
      }
    }
    if (hit < 0) continue
    ids.push(i)
    dirs.push(normals[hit * 3], normals[hit * 3 + 1], normals[hit * 3 + 2])
  }
  return { ids, dirs }
}

/** Cells further than `skip` mm from every marked corner. */
function farFrom(marked: Uint8Array, at: Float64Array, cell: Int32Array, { n, lo, s }: Grid, skip: number): number[] {
  const near = new Uint8Array(n[0] * n[1] * n[2])
  const r = s.map((v) => Math.ceil(skip / v) + 1)
  for (let i = 0; i < marked.length; i++) {
    if (!marked[i]) continue
    const c = [0, 1, 2].map((a) => Math.round((at[i * 3 + a] - lo[a]) / s[a]))
    for (let x = Math.max(0, c[0] - r[0]); x < Math.min(n[0], c[0] + r[0]); x++)
      for (let y = Math.max(0, c[1] - r[1]); y < Math.min(n[1], c[1] + r[1]); y++)
        for (let z = Math.max(0, c[2] - r[2]); z < Math.min(n[2], c[2] + r[2]); z++)
          if (Math.hypot((x + 0.5 - c[0]) * s[0], (y + 0.5 - c[1]) * s[1], (z + 0.5 - c[2]) * s[2]) < skip) near[(x * n[1] + y) * n[2] + z] = 1
  }
  const out: number[] = []
  for (let c = 0; c < cell.length; c++) if (!near[cell[c]]) out.push(c)
  return out
}
