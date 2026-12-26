import { useMemo } from 'react'
import { Link } from 'wouter'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Cover } from '@/components/file-bits'
import { api, useApi, type ProjectSummary } from '@/lib/api'
import { formatRelative, titleCase } from '@/lib/format'
import { SHOWCASE } from '@/lib/endpoints'
import { routes } from '@/lib/routes'

export function HomePage() {
  const { data, error } = useApi<ProjectSummary[]>(api.projects())
  const groups = useMemo(() => {
    const g = new Map<string, ProjectSummary[]>()
    for (const p of data ?? []) {
      if (!g.has(p.product)) g.set(p.product, [])
      g.get(p.product)!.push(p)
    }
    return [...g.entries()]
  }, [data])

  const totals = useMemo(
    () => (data ?? []).reduce((a, p) => ({ revs: a.revs + p.revisionCount, files: a.files + p.fileCount }), { revs: 0, files: 0 }),
    [data],
  )

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
        <p className="text-sm text-muted-foreground">
          {data ? `${data.length} projects · ${totals.revs} revisions · ${totals.files} files` : 'Scanning projects/…'}
        </p>
      </div>
      {error && <p className="text-sm text-destructive">{error.message}</p>}
      {!data &&
        !error &&
        Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
            <Skeleton className="h-72" />
          </div>
        ))}
      {groups.map(([product, list]) => (
        <section key={product} className="flex flex-col gap-3">
          <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{titleCase(product)}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
            {list.map((p) => (
              <ProjectCard key={p.path} p={p} />
            ))}
          </div>
        </section>
      ))}
      {SHOWCASE && data && (
        <p className="text-xs text-muted-foreground">Unofficial fan art, not for sale. Pikmin belongs to Nintendo. The bodies are based on the DGAF06 sitting sculpt.</p>
      )}
    </div>
  )
}

function ProjectCard({ p }: { p: ProjectSummary }) {
  return (
    <Link
      href={routes.project(p.product, p.project)}
      className="group flex flex-col overflow-hidden rounded-xl border bg-card transition-all hover:-translate-y-0.5 hover:shadow-lg"
    >
      <Cover path={p.cover} className="aspect-[16/10] w-full border-b" />
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start gap-2">
          <h3 className="flex-1 leading-snug font-semibold">{p.title}</h3>
          {p.currentRevision && (
            <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
              {p.currentRevision}
            </Badge>
          )}
        </div>
        {p.summary && <p className="line-clamp-2 text-sm text-muted-foreground">{p.summary}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
          {p.status && <Badge variant="secondary">{p.status}</Badge>}
          <span>
            {p.revisionCount} revision{p.revisionCount === 1 ? '' : 's'}
          </span>
          <span>{p.fileCount} files</span>
          <span className="ml-auto">{p.updated ?? formatRelative(p.mtime)}</span>
        </div>
      </div>
    </Link>
  )
}
