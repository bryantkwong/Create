import { Link } from 'wouter'
import type { RevisionSummary } from '@/lib/api'
import { formatRelative } from '@/lib/format'
import { routes } from '@/lib/routes'
import { cn } from '@/lib/utils'
import { Cover, StatusBadge } from './file-bits'

/** Vertical timeline, newest first, with based-on lineage. */
export function RevisionTimeline({ product, project, revisions, active }: { product: string; project: string; revisions: RevisionSummary[]; active?: string }) {
  const list = [...revisions].reverse()
  return (
    <ol className="relative flex flex-col">
      {list.map((r, i) => (
        <li key={r.id} className="relative flex gap-3 pb-4 last:pb-0">
          {i < list.length - 1 && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-border" />}
          <span
            className={cn(
              'relative z-10 mt-1 flex size-[31px] shrink-0 items-center justify-center rounded-full border-2 bg-background text-[10px] font-semibold tabular-nums',
              r.status === 'current' ? 'border-emerald-500 text-emerald-600' : r.status === 'superseded' ? 'border-border text-muted-foreground' : 'border-foreground/30',
            )}
          >
            {r.id.replace(/^v0*/, 'v')}
          </span>
          <Link
            href={routes.revision(product, project, r.id)}
            className={cn(
              'flex min-w-0 flex-1 gap-3 rounded-lg border p-2 transition-colors hover:bg-muted/50',
              active === r.id && 'border-foreground/30 bg-muted/60',
              r.status === 'superseded' && 'opacity-70',
            )}
          >
            {r.cover ? (
              <Cover path={r.cover} className="size-12 shrink-0 rounded-md [&_span]:hidden [&_svg]:size-5" />
            ) : null}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium">{r.id}</span>
                <StatusBadge status={r.status} className="h-4 px-1.5 text-[10px]" />
              </div>
              {r.subtitle && <div className="truncate text-xs text-muted-foreground">{r.subtitle}</div>}
              <div className="text-[11px] text-muted-foreground">
                {r.basedOn && <>from {r.basedOn} · </>}
                {r.fileCount} files · {r.mtime ? formatRelative(r.mtime) : '—'}
              </div>
            </div>
          </Link>
        </li>
      ))}
    </ol>
  )
}
