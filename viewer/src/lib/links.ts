import { api } from './api'
import { dirname, normalize, parsePath, routes } from './routes'

export type ResolvedLink =
  | { type: 'external'; href: string }
  | { type: 'internal'; to: string; path: string }
  | { type: 'anchor'; href: string }
  | { type: 'none' }

/**
 * Turn a link found in a markdown document at `docPath` into an app route.
 * - brief.md          → project overview
 * - revisions/vNNN/notes.md or revisions/vNNN → revision page
 * - project dir       → project page
 * - any other file    → file page
 */
export function resolveLink(docPath: string, href: string | undefined): ResolvedLink {
  if (!href) return { type: 'none' }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return { type: 'external', href }
  if (href.startsWith('#')) return { type: 'anchor', href }
  const clean = decodeURIComponent(href.split('#')[0].split('?')[0])
  const target = normalize(clean.startsWith('/') ? clean.slice(1) : `${dirname(docPath)}/${clean}`)
  if (!target.startsWith('projects/')) return { type: 'none' }
  const p = parsePath(target)
  if (p.product && p.project) {
    if (p.revision && (!p.inRevision || p.inRevision === 'notes.md'))
      return { type: 'internal', to: routes.revision(p.product, p.project, p.revision), path: target }
    if (!p.revision && (!p.rest || p.rest === 'brief.md'))
      return { type: 'internal', to: routes.project(p.product, p.project), path: target }
    if (!p.revision && p.rest === 'revisions')
      return { type: 'internal', to: routes.project(p.product, p.project, 'revisions'), path: target }
  }
  // Folder links (no extension) → nearest page we have
  if (!/\.[a-z0-9]+$/i.test(target) && p.product && p.project) {
    if (p.revision) return { type: 'internal', to: routes.revision(p.product, p.project, p.revision), path: target }
    const tab = p.rest?.split('/')[0]
    return { type: 'internal', to: routes.project(p.product, p.project, tab), path: target }
  }
  return { type: 'internal', to: routes.file(target), path: target }
}

export function resolveImage(docPath: string, src: string | undefined): string | undefined {
  if (!src) return undefined
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return src
  const target = normalize(`${dirname(docPath)}/${decodeURIComponent(src)}`)
  return api.raw(target)
}
