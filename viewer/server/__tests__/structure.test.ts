import { describe, expect, it } from 'vitest'
import { parseBriefStructure, splitSections } from '../parse.ts'

const brief = `# a / b

## Purpose

A vase.

## What matters most

- **Must have**: holds water.
- **Tradeoff** — bore wins.

## Requirements and checks

| ID | Requirement and target | Priority | Source | How to check |
|---|---|---|---|---|
| B1 | Same size as [yellow](x.md) | Must | User | render |
| B7 | ~~Watertight~~ dropped | — | User | — |

## Questions and assumptions

| Unresolved question | Why it matters | Proposed default, if safe | What depends on it |
|---|---|---|---|
| Mouth size? | Look | 15 mm | B3 |

## Decisions and changes

| Date / revision | Decision and reason | Source or approval | Affected requirements |
|---|---|---|---|
| 2026-12-21 / v004 | Deeper bore | User | B4, B7 |

## Design approach

Text.
`

describe('brief structure', () => {
  it('splits sections', () => {
    expect(splitSections(brief).map((s) => s.heading)).toContain('Design approach')
  })
  it('maps template sections', () => {
    const s = parseBriefStructure(brief)
    expect(s.purpose).toBe('A vase.')
    expect(s.matters).toEqual([
      { label: 'Must have', text: 'holds water.' },
      { label: 'Tradeoff', text: 'bore wins.' },
    ])
    expect(s.requirements.map((r) => [r.id, r.priority])).toEqual([['B1', 'Must'], ['B7', '—']])
    expect(s.questions[0].question).toBe('Mouth size?')
    expect(s.decisions[0]).toMatchObject({ when: '2026-12-21 / v004', affects: 'B4, B7' })
    expect(s.other.map((o) => o.heading)).toEqual(['Design approach'])
  })
})
