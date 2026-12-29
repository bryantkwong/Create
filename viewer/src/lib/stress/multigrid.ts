/**
 * Solves K u = f on a grid of cells. Plain conjugate gradients need thousands of steps on thin parts, so each step is helped by
 * the same problem on ever coarser grids (a V-cycle). Coarse stiffness is built from the fine cells, never re-measured.
 */

/** A stiff spring: k (r . x) r, where r has a few entries. Every support is a set of these. */
export interface Spring {
  at: number[]
  r: number[]
  k: number
}

interface Level {
  dims: number[]
  /** Grid index and eight corners of each cell. */
  cell: Int32Array
  con: Int32Array
  nodes: number
  /** One shared matrix scaled per cell on the finest level, one matrix per cell on the others. */
  K: Float64Array
  E: Float64Array | null
  /** For each corner, up to eight corners of the next grid and their shares. */
  up: Int32Array
  share: Float64Array
  // Set for each group of active supports
  springs: Spring[]
  inverse: Float64Array
  top: number
  // Scratch space
  x: Float64Array
  b: Float64Array
  r: Float64Array
  d: Float64Array
  t: Float64Array
}

const DENSE = 1300 // solve directly below this many unknowns

export class Multigrid {
  private levels: Level[] = []
  private factor = new Float64Array(0)
  private size = 0
  private weak: number
  private blocks: Float64Array

  constructor(dims: number[], cell: Int32Array, con: Int32Array, nodes: number, node: Int32Array, K: Float64Array, E: Float64Array, weak: number) {
    this.weak = weak
    this.blocks = split(K)
    let level = this.level(dims, cell, con, nodes, K, E)
    let index = node
    this.levels.push(level)
    while (level.nodes * 3 > DENSE && Math.max(...level.dims) > 2) {
      const next = this.coarsen(level, index)
      this.levels.push(next.level)
      level = next.level
      index = next.index
    }
  }

  private level(dims: number[], cell: Int32Array, con: Int32Array, nodes: number, K: Float64Array, E: Float64Array | null): Level {
    const v = () => new Float64Array(nodes * 3)
    return { dims, cell, con, nodes, K, E, up: new Int32Array(0), share: new Float64Array(0), springs: [], inverse: v(), top: 1, x: v(), b: v(), r: v(), d: v(), t: v() }
  }

  private coarsen(fine: Level, index: Int32Array): { level: Level; index: Int32Array } {
    const n = fine.dims
    const m = n.map((v) => Math.ceil(v / 2))
    const N = n.map((v) => v + 1)
    const M = m.map((v) => v + 1)
    const where = new Int32Array(m[0] * m[1] * m[2]).fill(-1)
    const cells: number[] = []
    const parent = new Int32Array(fine.cell.length)
    const child = new Uint8Array(fine.cell.length)
    fine.cell.forEach((g, c) => {
      const k = g % n[2], j = Math.floor(g / n[2]) % n[1], i = Math.floor(g / n[2] / n[1])
      const o = ((i >> 1) * m[1] + (j >> 1)) * m[2] + (k >> 1)
      if (where[o] < 0) where[o] = cells.push(o) - 1
      parent[c] = where[o]
      child[c] = ((i & 1) << 2) | ((j & 1) << 1) | (k & 1)
    })
    const out = new Int32Array(M[0] * M[1] * M[2]).fill(-1)
    const con = new Int32Array(cells.length * 8)
    let nodes = 0
    cells.forEach((g, c) => {
      const k = g % m[2], j = Math.floor(g / m[2]) % m[1], i = Math.floor(g / m[2] / m[1])
      for (let q = 0; q < 8; q++) {
        const o = ((i + (q >> 2)) * M[1] + j + ((q >> 1) & 1)) * M[2] + k + (q & 1)
        if (out[o] < 0) out[o] = nodes++
        con[c * 8 + q] = out[o]
      }
    })
    // Corners of the coarse cell, as seen from each corner of each of its eight children.
    const P = Array.from({ length: 8 }, (_, q) =>
      Array.from({ length: 8 }, (_, a) =>
        Array.from({ length: 8 }, (_, b) => [2, 1, 0].reduce((v, s) => {
          const p = (((q >> s) & 1) + ((a >> s) & 1)) / 2
          return v * ((b >> s) & 1 ? p : 1 - p)
        }, 1)),
      ),
    )
    const K = new Float64Array(cells.length * 576)
    const add = (q: number, from: Float64Array, start: number, scale: number, to: Float64Array, at: number) => {
      const half = new Float64Array(576)
      for (let a = 0; a < 8; a++)
        for (let b = 0; b < 8; b++) {
          const w = P[q][a][b]
          if (w) for (let s = 0; s < 3; s++) for (let j = 0; j < 24; j++) half[(b * 3 + s) * 24 + j] += w * scale * from[start + (a * 3 + s) * 24 + j]
        }
      for (let a = 0; a < 8; a++)
        for (let b = 0; b < 8; b++) {
          const w = P[q][a][b]
          if (w) for (let s = 0; s < 3; s++) for (let i = 0; i < 24; i++) to[at + i * 24 + b * 3 + s] += w * half[i * 24 + a * 3 + s]
        }
    }
    if (fine.E) {
      const T = Array.from({ length: 8 }, (_, q) => {
        const t = new Float64Array(576)
        add(q, fine.K, 0, 1, t, 0)
        return t
      })
      for (let c = 0; c < parent.length; c++) for (let i = 0, t = T[child[c]], o = parent[c] * 576, e = fine.E[c]; i < 576; i++) K[o + i] += e * t[i]
    } else for (let c = 0; c < parent.length; c++) add(child[c], fine.K, c * 576, 1, K, parent[c] * 576)

    fine.up = new Int32Array(fine.nodes * 8)
    fine.share = new Float64Array(fine.nodes * 8)
    for (let g = 0; g < index.length; g++) {
      const a = index[g]
      if (a < 0) continue
      const k = g % N[2], j = Math.floor(g / N[2]) % N[1], i = Math.floor(g / N[2] / N[1])
      const seen = new Map<number, number>()
      for (let q = 0; q < 8; q++) {
        const o = ((((i + (q >> 2)) >> 1) * M[1] + ((j + ((q >> 1) & 1)) >> 1)) * M[2]) + ((k + (q & 1)) >> 1)
        seen.set(out[o], (seen.get(out[o]) ?? 0) + 1 / 8)
      }
      let q = a * 8
      for (const [o, w] of seen) {
        fine.up[q] = o
        fine.share[q++] = w
      }
    }
    return { level: this.level(m, Int32Array.from(cells), con, nodes, K, null), index: out }
  }

  /** Changes which springs are active. */
  setSprings(springs: Spring[]) {
    let now = springs
    this.levels.forEach((l, i) => {
      l.springs = now
      const diagonal = new Float64Array(l.nodes * 3).fill(this.weak * 8 ** i)
      for (let c = 0; c < l.cell.length; c++)
        for (let q = 0; q < 24; q++) diagonal[l.con[c * 8 + ((q / 3) | 0)] * 3 + (q % 3)] += l.E ? l.E[c] * l.K[q * 25] : l.K[c * 576 + q * 25]
      for (const s of now) s.at.forEach((o, a) => (diagonal[o] += s.k * s.r[a] ** 2))
      for (let o = 0; o < diagonal.length; o++) l.inverse[o] = 1 / diagonal[o]
      if (i === this.levels.length - 1) return
      // Largest stretch of the scaled matrix, for the smoother
      const v = l.x
      for (let o = 0; o < v.length; o++) v[o] = Math.sin(o * 12.9898) // any mixed start will do
      let top = 1
      for (let step = 0; step < 12; step++) {
        const size = Math.sqrt(dot(v, v))
        for (let o = 0; o < v.length; o++) v[o] /= size
        this.multiply(l, v, l.t, i)
        for (let o = 0; o < v.length; o++) v[o] = l.t[o] * l.inverse[o]
        top = Math.sqrt(dot(v, v))
      }
      l.top = top * 1.15
      now = now.map((s) => {
        const sum = new Map<number, number>()
        s.at.forEach((o, a) => {
          const n = Math.floor(o / 3)
          for (let q = n * 8; q < n * 8 + 8; q++) if (l.share[q]) sum.set(l.up[q] * 3 + (o % 3), (sum.get(l.up[q] * 3 + (o % 3)) ?? 0) + l.share[q] * s.r[a])
        })
        return { at: [...sum.keys()], r: [...sum.values()], k: s.k }
      })
    })
    this.factorize()
  }

  private multiply(l: Level, x: Float64Array, y: Float64Array, depth: number) {
    const weak = this.weak * 8 ** depth
    for (let i = 0; i < x.length; i++) y[i] = weak * x[i]
    if (l.E) applyShared(this.blocks, l.con, l.E, x, y)
    else apply(l.K, l.con, x, y)
    for (const { at, r, k } of l.springs) {
      let v = 0
      for (let a = 0; a < at.length; a++) v += r[a] * x[at[a]]
      v *= k
      for (let a = 0; a < at.length; a++) y[at[a]] += v * r[a]
    }
  }

  private factorize() {
    const l = this.levels[this.levels.length - 1]
    const n = (this.size = l.nodes * 3)
    const A = (this.factor = new Float64Array(n * n))
    for (let c = 0; c < l.cell.length; c++)
      for (let i = 0; i < 24; i++) {
        const row = (l.con[c * 8 + ((i / 3) | 0)] * 3 + (i % 3)) * n
        for (let j = 0; j < 24; j++) A[row + l.con[c * 8 + ((j / 3) | 0)] * 3 + (j % 3)] += l.E ? l.E[c] * l.K[i * 24 + j] : l.K[c * 576 + i * 24 + j]
      }
    for (const { at, r, k } of l.springs) for (let a = 0; a < at.length; a++) for (let b = 0; b < at.length; b++) A[at[a] * n + at[b]] += k * r[a] * r[b]
    let most = 0
    for (let i = 0; i < n; i++) most = Math.max(most, A[i * n + i])
    for (let i = 0; i < n; i++) A[i * n + i] += this.weak * 8 ** (this.levels.length - 1) + most * 1e-12
    for (let j = 0; j < n; j++) {
      for (let i = j; i < n; i++) {
        let v = A[i * n + j]
        for (let k = 0; k < j; k++) v -= A[i * n + k] * A[j * n + k]
        if (i === j) A[j * n + j] = Math.sqrt(Math.max(v, most * 1e-14))
        else A[i * n + j] = v / A[j * n + j]
      }
    }
  }

  /** One round of smoothing, coarser grids, smoothing: a good guess at x for A x = b. */
  private cycle(i: number, b: Float64Array, x: Float64Array) {
    const l = this.levels[i]
    if (i === this.levels.length - 1) {
      const n = this.size
      const A = this.factor
      for (let r = 0; r < n; r++) {
        let v = b[r]
        for (let k = 0; k < r; k++) v -= A[r * n + k] * x[k]
        x[r] = v / A[r * n + r]
      }
      for (let r = n - 1; r >= 0; r--) {
        const v = (x[r] /= A[r * n + r])
        for (let k = 0; k < r; k++) x[k] -= A[r * n + k] * v
      }
      return
    }
    x.fill(0)
    this.smooth(l, i, b, x, true)
    this.multiply(l, x, l.t, i)
    const next = this.levels[i + 1]
    next.b.fill(0)
    for (let a = 0; a < l.nodes; a++)
      for (let q = a * 8; q < a * 8 + 8; q++) {
        const w = l.share[q]
        if (w) for (let s = 0; s < 3; s++) next.b[l.up[q] * 3 + s] += w * (b[a * 3 + s] - l.t[a * 3 + s])
      }
    this.cycle(i + 1, next.b, next.x)
    for (let a = 0; a < l.nodes; a++)
      for (let q = a * 8; q < a * 8 + 8; q++) {
        const w = l.share[q]
        if (w) for (let s = 0; s < 3; s++) x[a * 3 + s] += w * next.x[l.up[q] * 3 + s]
      }
    this.smooth(l, i, b, x, false)
  }

  /** Three Chebyshev steps on the short-range part of the error. */
  private smooth(l: Level, depth: number, b: Float64Array, x: Float64Array, zero: boolean) {
    const hi = l.top, lo = hi / 10
    const mid = (hi + lo) / 2, half = (hi - lo) / 2
    const { r, d, t, inverse } = l
    if (zero) r.set(b)
    else {
      this.multiply(l, x, t, depth)
      for (let i = 0; i < r.length; i++) r[i] = b[i] - t[i]
    }
    let rho = half / mid
    for (let i = 0; i < r.length; i++) d[i] = (r[i] * inverse[i]) / mid
    for (let step = 0; ; step++) {
      for (let i = 0; i < r.length; i++) x[i] += d[i]
      if (step === 2) return
      this.multiply(l, d, t, depth)
      const next = 1 / ((2 * mid) / half - rho)
      for (let i = 0; i < r.length; i++) {
        r[i] -= t[i]
        d[i] = next * rho * d[i] + ((2 * next) / half) * r[i] * inverse[i]
      }
      rho = next
    }
  }

  /** Improves u until the forces balance to `tolerance`. Returns the steps taken, or -1 if it never settles. */
  solve(f: Float64Array, u: Float64Array, tolerance: number, tick: (share: number) => void): number {
    const l = this.levels[0]
    const n = f.length
    const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n)
    this.multiply(l, u, r, 0)
    for (let i = 0; i < n; i++) r[i] = f[i] - r[i]
    const goal = tolerance * Math.sqrt(dot(f, f))
    const first = Math.log(Math.max(Math.sqrt(dot(r, r)), goal * 1.01) / goal)
    let rz = 0
    for (let step = 0; step < 600; step++) {
      const size = Math.sqrt(dot(r, r))
      if (size <= goal) return step
      if (!Number.isFinite(size)) return -1
      tick(Math.max(0, Math.min(1, 1 - Math.log(size / goal) / first)))
      this.cycle(0, r, z)
      const next = dot(r, z)
      const b = step ? next / rz : 0
      rz = next
      for (let i = 0; i < n; i++) p[i] = z[i] + b * p[i]
      this.multiply(l, p, q, 0)
      const a = rz / dot(p, q)
      for (let i = 0; i < n; i++) {
        u[i] += a * p[i]
        r[i] -= a * q[i]
      }
    }
    return -1
  }
}

function dot(a: Float64Array, b: Float64Array): number {
  let v = 0
  for (let i = 0; i < a.length; i++) v += a[i] * b[i]
  return v
}

/** y += K x with a matrix per cell. */
function apply(K: Float64Array, con: Int32Array, x: Float64Array, y: Float64Array) {
  const v = new Float64Array(24)
  for (let p = 0, r = 0; p < con.length; p += 8) {
    for (let q = 0; q < 8; q++) {
      const i = con[p + q] * 3
      v[q * 3] = x[i]
      v[q * 3 + 1] = x[i + 1]
      v[q * 3 + 2] = x[i + 2]
    }
    for (let q = 0; q < 8; q++) {
      const i = con[p + q] * 3
      for (let a = 0; a < 3; a++, r += 24) {
        let sum = 0
        for (let k = 0; k < 24; k += 4) sum += K[r + k] * v[k] + K[r + k + 1] * v[k + 1] + K[r + k + 2] * v[k + 2] + K[r + k + 3] * v[k + 3]
        y[i + a] += sum
      }
    }
  }
}

/**
 * A box is the same seen in a mirror along X, Y or Z. Written as sums and differences of its corners, its 24 x 24 matrix falls
 * apart into eight 3 x 3 ones, which makes the finest grid about four times faster.
 */
function split(K: Float64Array): Float64Array {
  const sign = (a: number, b: number) => ([0, 1, 1, 0, 1, 0, 0, 1][a & b] ? -1 : 1)
  const out = new Float64Array(72)
  for (let c = 0; c < 8; c++)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++) {
        let v = 0
        for (let p = 0; p < 8; p++) for (let q = 0; q < 8; q++) v += sign(p, c ^ (4 >> a)) * sign(q, c ^ (4 >> b)) * K[(p * 3 + a) * 24 + q * 3 + b]
        out[c * 9 + a * 3 + b] = v / 64
      }
  return out
}

/** Sums and differences of eight numbers, in place. */
function mix(v: Float64Array, o: number) {
  const a = v[o] + v[o + 1], b = v[o] - v[o + 1], c = v[o + 2] + v[o + 3], d = v[o + 2] - v[o + 3]
  const e = v[o + 4] + v[o + 5], f = v[o + 4] - v[o + 5], g = v[o + 6] + v[o + 7], h = v[o + 6] - v[o + 7]
  const i = a + c, j = b + d, k = a - c, l = b - d, m = e + g, n = f + h, p = e - g, q = f - h
  v[o] = i + m
  v[o + 1] = j + n
  v[o + 2] = k + p
  v[o + 3] = l + q
  v[o + 4] = i - m
  v[o + 5] = j - n
  v[o + 6] = k - p
  v[o + 7] = l - q
}

function applyShared(B: Float64Array, con: Int32Array, E: Float64Array, x: Float64Array, y: Float64Array) {
  const v = new Float64Array(24), w = new Float64Array(24)
  for (let c = 0, p = 0; c < E.length; c++, p += 8) {
    for (let q = 0; q < 8; q++) {
      const i = con[p + q] * 3
      v[q] = x[i]
      v[q + 8] = x[i + 1]
      v[q + 16] = x[i + 2]
    }
    mix(v, 0)
    mix(v, 8)
    mix(v, 16)
    const e = E[c]
    for (let k = 0, o = 0; k < 8; k++, o += 9) {
      const s = v[k ^ 4] * e, t = v[8 + (k ^ 2)] * e, u = v[16 + (k ^ 1)] * e
      w[k ^ 4] = B[o] * s + B[o + 1] * t + B[o + 2] * u
      w[8 + (k ^ 2)] = B[o + 3] * s + B[o + 4] * t + B[o + 5] * u
      w[16 + (k ^ 1)] = B[o + 6] * s + B[o + 7] * t + B[o + 8] * u
    }
    mix(w, 0)
    mix(w, 8)
    mix(w, 16)
    for (let q = 0; q < 8; q++) {
      const i = con[p + q] * 3
      y[i] += w[q]
      y[i + 1] += w[q + 8]
      y[i + 2] += w[q + 16]
    }
  }
}
