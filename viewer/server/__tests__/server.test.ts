import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { classify, compareRevisionIds, isHidden } from '../classify.ts'
import { findRecommended, normalizeDuration, parseBrief, parseCompare, parseNotes } from '../parse.ts'
import { HttpError, safeResolve } from '../paths.ts'
import { getProject, getProjects, getRevision } from '../scan.ts'
import { parseBlendHeader } from '../blend.ts'
import { createApp } from '../app.ts'

let root: string

function write(rel: string, content = '') {
  const abs = path.join(root, rel)
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content)
}

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-test-')))
  write('secret.txt', 'top secret')
  write(
    'projects/cars/guard/brief.md',
    '# Cars · Guard\n\n**Status** — Draft · **Current design** — [v002](revisions/v002/notes.md) · **Updated** — Dec 1, 2026\n\n## Purpose\n\nKeep the mitt off grit.\n\n**Current recommendation** — [Balanced](revisions/v002/exports/g-p1p/g-balanced.3mf) gives 3h. [Quick](revisions/v002/exports/g-p1p/g-quick.3mf) is faster.\n',
  )
  write('projects/cars/guard/revisions/v001/notes.md', '# v001 · Superseded by v002\n\nOld.\n')
  write('projects/cars/guard/revisions/v002/notes.md', '# v002\n\nBased on v001 · [Project brief](../../brief.md) · Working\n')
  write('projects/cars/guard/revisions/v002/review/front.png', 'png')
  write('projects/cars/guard/revisions/v002/work/cad/g.sc', 'zip')
  write('projects/cars/guard/revisions/v002/work/photo/.gitkeep')
  write('projects/cars/guard/revisions/v002/work/3d/g.blend1', 'bak')
  write(
    'projects/cars/guard/revisions/v002/exports/g-p1p/compare.md',
    '# g-p1p\n\nP1P · PLA · 10 × 10 × 10 mm\n\nSupports off.\n\n| Mode | Time | Filament |\n|---|---|---|\n| [quick](g-quick.3mf) | 10m | 1 g |\n| [balanced](g-balanced.3mf) | 12m | 1.1 g |\n',
  )
  write('projects/cars/guard/revisions/v002/exports/g-p1p/g-balanced.3mf', 'zip')
  write('projects/cars/guard/revisions/v010/notes.md', '# v010\n\nRecommended: [balanced](exports/print-files/lid-v010-balanced.3mf)\n')
  for (const f of ['lid-v010-balanced', 'lid-v010-eco-2up', 'lid-clip-v010-balanced', 'guard-all-parts-v010', 'spare'])
    write(`projects/cars/guard/revisions/v010/exports/print-files/${f}.3mf`, 'zip')
  for (const p of ['lid', 'lid-clip'])
    write(`projects/cars/guard/revisions/v010/review/${p}-v010-p1p.md`, `# ${p}\n\n| Mode | Time |\n|---|---|\n| [balanced](../exports/print-files/${p}-v010-balanced.3mf) | 5m |\n`)
  write('projects/cars/guard/revisions/v010/review/guard-all-parts-v010-p1p.md', '# guard-all-parts-v010-p1p\n\n| Plate | Time |\n|---|---|\n| 1 · Lid | 5m |\n')
  write('projects/cars/guard/revisions/v010/exports/lid-v010-p1p/compare.md', '# old\n\n| Mode | Time |\n|---|---|\n| [balanced](a.3mf) | 5m |\n')
  fs.symlinkSync(path.join(root, 'secret.txt'), path.join(root, 'projects/cars/guard/escape.txt'))
})

afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

describe('safeResolve', () => {
  const bad = (p: string, status: number) => {
    try {
      safeResolve(p, root)
      throw new Error('expected rejection')
    } catch (e) {
      expect(e).toBeInstanceOf(HttpError)
      expect((e as HttpError).status).toBe(status)
    }
  }
  it('allows files under projects/', () => {
    expect(safeResolve('projects/cars/guard/brief.md', root)).toBe(path.join(root, 'projects/cars/guard/brief.md'))
  })
  it('rejects traversal, absolute and out-of-scope paths', () => {
    bad('../secret.txt', 403)
    bad('projects/../secret.txt', 403)
    bad('projects/cars/../../secret.txt', 403)
    bad('/etc/passwd', 403)
    bad('secret.txt', 403)
    bad('projects\\..\\secret.txt', 403)
    bad('projects/x\0y', 403)
  })
  it('rejects symlinks that escape the scope', () => bad('projects/cars/guard/escape.txt', 403))
  it('404s on missing files', () => bad('projects/nope.md', 404))
})

describe('classify', () => {
  it('maps extensions', () => {
    expect(classify('a.3mf')).toBe('3mf')
    expect(classify('a.SC')).toBe('sc')
    expect(classify('a.JPEG')).toBe('image')
    expect(classify('render.py')).toBe('code')
    expect(classify('x.weird')).toBe('other')
  })
  it('hides clutter', () => {
    expect(isHidden('.gitkeep')).toBe(true)
    expect(isHidden('scene.blend1')).toBe(true)
    expect(isHidden('scene.blend')).toBe(false)
    expect(isHidden('m.py', 'a/__pycache__/m.py')).toBe(true)
  })
  it('sorts revisions numerically', () => {
    expect(['v010', 'v002', 'v001'].sort(compareRevisionIds)).toEqual(['v001', 'v002', 'v010'])
  })
})

describe('parsers', () => {
  it('parses both brief header styles', () => {
    const a = parseBrief('# T\n\n**Status** — Draft for review · **Current design** — [v004](x) · **Updated** — Dec 14, 2026\n\n## P\n\nHello world.')
    expect(a).toMatchObject({ title: 'T', status: 'Draft for review', currentRevision: 'v004', updated: 'Dec 14, 2026', summary: 'Hello world.' })
    const b = parseBrief('# p / q\n\n**Brief status** — Draft · **Applies to** — v003 (yellow); blue still v002 · **Last updated** — 2026-12-20\n')
    expect(b).toMatchObject({ status: 'Draft', currentRevision: 'v003', updated: '2026-12-20' })
    const c = parseBrief('# P1P dimension check\n\nBuild a plain coupon.')
    expect(c).toMatchObject({ status: null, currentRevision: null, summary: 'Build a plain coupon.' })
  })
  it('parses notes headers', () => {
    expect(parseNotes('# v001 · Superseded by v002\n', 'v001')).toMatchObject({ title: 'v001', superseded: true, supersededBy: 'v002' })
    expect(parseNotes('# v003\n\nSuperseded by [v004 for PLA](../v004/notes.md).', 'v003')).toMatchObject({ supersededBy: 'v004' })
    expect(parseNotes('# v002\n\nBased on v001 · Working', 'v002')).toMatchObject({ basedOn: 'v001', superseded: false })
    expect(parseNotes('# v004 · PLA wash guard\n', 'v004')).toMatchObject({ subtitle: 'PLA wash guard' })
  })
  it('parses compare tables', () => {
    const t = parseCompare('# g\n\nSpec line\n\nNote.\n\n| Mode | Time |\n|---|---:|\n| [quick](q.3mf) | 1m |\n')!
    expect(t.title).toBe('g')
    expect(t.spec).toBe('Spec line')
    expect(t.headers).toEqual(['Mode', 'Time'])
    expect(t.rows[0]).toEqual({ label: 'quick', file: 'q.3mf', cells: ['quick', '1m'] })
  })
  it('normalizes durations to h/min', () => {
    expect(['128m 50s', '4h 07m 45s', '45m', '59m 40s', '12 g', 'Strong'].map(normalizeDuration)).toEqual(['2h 09m', '4h 08m', '45m', '1h 00m', '12 g', 'Strong'])
  })
  it('finds the recommended 3mf only', () => {
    expect(findRecommended('**Current recommendation** — [Balanced](a/b.3mf) wins. [Quick](a/q.3mf) saves time.')).toEqual(['a/b.3mf'])
    expect(findRecommended('[Recommended Balanced project](exports/x.3mf) · [Five](c.md)')).toEqual(['exports/x.3mf'])
  })
  it('reads blend headers', () => {
    expect(parseBlendHeader(Buffer.from('BLENDER17-01v0502REND'))).toMatchObject({ version: '5.2', large: true, headerSize: 17 })
    expect(parseBlendHeader(Buffer.from('BLENDER-v402REND'))).toMatchObject({ version: '4.2', large: false, pointerSize: 8 })
    expect(parseBlendHeader(Buffer.from('nope'))).toBeNull()
  })
})

describe('scan', () => {
  it('builds the project model', () => {
    const [p] = getProjects(root)
    expect(p).toMatchObject({ product: 'cars', project: 'guard', currentRevision: 'v002', revisionCount: 3 })
    const d = getProject('cars', 'guard', root)
    expect(d.revisions.map((r) => [r.id, r.status])).toEqual([
      ['v001', 'superseded'],
      ['v002', 'current'],
      ['v010', 'working'],
    ])
    expect(d.revisions[1].basedOn).toBe('v001')
  })
  it('groups a revision', () => {
    const r = getRevision('cars', 'guard', 'v002', root)
    expect(r.review.map((f) => f.name)).toEqual(['front.png'])
    expect(r.work.map((w) => w.medium)).toEqual(['photo', '3d', 'cad'])
    expect(r.work.find((w) => w.medium === '3d')!.files[0].hidden).toBe(true)
    expect(r.exports[0].compare!.rows.map((x) => x.label)).toEqual(['quick', 'balanced'])
    expect(r.recommended).toEqual(['projects/cars/guard/revisions/v002/exports/g-p1p/g-balanced.3mf'])
  })
  it('splits exports/print-files into parts and prefers it over older folders', () => {
    const r = getRevision('cars', 'guard', 'v010', root)
    const withPlan = r.exports.filter((b) => b.compare)
    expect(withPlan.map((b) => [b.name, b.files.map((f) => f.name)])).toEqual([
      ['guard-all-parts-v010-p1p', ['guard-all-parts-v010.3mf']],
      ['lid-clip-v010-p1p', ['lid-clip-v010-balanced.3mf']],
      ['lid-v010-p1p', ['lid-v010-balanced.3mf', 'lid-v010-eco-2up.3mf']],
    ])
    expect(withPlan[2].compare!.rows[0].file).toBe('lid-v010-balanced.3mf')
    expect(r.recommended).toEqual([`${withPlan[2].path}/lid-v010-balanced.3mf`])
    expect(r.exports.find((b) => b.name === 'print-files')!.files.map((f) => f.name)).toEqual(['spare.3mf'])
  })
})

describe('http', () => {
  it('serves ranges and refuses traversal', async () => {
    process.env.DESIGN_ROOT = root
    const app = createApp()
    const ok = await app.request('/api/file/raw?path=projects/cars/guard/brief.md', { headers: { range: 'bytes=0-4' } })
    expect(ok.status).toBe(206)
    expect(await ok.text()).toBe('# Car')
    const bad = await app.request('/api/file/raw?path=../secret.txt')
    expect(bad.status).toBe(403)
    const post = await app.request('/api/os/open', {
      method: 'POST',
      headers: { origin: 'http://evil.example', host: '127.0.0.1:5173', 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'projects/cars/guard/brief.md' }),
    })
    expect(post.status).toBe(403)
  })
})
