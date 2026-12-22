import { describe, expect, it } from 'vitest'
import { printPlan, sumDurations, sumGrams } from './tiers'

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
  it('sums', () => {
    expect(sumDurations(['2h 09m', '45m'])).toBe('2h 54m')
    expect(sumDurations(['2h 09m', null])).toBeNull()
    expect(sumGrams(['57.80 g', '2.20 g'])).toBeCloseTo(60)
  })
})
