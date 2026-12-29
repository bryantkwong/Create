import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../app.ts'
import { MAX_BODY } from '../drafts.ts'

const roots: string[] = []
let root: string
const FILE = 'projects/cars/guard/revisions/v002/work/cad/g.stl'
const JPEG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')}`
const note = { path: FILE, point: [1, 2, 3], normal: [0, 0, 1], units: 'mm', text: 'Thicker here', picture: JPEG }

const write = (rel: string, data = 'x') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
  fs.writeFileSync(path.join(root, rel), data)
}
const tree = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true, recursive: true }).map((e) => {
    const p = path.join(e.parentPath, e.name)
    const st = fs.lstatSync(p)
    return `${p} ${st.isFile() ? `${st.size} ${st.mtimeMs}` : ''}`
  })
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  createApp().request(`/api${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', host: 'localhost:3000', origin: 'http://localhost:3000', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drafts-test-')))
  roots.push(root)
  process.env.DESIGN_ROOT = root
  write('secret.txt')
  write(FILE)
  write('projects/cars/guard/brief.md')
  write('projects/cars/guard/revisions/v002/work/cad/part.sc')
  write('projects/cars/guard/revisions/v002/work/cad/part-v002-p1p.stl', 'x'.repeat(200))
})
afterAll(() => {
  delete process.env.DESIGN_ROOT
  roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true }))
})

describe('drafts', () => {
  it('keeps notes in scratch and leaves projects/ alone', async () => {
    const before = tree(path.join(root, 'projects'))
    const [made] = await (await post('/drafts/notes', note)).json()
    const dir = path.join(root, 'scratch/viewer/cars/guard/v002')
    expect(made).toMatchObject({ file: FILE, text: 'Thicker here', status: 'open', point: [1, 2, 3] })
    expect(fs.existsSync(path.join(dir, made.picture))).toBe(true)
    const [done] = await (await post('/drafts/notes/change', { path: FILE, id: made.id, status: 'done', text: 'Thinner' })).json()
    expect(done).toMatchObject({ status: 'done', text: 'Thinner' })
    expect(await (await createApp().request(`/api/drafts/notes?path=${FILE}`)).json()).toHaveLength(1)
    expect(await (await post('/drafts/notes/change', { path: FILE, id: made.id, remove: true })).json()).toEqual([])
    expect(fs.readdirSync(dir)).toEqual(['notes.json'])
    const saved = await (await post('/drafts/stress', { path: FILE, setup: { v: 1 }, result: { v: 1 } })).json()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ file: FILE, mesh: FILE })
    expect((await post('/drafts/mesh', { path: 'projects/cars/guard/revisions/v002/work/cad/part.sc' })).status).toBe(200)
    expect(tree(path.join(root, 'projects'))).toEqual(before)
  })

  it('refuses requests from other sites and other hosts', async () => {
    for (const url of ['/drafts/notes', '/drafts/notes/change', '/drafts/stress', '/drafts/mesh', '/os/open']) {
      expect((await post(url, note, { origin: 'http://evil.example' })).status).toBe(403)
      expect((await post(url, note, { origin: 'null' })).status).toBe(403)
      expect((await post(url, note, { host: 'evil.example', origin: 'http://evil.example' })).status).toBe(403)
    }
    expect(fs.existsSync(path.join(root, 'scratch'))).toBe(false)
  })

  it('refuses paths outside projects/ and folders that are links', async () => {
    for (const p of ['../secret.txt', '/etc/passwd', 'secret.txt', 'projects/../secret.txt', 'projects/cars', 'projects/cars/nope/a.stl', undefined])
      expect((await post('/drafts/notes', { ...note, path: p })).status).toBeGreaterThanOrEqual(400)
    expect(fs.existsSync(path.join(root, 'scratch'))).toBe(false)
    const outside = fs.mkdtempSync(path.join(root, 'outside-'))
    fs.mkdirSync(path.join(root, 'scratch/viewer/cars'), { recursive: true })
    fs.symlinkSync(outside, path.join(root, 'scratch/viewer/cars/guard'))
    expect((await post('/drafts/notes', note)).status).toBe(403)
    expect((await post('/drafts/stress', { path: FILE, setup: {}, result: {} })).status).toBe(403)
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it('refuses oversized and malformed bodies', async () => {
    expect((await post('/drafts/notes', { ...note, picture: 'x'.repeat(MAX_BODY) })).status).toBe(413)
    expect((await post('/drafts/notes', 'not json')).status).toBe(400)
    for (const bad of [{ point: [1, 2] }, { point: [1, 2, 'x'] }, { text: ' ' }, { text: 'x'.repeat(4001) }, { units: 'in' }, { picture: 'data:image/svg+xml;base64,AAAA' }])
      expect((await post('/drafts/notes', { ...note, ...bad })).status).toBe(400)
    expect(fs.existsSync(path.join(root, 'scratch'))).toBe(false)
  })

  it('uses the print STL only while it is newer than the part', async () => {
    const sc = 'projects/cars/guard/revisions/v002/work/cad/part.sc'
    const get = () => createApp().request(`/api/drafts/mesh?path=${sc}`)
    expect((await get()).status).toBe(200)
    fs.utimesSync(path.join(root, sc), new Date(), new Date(Date.now() + 60_000))
    expect((await get()).status).toBe(404)
  })
})
