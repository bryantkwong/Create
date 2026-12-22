import fs from 'node:fs'
import path from 'node:path'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const SCOPE = 'projects'

export function designRoot(): string {
  const env = process.env.DESIGN_ROOT
  const base = env ? path.resolve(env) : path.resolve(import.meta.dirname, '..', '..')
  return fs.realpathSync(base)
}

/**
 * Resolve a repo-relative path to an absolute path guaranteed to live inside
 * <root>/projects. Rejects absolute paths, `..` segments, NUL bytes and
 * symlinks that point outside the scope.
 */
export function safeResolve(rel: string | undefined | null, root = designRoot()): string {
  if (!rel || typeof rel !== 'string') throw new HttpError(400, 'Missing path')
  if (rel.includes('\0')) throw new HttpError(403, 'Forbidden path')
  const norm = rel.replace(/\\/g, '/')
  if (norm.startsWith('/') || /^[a-zA-Z]:/.test(norm)) throw new HttpError(403, 'Forbidden path')
  const segments = norm.split('/').filter(Boolean)
  if (segments.some((s) => s === '..' || s === '.')) throw new HttpError(403, 'Forbidden path')
  if (segments[0] !== SCOPE) throw new HttpError(403, 'Outside projects/')

  const scopeReal = fs.realpathSync(path.join(root, SCOPE))
  const abs = path.join(root, ...segments)
  let real: string
  try {
    real = fs.realpathSync(abs)
  } catch {
    throw new HttpError(404, 'Not found')
  }
  if (real !== scopeReal && !real.startsWith(scopeReal + path.sep)) {
    throw new HttpError(403, 'Forbidden path')
  }
  return real
}

/** Repo-relative POSIX path for an absolute path under root. */
export function toRel(abs: string, root = designRoot()): string {
  return path.relative(root, abs).split(path.sep).join('/')
}
