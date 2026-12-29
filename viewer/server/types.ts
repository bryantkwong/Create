// Shared between server and client (client imports with `import type`).

import type { Setup, StressResult } from '../src/lib/stress/solve.ts'

export type FileKind =
  | 'markdown'
  | 'image'
  | 'stl'
  | 'gltf'
  | '3mf'
  | 'sc'
  | 'blend'
  | 'code'
  | 'json'
  | 'text'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'other'

export interface FileEntry {
  /** Repo-relative POSIX path, e.g. projects/pikmin/cutting-vase/brief.md */
  path: string
  name: string
  ext: string
  kind: FileKind
  size: number
  mtime: number
  /** .gitkeep, .DS_Store, *.blend1 backups, caches */
  hidden: boolean
  /** Server can produce /api/file/thumb for it (images, sc, 3mf, blend) */
  hasThumb: boolean
}

export type RevisionStatus = 'current' | 'superseded' | 'earlier' | 'working'

export interface RevisionSummary {
  id: string
  path: string
  title: string
  subtitle: string
  basedOn: string | null
  supersededBy: string | null
  status: RevisionStatus
  isCurrent: boolean
  counts: Partial<Record<FileKind, number>>
  fileCount: number
  cover: string | null
  mtime: number
}

export interface BriefInfo {
  path: string
  title: string
  status: string | null
  currentRevision: string | null
  updated: string | null
  summary: string | null
}

export interface BriefStructure {
  purpose: string | null
  matters: { label: string; text: string }[]
  requirements: { id: string; text: string; priority: string; source: string; check: string; evidence: string }[]
  questions: { question: string; why: string; proposed: string; depends: string }[]
  decisions: { when: string; what: string; source: string; affects: string }[]
  /** Sections not mapped above, in document order (markdown). */
  other: { heading: string; markdown: string }[]
}

export interface ProjectSummary {
  product: string
  project: string
  path: string
  title: string
  status: string | null
  currentRevision: string | null
  updated: string | null
  summary: string | null
  revisionCount: number
  fileCount: number
  cover: string | null
  mtime: number
}

export interface ProjectDetail extends ProjectSummary {
  brief: (BriefInfo & { markdown: string; structure: BriefStructure }) | null
  revisions: RevisionSummary[]
  references: FileEntry[]
  originals: FileEntry[]
  delivery: FileEntry[]
  other: FileEntry[]
  all: FileEntry[]
}

export interface CompareTable {
  title: string
  spec: string | null
  note: string | null
  headers: string[]
  rows: { cells: string[]; file: string | null; label: string }[]
}

export interface ExportBundle {
  name: string
  path: string
  files: FileEntry[]
  compare: CompareTable | null
}

export interface RevisionDetail extends RevisionSummary {
  product: string
  project: string
  notes: { path: string; markdown: string; sections: { heading: string; markdown: string }[] } | null
  review: FileEntry[]
  exports: ExportBundle[]
  work: { medium: string; files: FileEntry[] }[]
  other: FileEntry[]
  recommended: string[]
  siblings: string[]
}

export interface IndexEntry extends FileEntry {
  product: string
  project: string
  revision: string | null
  /** Path inside the revision folder (e.g. review/front.png) for cross-revision compare */
  inRevision: string | null
}

export interface InspectResult {
  kind: FileKind
  [key: string]: unknown
}

/** A change to make, pinned on a model in the viewer. Kept in scratch/viewer/, read by tools/viewer_notes.py. */
export interface Note {
  id: string
  /** Repo-relative path of the model it was pinned on. */
  file: string
  /** Named part, in a 3D scene. */
  part: string | null
  /** In the file's own coordinates: mm for parts, metres with Y up for .glb scenes. */
  point: [number, number, number]
  normal: [number, number, number]
  units: 'mm' | 'm'
  text: string
  status: 'open' | 'done'
  picture: string | null
  created: string
}

export interface SavedStress {
  file: string
  /** The STL that was tested. */
  mesh: string
  created: string
  setup: Setup
  result: StressResult
}
