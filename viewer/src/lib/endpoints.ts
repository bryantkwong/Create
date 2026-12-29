/**
 * True for the public, password-protected build (see next.config.ts). It shows the files gathered by
 * scripts/collect.mjs instead of the live workspace, and hides what a visitor has no use for.
 */
export const SHOWCASE: boolean = process.env.NEXT_PUBLIC_SHOWCASE === '1'

/** Local site: the file API in server/. */
const live = {
  projects: () => '/api/projects',
  project: (product: string, project: string) => `/api/projects/${enc(product)}/${enc(project)}`,
  revision: (product: string, project: string, rev: string) => `/api/projects/${enc(product)}/${enc(project)}/revisions/${enc(rev)}`,
  index: () => '/api/index',
  meta: (path: string) => `/api/file/meta?path=${enc(path)}`,
  inspect: (path: string) => `/api/file/inspect?path=${enc(path)}`,
  raw: (path: string, download = false) => `/api/file/raw?path=${enc(path)}${download ? '&download=1' : ''}`,
  thumb: (path: string, entry?: string) => `/api/file/thumb?path=${enc(path)}${entry ? `&entry=${enc(entry)}` : ''}`,
  health: () => '/api/health',
  notes: (path: string) => `/api/drafts/notes?path=${enc(path)}`,
  stress: (path: string) => `/api/drafts/stress?path=${enc(path)}`,
  mesh: (path: string) => `/api/drafts/mesh?path=${enc(path)}`,
}

/** Public site: the same answers, written to files. */
const gathered: typeof live = {
  projects: () => '/data/projects.json',
  project: (product, project) => `/data/projects/${enc(product)}/${enc(project)}.json`,
  revision: (product, project, rev) => `/data/projects/${enc(product)}/${enc(project)}/${enc(rev)}.json`,
  index: () => '/data/index.json',
  meta: (path) => `/data/meta/${encPath(path)}.json`,
  inspect: (path) => `/data/meta/${encPath(path)}.json`,
  raw: (path) => `/files/${encPath(path)}`,
  thumb: (path) => `/files/${encPath(path)}`,
  health: () => '/data/projects.json',
  // Drafts exist on the local site only. Nothing asks for these.
  notes: () => '/data/none.json',
  stress: () => '/data/none.json',
  mesh: () => '/data/none.json',
}

export const api = SHOWCASE ? gathered : live

function enc(s: string) {
  return encodeURIComponent(s)
}

function encPath(path: string) {
  return path.split('/').map(enc).join('/')
}
