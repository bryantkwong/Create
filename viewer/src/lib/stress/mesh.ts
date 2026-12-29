/** Triangle meshes for the stress test. No dependencies and only erasable TypeScript: Node runs these files directly (tools/stress.mjs). */

export type Vec3 = [number, number, number]

export interface Mesh {
  /** x, y, z of each triangle's three corners, in the file's own coordinates (mm). */
  pos: Float32Array
  /** The triangle across each edge, or -1 where the mesh is open. Edge e runs from corner e to corner e + 1. */
  next: Int32Array
  /** Unit normals, one per triangle. */
  normals: Float32Array
  openEdges: number
}

/** A spot on the surface: the connected, smoothly joined triangles around `point`, no further than `radius` mm from it. */
export interface Region {
  point: Vec3
  normal: Vec3
  /** null takes the whole smooth face. */
  radius: number | null
  /** 0, 1 or 2: a band that runs on along X, Y or Z, like a strap or a rail, instead of a round spot. */
  band?: 0 | 1 | 2 | null
}

/** How far a triangle is from the middle of a region: sideways only, for a band. */
export function awayFrom(region: Region): (pos: Float32Array, p: number) => number {
  const [x, y, z] = region.point
  const { band } = region
  if (band == null) return (pos, p) => pointTriangle(x, y, z, pos, p)
  const at = [x, y, z]
  at[band] = 0
  const flat = new Float32Array(9)
  return (pos, p) => {
    for (let k = 0; k < 9; k++) flat[k] = k % 3 === band ? 0 : pos[p + k]
    return pointTriangle(at[0], at[1], at[2], flat, 0)
  }
}

export function parseStl(data: ArrayBuffer): Float32Array {
  const view = new DataView(data)
  const n = data.byteLength > 84 ? view.getUint32(80, true) : 0
  if (!n || data.byteLength !== 84 + 50 * n) throw new Error('Not a binary STL')
  const pos = new Float32Array(n * 9)
  for (let t = 0, at = 96; t < n; t++, at += 50) for (let k = 0; k < 9; k++) pos[t * 9 + k] = view.getFloat32(at + k * 4, true)
  return pos
}

export function buildMesh(pos: Float32Array): Mesh {
  const corners = pos.length / 3
  const tris = corners / 3
  // Same coordinates, same vertex.
  const size = 2 ** Math.ceil(Math.log2(corners * 2 + 2))
  const table = new Int32Array(size).fill(-1)
  const ids = new Int32Array(corners)
  const bits = new Int32Array(pos.buffer, pos.byteOffset, pos.length)
  for (let c = 0; c < corners; c++) {
    for (let k = 0; k < 3; k++) if (pos[c * 3 + k] === 0) pos[c * 3 + k] = 0 // -0 and 0 are the same place
    let h = hash(hash(bits[c * 3], bits[c * 3 + 1]), bits[c * 3 + 2]) & (size - 1)
    for (;;) {
      const o = table[h]
      if (o < 0) {
        table[h] = c
        ids[c] = c
        break
      }
      if (pos[o * 3] === pos[c * 3] && pos[o * 3 + 1] === pos[c * 3 + 1] && pos[o * 3 + 2] === pos[c * 3 + 2]) {
        ids[c] = o
        break
      }
      h = (h + 1) & (size - 1)
    }
  }
  const next = new Int32Array(corners).fill(-1)
  const chain = new Int32Array(corners).fill(-1)
  table.fill(-1)
  const end = (c: number) => (c % 3 === 2 ? c - 2 : c + 1)
  const flat = new Uint8Array(tris)
  let openEdges = 0
  for (let c = 0; c < corners; c++) {
    const t = (c / 3) | 0
    if (c % 3 === 0) flat[t] = ids[c] === ids[c + 1] || ids[c + 1] === ids[c + 2] || ids[c] === ids[c + 2] ? 1 : 0
    if (flat[t]) continue
    const a = ids[c]
    const b = ids[end(c)]
    // An edge's partner runs the other way.
    const other = hash(b, a) & (size - 1)
    let before = -1
    let o = table[other]
    while (o >= 0 && !(ids[o] === b && ids[end(o)] === a)) {
      before = o
      o = chain[o]
    }
    if (o >= 0) {
      if (before < 0) table[other] = chain[o]
      else chain[before] = chain[o]
      next[c] = (o / 3) | 0
      next[o] = t
      openEdges--
    } else {
      const h = hash(a, b) & (size - 1)
      chain[c] = table[h]
      table[h] = c
      openEdges++
    }
  }
  const normals = new Float32Array(tris * 3)
  for (let t = 0; t < tris; t++) {
    const p = t * 9
    const ux = pos[p + 3] - pos[p], uy = pos[p + 4] - pos[p + 1], uz = pos[p + 5] - pos[p + 2]
    const vx = pos[p + 6] - pos[p], vy = pos[p + 7] - pos[p + 1], vz = pos[p + 8] - pos[p + 2]
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
    const l = Math.hypot(x, y, z) || 1
    normals.set([x / l, y / l, z / l], t * 3)
  }
  return { pos, next, normals, openEdges }
}

function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13) ^ b, 0xc2b2ae35)
  return h ^ (h >>> 16)
}

export function volumeOf(pos: Float32Array): number {
  let v = 0
  for (let p = 0; p < pos.length; p += 9)
    v +=
      pos[p] * (pos[p + 4] * pos[p + 8] - pos[p + 5] * pos[p + 7]) +
      pos[p + 1] * (pos[p + 5] * pos[p + 6] - pos[p + 3] * pos[p + 8]) +
      pos[p + 2] * (pos[p + 3] * pos[p + 7] - pos[p + 4] * pos[p + 6])
  return v / 6
}

export function boundsOf(pos: Float32Array): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pos.length; i++) {
    const k = i % 3
    if (pos[i] < min[k]) min[k] = pos[i]
    if (pos[i] > max[k]) max[k] = pos[i]
  }
  return { min, max }
}

const EDGE = Math.cos((25 * Math.PI) / 180) // sharper than this ends a face
const TURN = Math.cos((75 * Math.PI) / 180) // stops a spot in a groove from wrapping around the part

/** The triangles of a region. The same region always gives the same triangles, so a saved test can be run again. */
export function growRegion(mesh: Mesh, region: Region): Int32Array {
  const { pos, next, normals } = mesh
  const [x, y, z] = region.point
  const facing = (t: number) => normals[t * 3] * region.normal[0] + normals[t * 3 + 1] * region.normal[1] + normals[t * 3 + 2] * region.normal[2]
  let seed = -1
  let best = Infinity
  for (let t = 0; t < pos.length / 9; t++) {
    if (facing(t) < 0.9) continue
    const d = pointTriangle(x, y, z, pos, t * 9)
    if (d < best) {
      best = d
      seed = t
    }
  }
  if (seed < 0 || best > 1) throw new Error('A marked spot is not on this part. Mark it again.')
  const seen = new Uint8Array(pos.length / 9)
  seen[seed] = 1
  const list = [seed]
  const reach = region.radius ?? Infinity
  const away = awayFrom(region)
  for (let i = 0; i < list.length; i++) {
    const t = list[i]
    for (let e = 0; e < 3; e++) {
      const o = next[t * 3 + e]
      if (o < 0 || seen[o] || facing(o) < TURN) continue
      const bend = normals[t * 3] * normals[o * 3] + normals[t * 3 + 1] * normals[o * 3 + 1] + normals[t * 3 + 2] * normals[o * 3 + 2]
      if (bend < EDGE || away(pos, o * 9) > reach) continue
      seen[o] = 1
      list.push(o)
    }
  }
  return Int32Array.from(list)
}

/** Distance from a point to the triangle that starts at pos[p]. */
export function pointTriangle(x: number, y: number, z: number, pos: Float32Array, p: number): number {
  const ax = pos[p], ay = pos[p + 1], az = pos[p + 2]
  const abx = pos[p + 3] - ax, aby = pos[p + 4] - ay, abz = pos[p + 5] - az
  const acx = pos[p + 6] - ax, acy = pos[p + 7] - ay, acz = pos[p + 8] - az
  const at = (s: number, t: number) => Math.hypot(x - ax - s * abx - t * acx, y - ay - s * aby - t * acy, z - az - s * abz - t * acz)
  const px = x - ax, py = y - ay, pz = z - az
  const d1 = abx * px + aby * py + abz * pz, d2 = acx * px + acy * py + acz * pz
  if (d1 <= 0 && d2 <= 0) return at(0, 0)
  const aa = abx * abx + aby * aby + abz * abz, bb = abx * acx + aby * acy + abz * acz, cc = acx * acx + acy * acy + acz * acz
  const d3 = d1 - aa, d4 = d2 - bb
  if (d3 >= 0 && d4 <= d3) return at(1, 0)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return at(d1 / (d1 - d3) || 0, 0)
  const d5 = d1 - bb, d6 = d2 - cc
  if (d6 >= 0 && d5 <= d6) return at(0, 1)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return at(0, d2 / (d2 - d6) || 0)
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6)) || 0
    return at(1 - w, w)
  }
  const s = 1 / (va + vb + vc)
  return at(vb * s, vc * s)
}

/** Splits long edges until every edge is at most `max` mm, so colours and bending show on big flat faces. Edges are split alike on both sides, so no cracks open. */
export function refine(pos: Float32Array, max: number, limit = 400_000): Float32Array {
  let tris: number[][] = []
  for (let p = 0; p < pos.length; p += 9) tris.push(Array.from(pos.subarray(p, p + 9)))
  const long = (t: number[], a: number, b: number) => Math.hypot(t[a] - t[b], t[a + 1] - t[b + 1], t[a + 2] - t[b + 2]) > max
  const mid = (t: number[], a: number, b: number) => [(t[a] + t[b]) / 2, (t[a + 1] + t[b + 1]) / 2, (t[a + 2] + t[b + 2]) / 2]
  for (let pass = 0; pass < 12; pass++) {
    const out: number[][] = []
    let split = false
    for (const t of tris) {
      const l = [long(t, 0, 3), long(t, 3, 6), long(t, 6, 0)]
      const n = Number(l[0]) + Number(l[1]) + Number(l[2])
      if (!n) {
        out.push(t)
        continue
      }
      split = true
      const c = [t.slice(0, 3), t.slice(3, 6), t.slice(6, 9)]
      const m = [mid(t, 0, 3), mid(t, 3, 6), mid(t, 6, 0)]
      if (n === 3) out.push([...c[0], ...m[0], ...m[2]], [...m[0], ...c[1], ...m[1]], [...m[2], ...m[1], ...c[2]], [...m[0], ...m[1], ...m[2]])
      else if (n === 1) {
        const e = l.indexOf(true)
        out.push([...c[e], ...m[e], ...c[(e + 2) % 3]], [...m[e], ...c[(e + 1) % 3], ...c[(e + 2) % 3]])
      } else {
        const e = (l.indexOf(false) + 1) % 3 // the two long edges meet at corner e + 1
        const f = (e + 1) % 3
        out.push([...m[e], ...c[f], ...m[f]], [...c[e], ...m[e], ...m[f]], [...c[e], ...m[f], ...c[(e + 2) % 3]])
      }
    }
    if (out.length > limit) break
    tris = out
    if (!split) break
  }
  const flat = new Float32Array(tris.length * 9)
  tris.forEach((t, i) => flat.set(t, i * 9))
  return flat
}
