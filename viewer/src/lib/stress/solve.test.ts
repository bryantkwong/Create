import { describe, expect, it } from 'vitest'
import { buildMesh, growRegion, refine, volumeOf, type Vec3 } from './mesh.ts'
import { PLA_LIMITS, runStress, type Setup } from './solve.ts'

/** A box from the origin, as triangles. */
function box(x: number, y: number, z: number): Float32Array {
  const c = (i: number): Vec3 => [i & 4 ? x : 0, i & 2 ? y : 0, i & 1 ? z : 0]
  const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
  return Float32Array.from(quads.flatMap(([a, b, d, e]) => [a, b, d, a, d, e].flatMap(c)))
}
const solid = { mode: 'solid', wall: null, core: 1 } as const
const beam = (over: Partial<Setup> = {}): Setup => ({
  v: 1,
  supports: [{ kind: 'fixed', point: [0, 5, 5], normal: [-1, 0, 0], radius: null }],
  load: { kg: 20 / 9.81, down: [0, 0, -1], point: [100, 5, 5], normal: [1, 0, 0], radius: null },
  print: solid,
  limits: PLA_LIMITS,
  ...over,
})

describe('mesh', () => {
  it('reads a closed box', () => {
    const m = buildMesh(box(3, 4, 5))
    expect(m.openEdges).toBe(0)
    expect(volumeOf(m.pos)).toBeCloseTo(60)
    expect(growRegion(m, { point: [3, 1, 1], normal: [1, 0, 0], radius: null })).toHaveLength(2)
  })
  it('sees a missing triangle', () => {
    expect(buildMesh(box(3, 4, 5).slice(9)).openEdges).toBe(3)
  })
  it('refines without opening cracks', () => {
    const fine = refine(box(30, 4, 5), 2)
    expect(fine.length).toBeGreaterThan(9 * 200)
    expect(buildMesh(fine).openEdges).toBe(0)
    expect(volumeOf(fine)).toBeCloseTo(600, 2)
  })
})

describe('stress', () => {
  const [L, b, h, P, E] = [100, 10, 10, 20, 2800]
  const I = (b * h ** 3) / 12

  it('bends a cantilever like the textbook says', () => {
    const { result, field } = runStress(box(L, b, h), beam(), undefined, 10_000)
    const bend = (P * L ** 3) / 3 / E / I + (P * L) / (((5 / 6) * b * h * E) / 2 / 1.35)
    expect(Math.abs(result.fine.loadMovement / bend - 1)).toBeLessThan(0.05)
    expect(result.fine.imbalance).toBeLessThan(0.01)
    expect(result.fine.reactions[0][2]).toBeCloseTo(P, 1)
    // Stress at the top, halfway along, read off the surface: M h / 2 I, as a share of the limit.
    let near = Infinity
    let share = 0
    for (let v = 0; v < field.load.length; v++) {
      const d = Math.hypot(field.pos[v * 3] - 50, field.pos[v * 3 + 1] - 5, field.pos[v * 3 + 2] - 10)
      if (d < near) [near, share] = [d, field.load[v]]
    }
    expect(Math.abs((share * 20) / ((P * (L - 50) * (h / 2)) / I) - 1)).toBeLessThan(0.05)
  }, 60_000)

  it('reads a thin wall about as well as a thick one', () => {
    // 3 mm thick, so only a few cells. Bending stress at the middle, from the textbook.
    const { field } = runStress(box(60, 20, 3), beam({ supports: [{ kind: 'fixed', point: [0, 9, 1], normal: [-1, 0, 0], radius: null }], load: { kg: 1, down: [0, 0, -1], point: [60, 9, 1], normal: [1, 0, 0], radius: null } }), undefined, 3600)
    let sum = 0
    let count = 0
    for (let v = 0; v < field.load.length; v++) {
      if (Math.abs(field.pos[v * 3] - 30) > 1 || Math.abs(field.pos[v * 3 + 1] - 10) > 6 || field.pos[v * 3 + 2] < 2.9) continue
      sum += field.load[v] * 20
      count++
    }
    expect(Math.abs(sum / count / ((9.81 * 30 * 1.5) / ((20 * 27) / 12)) - 1)).toBeLessThan(0.1)
  }, 60_000)

  it('makes a hollow print weaker than a solid one', () => {
    const run = (print: Setup['print']) => runStress(box(60, 20, 20), beam({ supports: [{ kind: 'fixed', point: [0, 9, 9], normal: [-1, 0, 0], radius: null }], load: { kg: 5, down: [0, 0, -1], point: [60, 9, 9], normal: [1, 0, 0], radius: null }, print }), undefined, 9000).result.fine.loadMovement
    const hard = run(solid)
    const soft = run({ mode: 'balanced', wall: 1.29, core: 0.03 })
    expect(soft / hard).toBeGreaterThan(1.5)
    expect(soft / hard).toBeLessThan(5)
  }, 60_000)

  it('lets a resting part be pushed, never pulled', () => {
    // A shelf on two ledges with the load in the middle: the outer ends lift, the ledges only push up.
    const ledge = (x: number) => ({ kind: 'push' as const, point: [x, 5, 0] as Vec3, normal: [0, 0, -1] as Vec3, radius: 6 })
    const { result } = runStress(box(L, b, h), beam({ supports: [ledge(20), ledge(80)], load: { kg: 3, down: [0, 0, -1], point: [50, 5, 10], normal: [0, 0, 1], radius: 4 } }), undefined, 8000)
    expect(result.fine.pull).toBeLessThan(0.01)
    expect(result.fine.imbalance).toBeLessThan(0.01)
    for (const r of result.fine.reactions) expect(r[2]).toBeCloseTo((3 * 9.81) / 2, 0)
  }, 60_000)

  it('refuses what it cannot answer', () => {
    const ledge = { kind: 'push' as const, point: [20, 5, 0] as Vec3, normal: [0, 0, -1] as Vec3, radius: 6 }
    expect(() => runStress(box(L, b, h), beam({ supports: [ledge] }), undefined, 4000)).toThrow(/slide, turn or fall/) // tips off one ledge
    expect(() => runStress(box(L, b, h), beam({ supports: [{ ...ledge, point: [50, 5, 10], normal: [0, 0, 1], radius: null }] }), undefined, 4000)).toThrow(/slide, turn or fall/) // nothing underneath
    expect(() => runStress(box(L, b, h).slice(9), beam(), undefined, 4000)).toThrow(/open edges/)
    expect(() => runStress(box(L, b, h), beam({ supports: [] }))).toThrow(/at least one/)
  }, 60_000)
})
