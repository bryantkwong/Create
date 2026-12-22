/** URL helpers and repo-path parsing shared by pages. */

export const routes = {
  home: () => '/',
  project: (product: string, project: string, tab?: string) =>
    `/p/${product}/${project}${tab && tab !== 'overview' ? `?tab=${tab}` : ''}`,
  revision: (product: string, project: string, rev: string) => `/p/${product}/${project}/${rev}`,
  file: (path: string) => `/f/${path.split('/').map(encodeURIComponent).join('/')}`,
  compare: (product: string, project: string, inRevision: string) =>
    `/compare?p=${encodeURIComponent(`${product}/${project}`)}&file=${encodeURIComponent(inRevision)}`,
}

export interface PathParts {
  product: string | null
  project: string | null
  revision: string | null
  /** path inside revision, or inside project when not in a revision */
  rest: string | null
  inRevision: string | null
}

export function parsePath(path: string): PathParts {
  const seg = path.split('/')
  if (seg[0] !== 'projects' || seg.length < 3)
    return { product: seg[1] ?? null, project: null, revision: null, rest: null, inRevision: null }
  const [, product, project, ...tail] = seg
  if (tail[0] === 'revisions' && tail[1]) {
    const inRev = tail.slice(2).join('/') || null
    return { product, project, revision: tail[1], rest: inRev, inRevision: inRev }
  }
  return { product, project, revision: null, rest: tail.join('/') || null, inRevision: null }
}

export function dirname(p: string) {
  const i = p.lastIndexOf('/')
  return i < 0 ? '' : p.slice(0, i)
}

export function basename(p: string) {
  return p.slice(p.lastIndexOf('/') + 1)
}

/** POSIX normalize without node:path. */
export function normalize(p: string) {
  const out: string[] = []
  for (const s of p.split('/')) {
    if (!s || s === '.') continue
    if (s === '..') out.pop()
    else out.push(s)
  }
  return out.join('/')
}
