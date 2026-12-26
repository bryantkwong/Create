// Gathers what the public site shows from the local workspace. Run after a new revision.
//   public/files/  3D scenes, renders and review images of the last three revisions, plus short texts
//   public/data/   what the local server would answer, written to files
// Print files, CAD, Blender files, scripts, briefs and notes stay in projects/.
import { cp, mkdir, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { getIndex, getProject, getProjects, getRevision, statEntry } from '../server/scan.ts'

const KEEP = 3
const app = path.resolve(import.meta.dirname, '..')
const workspace = path.resolve(app, '..')
const files = path.join(app, 'public/files')
const data = path.join(app, 'public/data')
const list = (dir) => readdir(dir).catch(() => [])
const ordinal = (r) => Number(r.slice(1))

for (const d of [files, data]) await rm(d, { recursive: true, force: true })

async function text(file, body, time) {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, body)
  await utimes(file, time, time)
}

/** Same picture as WebP, at most 1600 px wide, keeping the date the viewer shows. */
async function picture(from, to) {
  await mkdir(path.dirname(to), { recursive: true })
  await sharp(from).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 88 }).toFile(to)
  const { mtime } = await stat(from)
  await utimes(to, mtime, mtime)
  return mtime
}

const projects = JSON.parse(await readFile(path.join(app, 'content/public.json'), 'utf8'))
for (const [id, about] of Object.entries(projects)) {
  const [product, project] = id.split('/')
  const real = getProject(product, project, workspace)
  const revisions = real.revisions.map((r) => r.id).filter((r) => /^v\d+$/.test(r)).sort((a, b) => ordinal(a) - ordinal(b)).slice(-KEEP)
  const color = /blue|shelf/.test(project) ? 'blue' : 'yellow'
  let newest = new Date(0)
  for (const rev of revisions) {
    const from = path.join(workspace, 'projects', id, 'revisions', rev)
    const to = path.join(files, 'projects', id, 'revisions', rev)
    // The version leaves the file name, so the viewer can compare the same view across revisions.
    const plain = (f) => f.replace(/-?v\d{3}-?/, (m) => (m.startsWith('-') && m.endsWith('-') ? '-' : '')).replace(/\.png$/, '')
    const times = []

    const scenes = (await list(path.join(from, 'exports/web'))).filter((f) => f.endsWith('.glb'))
    for (const f of scenes) {
      const target = path.join(to, 'exports/web', `${plain(f.slice(0, -4))}.glb`)
      await cp(path.join(from, 'exports/web', f), target, { preserveTimestamps: true })
      times.push((await stat(target)).mtime)
    }

    const renders = (await list(path.join(from, 'exports/renders'))).filter((f) => f.endsWith('.png'))
    for (const f of renders) times.push(await picture(path.join(from, 'exports/renders', f), path.join(to, 'exports/renders', `${renders.length === 1 ? 'studio-render' : plain(f)}.webp`)))

    const review = (await list(path.join(from, 'review'))).filter((f) => f.endsWith('.png') && !/p1p|plate|section|sheet|^collar-/i.test(f))
    const seen = new Set()
    for (const f of review) {
      const view = plain(f).replace(/^(yellow|blue|closeup)-/, '')
      const turn = new RegExp(`^${color}-v\\d+-(3q|front|side|back)\\.png$`).test(f)
      const name = turn ? `${color}-${view}` : /overview/.test(f) ? plain(f) : `${color}-closeup-${view}`
      seen.add(name)
      times.push(await picture(path.join(from, 'review', f), path.join(to, 'review', `${name}.webp`)))
    }
    // The four standard views, from the build folder when they were not copied to review/.
    for (const view of ['3q', 'front', 'side', 'back']) {
      const source = path.join(from, 'work/3d/build', `${color}-${rev}-${view}.png`)
      if (!seen.has(`${color}-${view}`) && (await stat(source).catch(() => null))) times.push(await picture(source, path.join(to, 'review', `${color}-${view}.webp`)))
    }
    // No standard views at all: the studio render stands in.
    if (renders.length === 1 && !(await list(path.join(to, 'review'))).includes(`${color}-3q.webp`)) times.push(await picture(path.join(from, 'exports/renders', renders[0]), path.join(to, 'review', `${color}-3q.webp`)))

    const last = times.reduce((a, b) => (a > b ? a : b), new Date(0))
    if (last > newest) newest = last
    const [name, note] = about.revisions[rev] ?? []
    if (!name) console.warn(`${id} ${rev}: no text in content/public.json`)
    const based = real.revisions.find((r) => r.id === rev)?.basedOn
    await text(path.join(to, 'notes.md'), `# ${rev}${name ? ` · ${name}` : ''}\n\n${based && revisions.includes(based) ? `Based on ${based}\n\n` : ''}${note ? `## Changes\n\n${note}\n` : ''}`, last)
  }
  const updated = real.updated ? ` · **Updated** — ${real.updated}` : ''
  await text(path.join(files, 'projects', id, 'brief.md'), `# ${real.title}\n\n**Current design** — ${revisions.at(-1)}${updated}\n\n## Purpose\n\n${about.about}\n`, newest)
  console.log(id, revisions.join(' '))
}

const write = async (rel, value) => {
  const f = path.join(data, rel)
  await mkdir(path.dirname(f), { recursive: true })
  await writeFile(f, JSON.stringify(value))
}
const all = getProjects(files)
await write('projects.json', all)
for (const p of all) {
  const detail = getProject(p.product, p.project, files)
  await write(`projects/${p.product}/${p.project}.json`, detail)
  for (const r of detail.revisions) await write(`projects/${p.product}/${p.project}/${r.id}.json`, getRevision(p.product, p.project, r.id, files))
}
const index = getIndex(files)
await write('index.json', index)
for (const f of index) await write(`meta/${f.path}.json`, statEntry(path.join(files, f.path), f.path))

const kinds = {}
let bytes = 0
for (const f of index) {
  kinds[f.ext] = (kinds[f.ext] ?? 0) + 1
  bytes += f.size
}
console.log(kinds, `${(bytes / 1e6).toFixed(1)} MB`)
if (index.some((f) => !['glb', 'webp', 'md'].includes(f.ext))) throw new Error('Unexpected file type in public/files')
