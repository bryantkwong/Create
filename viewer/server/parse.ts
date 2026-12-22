import type { BriefInfo, BriefStructure, CompareTable } from './types.ts'

const DASH = '\\s*[—–-]+\\s*'

function stripMd(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim()
}

function field(md: string, labels: string[]): string | null {
  for (const label of labels) {
    const re = new RegExp(`\\*\\*${label}\\*\\*${DASH}([^·\\n]+)`, 'i')
    const m = md.match(re)
    if (m) return stripMd(m[1])
  }
  return null
}

export function parseBrief(md: string, path = ''): BriefInfo {
  const title = md.match(/^#\s+(.+)$/m)?.[1].trim() ?? 'Untitled'

  let current: string | null = null
  const cd = md.match(/\*\*Current design\*\*\s*[—–-]+\s*\[?(v\d+)/i)
  const at = md.match(/\*\*Applies to\*\*\s*[—–-]+\s*\[?(v\d+)/i)
  current = (cd ?? at)?.[1] ?? null

  // First prose paragraph that isn't the heading or the bold status line.
  let summary: string | null = null
  const blocks = md.split(/\n\s*\n/)
  for (const raw of blocks) {
    const b = raw.trim()
    if (!b || b.startsWith('#') || b.startsWith('|') || b.startsWith('- ') || b.startsWith('**Status') || b.startsWith('**Brief status')) continue
    if (/^\*\*[^*]+\*\*\s*[—–-]/.test(b) && b.length < 200 && b.includes('·')) continue
    summary = stripMd(b.replace(/\n/g, ' '))
    if (summary.length > 280) summary = summary.slice(0, 277).trimEnd() + '…'
    break
  }

  return {
    path,
    title,
    status: field(md, ['Status', 'Brief status']),
    currentRevision: current,
    updated: field(md, ['Updated', 'Last updated']),
    summary,
  }
}

export interface NotesInfo {
  title: string
  subtitle: string
  basedOn: string | null
  supersededBy: string | null
  superseded: boolean
}

export function parseNotes(md: string, id: string): NotesInfo {
  const h1 = md.match(/^#\s+(.+)$/m)?.[1].trim() ?? id
  const parts = h1.split(/\s+·\s+/)
  const subtitle = parts.slice(1).join(' · ')
  const head = md.slice(0, 600)
  const sup = head.match(/Superseded by\s*\[?\s*(v\d+)/i)
  const based = head.match(/Based on\s+\[?(v\d+|originals)/i)
  return {
    title: parts[0] || id,
    subtitle: stripMd(subtitle),
    basedOn: based ? based[1] : null,
    supersededBy: sup ? sup[1] : null,
    superseded: /superseded/i.test(head),
  }
}

function splitRow(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

/** Rewrite a bare duration cell ("128m 50s", "4h 07m 45s") as "2h 09m" / "45m", rounded to the minute. */
export function normalizeDuration(cell: string): string {
  const m = cell.match(/^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?$/)
  if (!m || !(m[1] || m[2] || m[3])) return cell
  const mins = Math.round((Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) / 60)
  const h = Math.floor(mins / 60)
  return h ? `${h}h ${String(mins % 60).padStart(2, '0')}m` : `${mins}m`
}

/** Parse a tools/p1p.py compare.md (or any md with one pipe table). */
export function parseCompare(md: string): CompareTable | null {
  const lines = md.split('\n')
  const start = lines.findIndex((l, i) => l.trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? ''))
  if (start < 0) return null
  const headers = splitRow(lines[start])
  const rows: CompareTable['rows'] = []
  for (let i = start + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
    const cells = splitRow(lines[i])
    const link = cells[0]?.match(/\[([^\]]+)\]\(([^)]+)\)/)
    rows.push({
      label: link ? link[1] : stripMd(cells[0] ?? ''),
      file: link ? link[2] : null,
      cells: cells.map((c) => normalizeDuration(stripMd(c))),
    })
  }
  const pre = lines
    .slice(0, start)
    .map((l) => l.trim())
    .filter(Boolean)
  const title = pre.find((l) => l.startsWith('#'))?.replace(/^#+\s*/, '') ?? 'Comparison'
  const prose = pre.filter((l) => !l.startsWith('#'))
  return {
    title,
    spec: prose[0] ? stripMd(prose[0]) : null,
    note: prose.slice(1).map(stripMd).join(' ') || null,
    headers,
    rows,
  }
}

/** Links whose text or surrounding line says "recommend", pointing at a 3mf. */
export function findRecommended(md: string): string[] {
  const out = new Set<string>()
  for (const line of md.split('\n')) {
    if (!/recommend/i.test(line)) continue
    const re = /\[([^\]]*)\]\(([^)\s]+\.3mf)\)/gi
    let m: RegExpExecArray | null
    let first = true
    while ((m = re.exec(line))) {
      // Take the link labelled recommended, else the first 3mf on the line.
      if (/recommend/i.test(m[1]) || first) out.add(m[2])
      first = false
    }
  }
  return [...out]
}

/** Split markdown into its `## ` sections, in order. Text before the first `## ` is dropped. */
export function splitSections(md: string): { heading: string; markdown: string }[] {
  const out: { heading: string; markdown: string }[] = []
  let cur: { heading: string; lines: string[] } | null = null
  let fence = false
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence
    const h = !fence && line.match(/^##\s+(.+?)\s*$/)
    if (h) {
      if (cur) out.push({ heading: cur.heading, markdown: cur.lines.join('\n').trim() })
      cur = { heading: h[1], lines: [] }
    } else cur?.lines.push(line)
  }
  if (cur) out.push({ heading: cur.heading, markdown: cur.lines.join('\n').trim() })
  return out
}

/** First pipe table in a block as raw (markdown-preserving) cells. */
export function parseTable(md: string): { headers: string[]; rows: string[][] } | null {
  const lines = md.split('\n')
  const start = lines.findIndex((l, i) => l.trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? ''))
  if (start < 0) return null
  const rows: string[][] = []
  for (let i = start + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) rows.push(splitRow(lines[i]))
  return { headers: splitRow(lines[start]).map(stripMd), rows }
}

function column(headers: string[], ...names: RegExp[]): number {
  for (const n of names) {
    const i = headers.findIndex((h) => n.test(h))
    if (i >= 0) return i
  }
  return -1
}

/** Map a brief.md written to templates/brief.md onto structured fields. */
export function parseBriefStructure(md: string): BriefStructure {
  const out: BriefStructure = { purpose: null, matters: [], requirements: [], questions: [], decisions: [], other: [] }
  for (const sec of splitSections(md)) {
    const key = sec.heading.toLowerCase()
    if (key === 'purpose') out.purpose = sec.markdown || null
    else if (key.startsWith('what matters')) {
      for (const line of sec.markdown.split('\n')) {
        const m = line.match(/^\s*[-*]\s+\*\*([^*]+?)\*\*\s*[:—–-]*\s*(.*)$/)
        if (m) out.matters.push({ label: m[1].replace(/[:\s]+$/, ''), text: m[2] })
      }
    } else if (key.startsWith('requirements')) {
      const t = parseTable(sec.markdown)
      if (t) {
        const [id, req, pri, src, chk, evi] = [/^id$/i, /requirement|target|goal/i, /priority/i, /source/i, /check|acceptance/i, /evidence|result/i].map((r) => column(t.headers, r))
        const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '')
        const textCol = req >= 0 ? req : id === 0 ? 1 : 0
        for (const r of t.rows) out.requirements.push({ id: stripMd(get(r, id)), text: get(r, textCol), priority: stripMd(get(r, pri)), source: get(r, src), check: get(r, chk), evidence: get(r, evi) })
      }
    } else if (key.startsWith('questions')) {
      const t = parseTable(sec.markdown)
      if (t) {
        const [q, why, prop, dep] = [/question/i, /why|matters/i, /default|proposed/i, /depends/i].map((r) => column(t.headers, r))
        const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '')
        for (const r of t.rows) out.questions.push({ question: get(r, q), why: get(r, why), proposed: get(r, prop), depends: get(r, dep) })
      }
    } else if (key.startsWith('decisions')) {
      const t = parseTable(sec.markdown)
      if (t) {
        const [when, what, src, aff] = [/date|revision/i, /decision/i, /source|approval/i, /affected/i].map((r) => column(t.headers, r))
        const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '') : '')
        for (const r of t.rows) out.decisions.push({ when: stripMd(get(r, when)), what: get(r, what), source: get(r, src), affects: stripMd(get(r, aff)) })
      }
    } else if (sec.markdown) out.other.push({ heading: sec.heading, markdown: sec.markdown })
  }
  return out
}
