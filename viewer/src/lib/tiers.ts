import type { ExportBundle, FileEntry, RevisionDetail } from './api'

/** One row of a compare.md, reduced to what a print plan needs. */
export interface PlanRow {
  label: string
  file: FileEntry | null
  time: string | null
  filament: string | null
  warning: string | null
  summary: string
}

export interface PlanPart {
  name: string
  bundle: ExportBundle
  pick: PlanRow
  others: PlanRow[]
  recommended: boolean
  /** One 3MF holding several parts or plates. It repeats the single parts, so totals leave it out. */
  combined: boolean
  /** Review image of the plate, when one exists next to the bundle name. */
  plate: FileEntry | null
}

const HERO_ORDER = [/3q|iso|hero|studio|angle/i, /front/i, /side/i, /back|top/i]
const rank = (name: string) => {
  const i = HERO_ORDER.findIndex((r) => r.test(name))
  return i < 0 ? HERO_ORDER.length : i
}

const STUDIO = /studio|beauty|blender|lit[-_.]/i

/** The Blender studio render (lit, with materials), from review/ or exports/renders/. Newest wins. */
export function studioRender(r: Pick<RevisionDetail, 'review' | 'exports'>): FileEntry | null {
  const all = [...r.review, ...r.exports.flatMap((b) => b.files)]
  return all.filter((f) => f.kind === 'image' && !f.hidden && STUDIO.test(f.name)).sort((a, b) => b.mtime - a.mtime)[0] ?? null
}

/** The web 3D studio scene (tools/blend_web.py writes exports/web/*.glb). Newest wins. */
export function studioScene(r: Pick<RevisionDetail, 'exports'>): FileEntry | null {
  const all = r.exports.flatMap((b) => b.files)
  return all.filter((f) => f.kind === 'gltf' && !f.hidden).sort((a, b) => b.mtime - a.mtime)[0] ?? null
}

/**
 * Hero: the 3D studio scene when there is one, else the studio render (shows lighting and finish),
 * then plain review renders. The studio render steps aside for the scene it was made from.
 */
export function splitReview(r: Pick<RevisionDetail, 'review' | 'exports'>): { hero: FileEntry[]; rest: FileEntry[]; scene: FileEntry | null } {
  const scene = studioScene(r)
  const studio = scene ? null : studioRender(r)
  const isDesign = (f: FileEntry) => f.kind === 'image' && !/p1p|plate|section|sheet/i.test(f.name) && !STUDIO.test(f.name)
  const design = r.review.filter(isDesign).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
  const hero = [...(studio ? [studio] : []), ...design].slice(0, 4)
  return { hero, rest: r.review.filter((f) => !hero.includes(f)), scene }
}

function col(headers: string[], re: RegExp) {
  return headers.findIndex((h) => re.test(h))
}

function rows(bundle: ExportBundle): PlanRow[] {
  const c = bundle.compare
  if (!c) return []
  const t = col(c.headers, /time/i)
  // Combined projects have a "Filament" column naming the spool as well as "Filament used".
  const used = col(c.headers, /filament used|weight/i)
  const g = used >= 0 ? used : col(c.headers, /filament/i)
  const w = col(c.headers, /warn/i)
  const detail = [col(c.headers, /base|layer/i), col(c.headers, /walls/i), col(c.headers, /infill/i)].filter((i) => i > 0)
  return c.rows.map((r) => {
    const file = r.file ? (bundle.files.find((f) => f.path === `${bundle.path}/${r.file}`) ?? null) : null
    const warn = w >= 0 ? r.cells[w] : null
    return {
      label: r.label,
      file,
      time: t >= 0 ? r.cells[t] : null,
      filament: g >= 0 ? r.cells[g] : null,
      warning: warn && warn !== '—' ? warn : null,
      summary: detail.map((i) => r.cells[i]).join(' · '),
    }
  })
}

/** A combined 3MF as one row: its plates added up. */
function wholeProject(bundle: ExportBundle, plates: PlanRow[]): PlanRow {
  const grams = sumGrams(plates.map((p) => p.filament))
  return {
    label: plates.length === 1 ? 'One plate' : `${plates.length} plates`,
    file: bundle.files.find((f) => f.kind === '3mf') ?? null,
    time: sumDurations(plates.map((p) => p.time)),
    filament: grams == null ? null : `${grams.toFixed(2)} g`,
    warning: plates.map((p) => p.warning).filter(Boolean).join(' · ') || null,
    summary: plates.map((p) => p.label.replace(/^\d+ · /, '')).join(' · '),
  }
}

/** One entry per export bundle: the recommended mode (else balanced, else first) plus the rest. */
export function printPlan(r: Pick<RevisionDetail, 'exports' | 'recommended' | 'review'>): PlanPart[] {
  const out: PlanPart[] = []
  for (const bundle of r.exports) {
    const all = rows(bundle)
    if (!all.length) continue
    const combined = /^plate$/i.test(bundle.compare?.headers[0]?.trim() ?? '')
    const whole = combined ? wholeProject(bundle, all) : null
    const rec = (whole ? [whole] : all).find((x) => x.file && r.recommended.includes(x.file.path))
    const pick = whole ?? rec ?? all.find((x) => /balanced/i.test(x.label)) ?? all[0]
    const stem = bundle.name
    out.push({
      name: stem.replace(/-v\d+-p1p$/, '').replace(/-p1p$/, ''),
      bundle,
      pick,
      others: all.filter((x) => x !== pick),
      recommended: Boolean(rec),
      combined,
      plate: r.review.find((f) => f.name.startsWith(stem) && f.kind === 'image') ?? null,
    })
  }
  return out
}

/** "2h 09m" + "2h 09m" → "4h 18m". Returns null when any part is not an h/min duration. */
export function sumDurations(times: (string | null)[]): string | null {
  let mins = 0
  for (const t of times) {
    const m = t?.match(/^(?:(\d+)h\s*)?(?:(\d+)m)?$/)
    if (!m || !(m[1] || m[2])) return null
    mins += Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)
  }
  const h = Math.floor(mins / 60)
  return h ? `${h}h ${String(mins % 60).padStart(2, '0')}m` : `${mins}m`
}

export function sumGrams(values: (string | null)[]): number | null {
  let g = 0
  for (const v of values) {
    const m = v?.match(/([\d.]+)\s*g/)
    if (!m) return null
    g += Number(m[1])
  }
  return g
}

/** Design source files (primary parts): SolidCraft parts in the work folder. Large .blend files stay in the collapsed tier. */
export function primaryParts(work: RevisionDetail['work']): FileEntry[] {
  return work.flatMap((w) => w.files).filter((f) => f.kind === 'sc')
}

/** Files that belong in the collapsed "more" tier: everything not hero, plan pick or primary part. Pass `model` null when the page does not show the STL. */
export function secondaryFiles(r: RevisionDetail, hero: FileEntry[], plan: PlanPart[], model: FileEntry | null = primaryStl(r)): FileEntry[] {
  const heroNames = new Set(hero.map((f) => f.name))
  const shown = new Set<string>([...hero.map((f) => f.path), studioScene(r)?.path ?? '', model?.path ?? '', ...plan.map((p) => p.pick.file?.path ?? ''), ...primaryParts(r.work).map((f) => f.path)])
  const all = [...r.review, ...r.exports.flatMap((b) => b.files), ...r.work.flatMap((w) => w.files), ...r.other]
  return all.filter((f) => !shown.has(f.path) && !(f.kind === 'image' && heroNames.has(f.name)))
}

/** Every STL of the revision, outside build scratch folders, largest first. */
export function revisionStls(r: Pick<RevisionDetail, 'exports' | 'work' | 'other'>): FileEntry[] {
  const all = [...r.exports.flatMap((b) => b.files), ...r.work.flatMap((w) => w.files), ...r.other]
  return all.filter((f) => f.kind === 'stl' && !f.hidden && !/\/build\//.test(f.path)).sort((a, b) => b.size - a.size)
}

/** The main 3D model: the largest STL of the revision, outside build scratch folders. */
export function primaryStl(r: Pick<RevisionDetail, 'exports' | 'work' | 'other'>): FileEntry | null {
  return revisionStls(r)[0] ?? null
}
