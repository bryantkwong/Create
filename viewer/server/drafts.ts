import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { HttpError, safeResolve, toRel } from './paths.ts'
import type { Note, SavedStress } from './types.ts'

/**
 * The only code in the viewer that writes. Everything goes to <root>/scratch/viewer/<product>/<project>/<revision>/,
 * which git ignores. Nothing here ever writes in projects/.
 */
export const MAX_BODY = 4 * 1024 * 1024
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const CLI = '/Applications/SolidCraft.app/Contents/MacOS/solidcraft-cli'

interface Place {
  /** Checked repo-relative path of the project file. */
  rel: string
  abs: string
  dir: string
}

/** Where drafts about a project file belong. Only names from an existing file's checked path are used. */
export function placeFor(rel: string | undefined | null, root: string): Place {
  const abs = safeResolve(rel, root)
  const clean = toRel(abs, root)
  const [, product, project, folder, rev] = clean.split('/')
  if (!product || !project || !folder) throw new HttpError(400, 'Not a file in a project')
  const names = [product, project, folder === 'revisions' && rev ? rev : '_project']
  if (names.slice(0, 2).some((n) => !NAME.test(n)) || (names[2] !== '_project' && !NAME.test(names[2]))) throw new HttpError(400, 'Unsupported folder name')
  return { rel: clean, abs, dir: path.join(root, 'scratch', 'viewer', ...names) }
}

/** Refuses links anywhere between the workspace and the draft, so a write can't land elsewhere. */
function plain(target: string, root: string) {
  let at = root
  for (const part of path.relative(root, target).split(path.sep)) {
    at = path.join(at, part)
    const st = fs.lstatSync(at, { throwIfNoEntry: false })
    if (!st) return
    if (st.isSymbolicLink()) throw new HttpError(403, 'Drafts folder contains a link')
  }
}

function write(target: string, data: string | Buffer, root: string) {
  plain(target, root)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const temp = `${target}.${process.pid}-${randomBytes(4).toString('hex')}.tmp`
  try {
    fs.writeFileSync(temp, data, { flag: 'wx' })
    fs.renameSync(temp, target)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

function read<T>(file: string, root: string): T | null {
  plain(file, root)
  if (!fs.existsSync(file)) return null
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T
  } catch {
    throw new HttpError(500, `${path.basename(file)} is damaged. Fix or remove it in ${toRel(path.dirname(file), root)}`)
  }
}

const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const isPoint = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < 1e6)
function words(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.length > 4000) throw new HttpError(400, 'A note needs 1 to 4000 characters')
  return v.trim()
}

// ------------------------------------------------------------------ notes
const notesFile = (p: Place) => path.join(p.dir, 'notes.json')

export function listNotes(rel: string | undefined, root: string): Note[] {
  const p = placeFor(rel, root)
  return read<Note[]>(notesFile(p), root) ?? []
}

export function addNote(body: Record<string, unknown>, root: string): Note[] {
  const p = placeFor(body.path as string, root)
  const { point, normal, part, units, picture } = body
  if (!isPoint(point) || !isPoint(normal)) throw new HttpError(400, 'Bad point')
  if (units !== 'mm' && units !== 'm') throw new HttpError(400, 'Bad units')
  if (part != null && (typeof part !== 'string' || part.length > 200)) throw new HttpError(400, 'Bad part name')
  const text = words(body.text)
  const notes = listNotes(p.rel, root)
  if (notes.length >= 500) throw new HttpError(409, 'This revision already has 500 notes')
  const id = randomBytes(4).toString('hex')
  let file: string | null = null
  if (picture != null) {
    const m = typeof picture === 'string' ? picture.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/) : null
    const data = m && Buffer.from(m[1], 'base64')
    if (!data || data[0] !== 0xff || data[1] !== 0xd8) throw new HttpError(400, 'Bad picture')
    file = `note-${id}.jpg`
    write(path.join(p.dir, file), data, root)
  }
  notes.push({ id, file: p.rel, part: (part as string) ?? null, point, normal, units, text, status: 'open', picture: file, created: stamp() })
  write(notesFile(p), JSON.stringify(notes, null, 1), root)
  return notes
}

export function changeNote(body: Record<string, unknown>, root: string): Note[] {
  const p = placeFor(body.path as string, root)
  const notes = listNotes(p.rel, root)
  const note = notes.find((n) => n.id === body.id)
  if (!note) throw new HttpError(404, 'That note is gone')
  if (body.remove === true) {
    if (note.picture && /^note-[0-9a-f]{8}\.jpg$/.test(note.picture)) {
      plain(path.join(p.dir, note.picture), root)
      fs.rmSync(path.join(p.dir, note.picture), { force: true })
    }
    notes.splice(notes.indexOf(note), 1)
  } else {
    if (body.text !== undefined) note.text = words(body.text)
    if (body.status !== undefined) {
      if (body.status !== 'open' && body.status !== 'done') throw new HttpError(400, 'Bad status')
      note.status = body.status
    }
  }
  write(notesFile(p), JSON.stringify(notes, null, 1), root)
  return notes
}

// ------------------------------------------------------------------ stress tests
export function listStress(rel: string | undefined, root: string): SavedStress[] {
  const p = placeFor(rel, root)
  plain(p.dir, root)
  if (!fs.existsSync(p.dir)) return []
  return fs
    .readdirSync(p.dir)
    .filter((n) => /^stress-.*\.json$/.test(n))
    .map((n) => read<SavedStress>(path.join(p.dir, n), root)!)
    .filter((s) => s.file === p.rel)
    .sort((a, b) => b.created.localeCompare(a.created))
}

export function saveStress(body: Record<string, unknown>, root: string): SavedStress[] {
  const p = placeFor(body.path as string, root)
  const { setup, result } = body
  if (!setup || typeof setup !== 'object' || !result || typeof result !== 'object') throw new HttpError(400, 'Nothing to save')
  const mesh = /\.sc$/i.test(p.rel) ? toRel(meshFor(p, root).abs, root) : p.rel
  const created = stamp()
  const part = path.basename(p.rel).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 60)
  const name = `stress-${part}-${created.replace(/[:-]/g, '')}-${randomBytes(2).toString('hex')}.json`
  write(path.join(p.dir, name), JSON.stringify({ file: p.rel, mesh, created, setup, result }, null, 1), root)
  return listStress(p.rel, root)
}

// ------------------------------------------------------------------ a mesh for a SolidCraft part
/** The STL to show for a .sc part: the one made for printing when it is up to date, else an export in the drafts folder. */
export function meshFor(p: Place, root: string): { abs: string; fresh: boolean } {
  if (!/\.sc$/i.test(p.rel)) throw new HttpError(400, 'Not a SolidCraft part')
  const made = fs.statSync(p.abs).mtimeMs
  const stem = path.basename(p.abs).replace(/\.sc$/i, '')
  const rev = p.rel.split('/')[4]
  const printed = path.join(path.dirname(p.abs), `${stem}-${rev}-p1p.stl`)
  const st = fs.lstatSync(printed, { throwIfNoEntry: false })
  if (st?.isFile() && st.size > 84 && st.mtimeMs >= made) return { abs: printed, fresh: true }
  if (!NAME.test(stem)) throw new HttpError(400, 'Unsupported file name')
  const cached = path.join(p.dir, `mesh-${stem}.stl`)
  plain(cached, root)
  const own = fs.statSync(cached, { throwIfNoEntry: false })
  return { abs: cached, fresh: Boolean(own && own.mtimeMs >= made) }
}

let queue: Promise<unknown> = Promise.resolve()

/** Exports the mesh if there is no current one. One export at a time. */
export function prepareMesh(rel: string | undefined, root: string): Promise<{ size: number; mtime: number }> {
  const p = placeFor(rel, root)
  const run = async () => {
    const mesh = meshFor(p, root)
    if (!mesh.fresh) {
      const temp = mesh.abs.replace(/\.stl$/, `.${randomBytes(4).toString('hex')}.tmp.stl`)
      fs.mkdirSync(p.dir, { recursive: true })
      plain(temp, root)
      try {
        await new Promise<void>((resolve, reject) =>
          execFile(CLI, ['run', '--in', p.abs, '--out', temp, '--quiet'], { timeout: 90_000 }, (e) => (e ? reject(new HttpError(500, 'SolidCraft could not export this part')) : resolve())),
        )
        fs.renameSync(temp, mesh.abs)
      } finally {
        fs.rmSync(temp, { force: true })
      }
    }
    const st = fs.statSync(mesh.abs)
    return { size: st.size, mtime: st.mtimeMs }
  }
  const next = queue.then(run, run)
  queue = next.catch(() => {})
  return next
}

export function preparedMesh(rel: string | undefined, root: string): string {
  const mesh = meshFor(placeFor(rel, root), root)
  if (!mesh.fresh) throw new HttpError(404, 'Not exported yet')
  return mesh.abs
}
