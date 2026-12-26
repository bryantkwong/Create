import fs from 'node:fs'
import path from 'node:path'
import { classify, compareRevisionIds, extOf, hasThumb, isHidden } from './classify.ts'
import { findRecommended, parseBrief, parseBriefStructure, parseCompare, parseNotes, splitSections } from './parse.ts'
import { designRoot, HttpError, SCOPE } from './paths.ts'
import type {
  ExportBundle,
  FileEntry,
  IndexEntry,
  ProjectDetail,
  ProjectSummary,
  RevisionDetail,
  RevisionSummary,
} from './types.ts'

/** Order used by tools/studio.py MEDIA. */
const MEDIA_ORDER = ['photo', 'video', '3d', 'cad', 'graphics', 'audio']

function walk(absDir: string, root: string, out: FileEntry[] = []): FileEntry[] {
  let dirents: fs.Dirent[]
  try {
    dirents = fs.readdirSync(absDir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const d of dirents) {
    const abs = path.join(absDir, d.name)
    if (d.isDirectory()) {
      walk(abs, root, out)
      continue
    }
    if (!d.isFile()) continue // skip symlinks & specials entirely
    const st = fs.statSync(abs)
    const rel = path.relative(root, abs).split(path.sep).join('/')
    const kind = classify(d.name)
    out.push({
      path: rel,
      name: d.name,
      ext: extOf(d.name),
      kind,
      size: st.size,
      mtime: st.mtimeMs,
      hidden: isHidden(d.name, rel),
      hasThumb: hasThumb(kind),
    })
  }
  return out
}

function readText(abs: string): string | null {
  try {
    return fs.readFileSync(abs, 'utf8')
  } catch {
    return null
  }
}

const byName = (a: FileEntry, b: FileEntry) => a.path.localeCompare(b.path, undefined, { numeric: true })

interface ScannedProject {
  product: string
  project: string
  rel: string
  abs: string
  files: FileEntry[]
}

function listProjects(root: string): ScannedProject[] {
  const scope = path.join(root, SCOPE)
  const out: ScannedProject[] = []
  for (const p of fs.readdirSync(scope, { withFileTypes: true })) {
    if (!p.isDirectory() || p.name.startsWith('.')) continue
    for (const j of fs.readdirSync(path.join(scope, p.name), { withFileTypes: true })) {
      if (!j.isDirectory() || j.name.startsWith('.')) continue
      const abs = path.join(scope, p.name, j.name)
      const looksLikeProject =
        fs.existsSync(path.join(abs, 'brief.md')) || fs.existsSync(path.join(abs, 'revisions'))
      if (!looksLikeProject) continue
      out.push({
        product: p.name,
        project: j.name,
        rel: `${SCOPE}/${p.name}/${j.name}`,
        abs,
        files: walk(abs, root).sort(byName),
      })
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel))
}

function within(files: FileEntry[], prefix: string): FileEntry[] {
  const pre = prefix.endsWith('/') ? prefix : prefix + '/'
  return files.filter((f) => f.path.startsWith(pre))
}

function pickCover(files: FileEntry[]): string | null {
  const visible = files.filter((f) => !f.hidden)
  const review = visible.filter((f) => f.kind === 'image' && /\/review\//.test(f.path))
  const pretty = review.filter((f) => !/-p1p\.png$/i.test(f.name))
  const pref =
    pretty.find((f) => /studio|render|3q/i.test(f.name)) ??
    pretty[0] ??
    review[0] ??
    visible.find((f) => f.kind === 'sc') ??
    visible.find((f) => f.kind === 'image') ??
    visible.find((f) => f.kind === '3mf') ??
    null
  return pref?.path ?? null
}

function revisionIds(sp: ScannedProject): string[] {
  const dir = path.join(sp.abs, 'revisions')
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => d.name)
      .sort(compareRevisionIds)
  } catch {
    return []
  }
}

function summarizeRevision(sp: ScannedProject, id: string, current: string | null): RevisionSummary {
  const rel = `${sp.rel}/revisions/${id}`
  const files = within(sp.files, rel)
  const visible = files.filter((f) => !f.hidden)
  const notesMd = readText(path.join(sp.abs, 'revisions', id, 'notes.md'))
  const info = notesMd ? parseNotes(notesMd, id) : null
  const counts: RevisionSummary['counts'] = {}
  for (const f of visible) counts[f.kind] = (counts[f.kind] ?? 0) + 1
  const isCurrent = current === id
  let status: RevisionSummary['status'] = 'working'
  if (isCurrent) status = 'current'
  else if (info?.superseded) status = 'superseded'
  else if (current && compareRevisionIds(id, current) < 0) status = 'earlier'
  let mtime = 0
  for (const f of files) mtime = Math.max(mtime, f.mtime)
  return {
    id,
    path: rel,
    title: info?.title ?? id,
    subtitle: info?.subtitle ?? '',
    basedOn: info?.basedOn ?? null,
    supersededBy: info?.supersededBy ?? null,
    status,
    isCurrent,
    counts,
    fileCount: visible.length,
    cover: pickCover(files),
    mtime,
  }
}

function summarizeProject(sp: ScannedProject): ProjectSummary & { _ids: string[]; _brief: string | null } {
  const briefMd = readText(path.join(sp.abs, 'brief.md'))
  const brief = briefMd ? parseBrief(briefMd, `${sp.rel}/brief.md`) : null
  const ids = revisionIds(sp)
  const current = brief?.currentRevision && ids.includes(brief.currentRevision) ? brief.currentRevision : ids.at(-1) ?? null
  let mtime = 0
  for (const f of sp.files) mtime = Math.max(mtime, f.mtime)
  const curFiles = current ? within(sp.files, `${sp.rel}/revisions/${current}`) : []
  return {
    product: sp.product,
    project: sp.project,
    path: sp.rel,
    title: brief?.title ?? `${sp.product} / ${sp.project}`,
    status: brief?.status ?? null,
    currentRevision: current,
    updated: brief?.updated ?? null,
    summary: brief?.summary ?? null,
    revisionCount: ids.length,
    fileCount: sp.files.filter((f) => !f.hidden).length,
    cover: pickCover(curFiles) ?? pickCover(sp.files),
    mtime,
    _ids: ids,
    _brief: briefMd,
  }
}

function strip<T extends object>(o: T): Omit<T, '_ids' | '_brief'> {
  const { _ids, _brief, ...rest } = o as T & { _ids?: unknown; _brief?: unknown }
  void _ids
  void _brief
  return rest
}

export function getProjects(root = designRoot()): ProjectSummary[] {
  return listProjects(root).map((sp) => strip(summarizeProject(sp)))
}

function findProject(product: string, project: string, root: string): ScannedProject {
  const sp = listProjects(root).find((p) => p.product === product && p.project === project)
  if (!sp) throw new HttpError(404, 'Project not found')
  return sp
}

export function getProject(product: string, project: string, root = designRoot()): ProjectDetail {
  const sp = findProject(product, project, root)
  const sum = summarizeProject(sp)
  const revisions = sum._ids.map((id) => summarizeRevision(sp, id, sum.currentRevision))
  const known = ['brief.md', 'references/', 'originals/', 'delivery/', 'revisions/']
  const top = (f: FileEntry) => f.path.slice(sp.rel.length + 1)
  return {
    ...strip(sum),
    brief:
      sum._brief != null
        ? { ...parseBrief(sum._brief, `${sp.rel}/brief.md`), markdown: sum._brief, structure: parseBriefStructure(sum._brief) }
        : null,
    revisions,
    references: within(sp.files, `${sp.rel}/references`),
    originals: within(sp.files, `${sp.rel}/originals`),
    delivery: within(sp.files, `${sp.rel}/delivery`),
    other: sp.files.filter((f) => !known.some((k) => top(f) === k || top(f).startsWith(k))),
    all: sp.files,
  }
}

export function getRevision(product: string, project: string, id: string, root = designRoot()): RevisionDetail {
  const sp = findProject(product, project, root)
  const sum = summarizeProject(sp)
  if (!sum._ids.includes(id)) throw new HttpError(404, 'Revision not found')
  const base = summarizeRevision(sp, id, sum.currentRevision)
  const revRel = base.path
  const files = within(sp.files, revRel)
  const inRev = (f: FileEntry) => f.path.slice(revRel.length + 1)

  const notesPath = `${revRel}/notes.md`
  const notesMd = readText(path.join(sp.abs, 'revisions', id, 'notes.md'))

  const review = files.filter((f) => inRev(f).startsWith('review/'))

  const bundles = new Map<string, FileEntry[]>()
  for (const f of files.filter((f) => inRev(f).startsWith('exports/'))) {
    const parts = inRev(f).split('/')
    const name = parts.length > 2 ? parts[1] : '(loose files)'
    if (!bundles.has(name)) bundles.set(name, [])
    bundles.get(name)!.push(f)
  }
  // exports/print-files holds every part's 3MFs; tools/p1p.py puts each part's table in review/<part>-vNNN-p1p.md.
  const printRel = `${revRel}/exports/print-files`
  const parts: ExportBundle[] = []
  for (const report of review.filter((f) => /-p1p\.md$/i.test(f.name))) {
    const stem = report.name.replace(/-p1p\.md$/i, '')
    const mine = (bundles.get('print-files') ?? []).filter(
      (f) => f.name === `${stem}.3mf` || f.name.startsWith(`${stem}-`),
    )
    const compare = mine.length ? parseCompare(readText(path.join(root, report.path)) ?? '') : null
    if (!compare) continue
    for (const row of compare.rows) if (row.file) row.file = path.posix.basename(row.file)
    parts.push({ name: report.name.replace(/\.md$/i, ''), path: printRel, files: mine, compare })
    bundles.set('print-files', bundles.get('print-files')!.filter((f) => !mine.includes(f)))
  }
  if (!bundles.get('print-files')?.length) bundles.delete('print-files')
  const gathered = new Set(parts.map((p) => p.name))

  const folders: ExportBundle[] = [...bundles.entries()].map(([name, bf]) => {
    const cmp = bf.find((f) => f.name === 'compare.md')
    const cmpMd = cmp ? readText(path.join(root, cmp.path)) : null
    return {
      name,
      path: name === '(loose files)' ? `${revRel}/exports` : `${revRel}/exports/${name}`,
      files: bf,
      // A part gathered into print-files replaces its older folder in the print plan.
      compare: cmpMd && !gathered.has(name) ? parseCompare(cmpMd) : null,
    }
  })
  const exportsList = [...parts, ...folders]

  const media = new Map<string, FileEntry[]>()
  for (const f of files.filter((f) => inRev(f).startsWith('work/'))) {
    const parts = inRev(f).split('/')
    const m = parts.length > 2 ? parts[1] : '(loose files)'
    if (!media.has(m)) media.set(m, [])
    media.get(m)!.push(f)
  }
  const rank = (m: string) => {
    const i = MEDIA_ORDER.indexOf(m)
    return i < 0 ? 99 : i
  }
  const work = [...media.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([medium, files]) => ({ medium, files }))

  const other = files.filter((f) => {
    const r = inRev(f)
    return r !== 'notes.md' && !/^(review|exports|work)\//.test(r)
  })

  // Recommended 3mf links from notes + brief, resolved to repo paths.
  const rec = new Set<string>()
  if (notesMd) for (const l of findRecommended(notesMd)) rec.add(path.posix.normalize(`${revRel}/${l}`))
  if (sum._brief) for (const l of findRecommended(sum._brief)) rec.add(path.posix.normalize(`${sp.rel}/${l}`))

  return {
    ...base,
    product,
    project,
    notes: notesMd != null ? { path: notesPath, markdown: notesMd, sections: splitSections(notesMd) } : null,
    review,
    exports: exportsList,
    work,
    other,
    recommended: [...rec].filter((p) => p.startsWith(revRel + '/')),
    siblings: sum._ids,
  }
}

export function getIndex(root = designRoot()): IndexEntry[] {
  const out: IndexEntry[] = []
  for (const sp of listProjects(root)) {
    for (const f of sp.files) {
      const rest = f.path.slice(sp.rel.length + 1)
      const m = rest.match(/^revisions\/([^/]+)\/(.+)$/)
      out.push({
        ...f,
        product: sp.product,
        project: sp.project,
        revision: m ? m[1] : null,
        inRevision: m ? m[2] : null,
      })
    }
  }
  return out
}

export function statEntry(abs: string, rel: string): FileEntry {
  const st = fs.statSync(abs)
  if (!st.isFile()) throw new HttpError(400, 'Not a file')
  const name = path.basename(abs)
  const kind = classify(name)
  return {
    path: rel,
    name,
    ext: extOf(name),
    kind,
    size: st.size,
    mtime: st.mtimeMs,
    hidden: isHidden(name, rel),
    hasThumb: hasThumb(kind),
  }
}
