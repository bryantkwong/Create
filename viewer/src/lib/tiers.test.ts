import { describe, expect, it } from 'vitest'
import { primaryStl, printPlan, revisionStls, sumDurations, sumGrams } from './tiers'

describe('print plan', () => {
  const file = (name: string) => ({ path: `r/exports/b/${name}`, name, ext: '3mf', kind: '3mf' as const, size: 1, mtime: 0, hidden: false, hasThumb: true })
  const bundle = {
    name: 'vase-v001-p1p',
    path: 'r/exports/b',
    files: [file('a-balanced.3mf'), file('a-quick.3mf')],
    compare: {
      title: 't', spec: null, note: null,
      headers: ['Mode', 'Time', 'Filament', 'Warnings'],
      rows: [
        { label: 'quick', file: 'a-quick.3mf', cells: ['quick', '1h 40m', '40.00 g', '—'] },
        { label: 'balanced', file: 'a-balanced.3mf', cells: ['balanced', '2h 09m', '57.80 g', '—'] },
      ],
    },
  }
  it('prefers the recommendation, then balanced', () => {
    const rec = printPlan({ exports: [bundle], recommended: ['r/exports/b/a-quick.3mf'], review: [] })[0]
    expect(rec.pick.label).toBe('quick')
    expect(rec.recommended).toBe(true)
    const def = printPlan({ exports: [bundle], recommended: [], review: [] })[0]
    expect(def.pick.label).toBe('balanced')
    expect(def.others).toHaveLength(1)
    expect(def.name).toBe('vase')
  })
  it('adds up the plates of a combined project', () => {
    const all = {
      ...bundle,
      name: 'vase-all-parts-v001-p1p',
      files: [file('vase-all-parts-v001.3mf')],
      compare: {
        title: 't', spec: null, note: null,
        headers: ['Plate', 'Parts', 'Filament', 'Time', 'Filament used', 'Warnings'],
        rows: [
          { label: '1 · Body', file: null, cells: ['1 · Body', 'body', '#1 Generic PLA', '1h 00m', '20.00 g', '—'] },
          { label: '2 · Base', file: null, cells: ['2 · Base', 'base', '#1 Generic PLA', '15m', '4.50 g', '—'] },
        ],
      },
    }
    const p = printPlan({ exports: [all], recommended: ['r/exports/b/vase-all-parts-v001.3mf'], review: [] })[0]
    expect(p).toMatchObject({ combined: true, recommended: true })
    expect(p.pick).toMatchObject({ label: '2 plates', time: '1h 15m', filament: '24.50 g', warning: null, summary: 'Body · Base' })
    expect(printPlan({ exports: [bundle], recommended: [], review: [] })[0].combined).toBe(false)
  })
  it('sums', () => {
    expect(sumDurations(['2h 09m', '45m'])).toBe('2h 54m')
    expect(sumDurations(['2h 09m', null])).toBeNull()
    expect(sumGrams(['57.80 g', '2.20 g'])).toBeCloseTo(60)
  })
  it('lists revision STLs largest first and skips build and hidden files', () => {
    const stl = (path: string, size: number, hidden = false) => ({
      path,
      name: path.split('/').pop()!,
      ext: 'stl',
      kind: 'stl' as const,
      size,
      mtime: 0,
      hidden,
      hasThumb: false,
    })
    const rev = {
      exports: [{ name: 'b', path: 'r/exports/b', files: [stl('r/exports/b/small.stl', 10), stl('r/exports/b/big.stl', 100)], compare: null }],
      work: [{ medium: '3d', files: [stl('r/work/3d/build/scratch.stl', 500), stl('r/work/3d/hidden.stl', 200, true)] }],
      other: [stl('r/other/mid.stl', 50)],
    }
    expect(revisionStls(rev).map((f) => f.name)).toEqual(['big.stl', 'mid.stl', 'small.stl'])
    expect(primaryStl(rev)?.name).toBe('big.stl')
  })
})
