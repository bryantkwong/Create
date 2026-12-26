import { lazy, Suspense, useEffect, useMemo } from 'react'
import { Link, useLocation, useParams } from 'wouter'
import { ChevronLeftIcon, ChevronRightIcon, GitCompareArrowsIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { KIND_META, KindIcon } from '@/components/file-bits'
import { FileActions } from '@/components/file-actions'
import { api, useApi, type FileEntry, type IndexEntry } from '@/lib/api'
import { formatBytes, formatDate } from '@/lib/format'
import { dirname, parsePath, routes } from '@/lib/routes'
import { useSettings } from '@/lib/settings'

const FileViewer = lazy(() => import('@/components/viewers/file-viewer'))

export function FilePage() {
  const params = useParams<{ '*': string }>()
  const path = params['*'].split('/').map(decodeURIComponent).join('/')
  const [, navigate] = useLocation()
  const { showHidden } = useSettings()
  const { data: meta, error } = useApi<FileEntry>(api.meta(path))
  const { data: index } = useApi<IndexEntry[]>(api.index())
  const parts = parsePath(path)

  const siblings = useMemo(() => {
    const dir = dirname(path)
    return (index ?? []).filter((f) => dirname(f.path) === dir && (showHidden || !f.hidden || f.path === path))
  }, [index, path, showHidden])
  const i = siblings.findIndex((f) => f.path === path)
  const prev = i > 0 ? siblings[i - 1] : null
  const next = i >= 0 && i < siblings.length - 1 ? siblings[i + 1] : null

  const versions = useMemo(
    () =>
      parts.inRevision
        ? (index ?? []).filter((f) => f.product === parts.product && f.project === parts.project && f.inRevision === parts.inRevision)
        : [],
    [index, parts.inRevision, parts.product, parts.project],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable], [role=dialog]')) return
      if (e.key === 'ArrowLeft' && prev) navigate(routes.file(prev.path))
      if (e.key === 'ArrowRight' && next) navigate(routes.file(next.path))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prev, next, navigate])

  if (error) return <p className="p-6 text-sm text-destructive">{error.message}</p>

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-6">
      <header className="flex flex-wrap items-center gap-3">
        {meta && <KindIcon kind={meta.kind} className="size-5" />}
        <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight">{path.split('/').pop()}</h1>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous file" disabled={!prev} onClick={() => prev && navigate(routes.file(prev.path))}>
            <ChevronLeftIcon />
          </Button>
          <span className="px-1 text-xs text-muted-foreground tabular-nums">{i >= 0 ? `${i + 1} / ${siblings.length}` : ''}</span>
          <Button variant="outline" size="icon-sm" aria-label="Next file" disabled={!next} onClick={() => next && navigate(routes.file(next.path))}>
            <ChevronRightIcon />
          </Button>
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {meta ? (
            <Suspense fallback={<Skeleton className="h-[70vh] w-full" />}>
              <FileViewer key={meta.path} file={meta} />
            </Suspense>
          ) : (
            <Skeleton className="h-[70vh] w-full" />
          )}
        </div>
        <aside className="flex flex-col gap-4 text-sm">
          {meta && (
            <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1.5 rounded-xl border bg-card p-4">
              <dt className="text-muted-foreground">Type</dt>
              <dd>
                {KIND_META[meta.kind].label} <span className="text-muted-foreground">.{meta.ext}</span>
              </dd>
              <dt className="text-muted-foreground">Size</dt>
              <dd className="tabular-nums">{formatBytes(meta.size)}</dd>
              <dt className="text-muted-foreground">Modified</dt>
              <dd>{formatDate(meta.mtime)}</dd>
              {parts.project && (
                <>
                  <dt className="text-muted-foreground">Project</dt>
                  <dd>
                    <Link className="hover:underline" href={routes.project(parts.product!, parts.project)}>
                      {parts.product}/{parts.project}
                    </Link>
                  </dd>
                </>
              )}
              {parts.revision && (
                <>
                  <dt className="text-muted-foreground">Revision</dt>
                  <dd>
                    <Link className="hover:underline" href={routes.revision(parts.product!, parts.project!, parts.revision)}>
                      {parts.revision}
                    </Link>
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">Path</dt>
              <dd className="font-mono text-xs break-all">{path.replace(/^projects\//, '')}</dd>
            </dl>
          )}
          <FileActions path={path} />

          {versions.length > 1 && (
            <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <div className="font-medium">In other revisions</div>
              <div className="flex flex-wrap gap-1.5">
                {versions.map((v) => (
                  <Link
                    key={v.path}
                    href={routes.file(v.path)}
                    className={`rounded-full border px-2.5 py-0.5 text-xs ${v.path === path ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted'}`}
                  >
                    {v.revision}
                  </Link>
                ))}
              </div>
              <Button variant="outline" size="sm" nativeButton={false} render={<Link href={routes.compare(parts.product!, parts.project!, parts.inRevision!)} />}>
                <GitCompareArrowsIcon /> Compare side by side
              </Button>
            </div>
          )}

          {siblings.length > 1 && (
            <div className="flex flex-col rounded-xl border bg-card">
              <div className="border-b px-4 py-2 font-medium">
                Same folder <span className="font-mono text-xs font-normal text-muted-foreground">{dirname(path).split('/').pop()}/</span>
              </div>
              <div className="max-h-80 overflow-auto py-1">
                {siblings.map((s) => (
                  <Link
                    key={s.path}
                    href={routes.file(s.path)}
                    className={`flex items-center gap-2 px-4 py-1 text-xs hover:bg-muted ${s.path === path ? 'bg-muted font-medium' : ''}`}
                  >
                    <KindIcon kind={s.kind} className="size-3.5" />
                    <span className="truncate">{s.name}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
