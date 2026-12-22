import { useMemo, useState } from 'react'
import { LayoutGridIcon, ListIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { FileEntry, FileKind } from '@/lib/api'
import { formatBytes, formatRelative } from '@/lib/format'
import { useSettings } from '@/lib/settings'
import { cn } from '@/lib/utils'
import { KIND_META, KindIcon, Thumb } from './file-bits'
import { usePreview } from './preview'

export function FileCard({ file, label, badge, highlight }: { file: FileEntry; label?: string; badge?: React.ReactNode; highlight?: boolean }) {
  const { open } = usePreview()
  return (
    <button
      type="button"
      onClick={() => open(file.path)}
      className={cn(
        'group flex flex-col overflow-hidden rounded-xl border bg-card text-left transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
        highlight && 'ring-2 ring-emerald-500/60',
        file.hidden && 'opacity-60',
      )}
    >
      <div className="relative">
        <Thumb path={file.path} kind={file.kind} hasThumb={file.hasThumb} className="aspect-[4/3] w-full" />
        {badge && <div className="absolute top-2 left-2">{badge}</div>}
      </div>
      <div className="flex items-start gap-2 border-t p-2.5">
        <KindIcon kind={file.kind} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={file.name}>
            {label ?? file.name}
          </div>
          <div className="text-xs text-muted-foreground">
            {formatBytes(file.size)} · {formatRelative(file.mtime)}
          </div>
        </div>
      </div>
    </button>
  )
}

export function FileRow({ file, base }: { file: FileEntry; base?: string }) {
  const { open } = usePreview()
  const rel = base && file.path.startsWith(base + '/') ? file.path.slice(base.length + 1) : file.name
  return (
    <button
      type="button"
      onClick={() => open(file.path)}
      className={cn(
        'flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none',
        file.hidden && 'opacity-60',
      )}
    >
      <Thumb path={file.path} kind={file.kind} hasThumb={file.hasThumb} className="size-9 shrink-0 rounded-md [&_svg]:size-4 [&_span]:hidden" />
      <span className="min-w-0 flex-1 truncate font-medium" title={file.path}>
        {rel}
      </span>
      <span className="hidden w-24 shrink-0 text-xs text-muted-foreground sm:block">{KIND_META[file.kind].label}</span>
      <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{formatBytes(file.size)}</span>
      <span className="hidden w-24 shrink-0 text-right text-xs text-muted-foreground md:block">{formatRelative(file.mtime)}</span>
    </button>
  )
}

export function useVisible(files: FileEntry[]) {
  const { showHidden } = useSettings()
  return useMemo(() => (showHidden ? files : files.filter((f) => !f.hidden)), [files, showHidden])
}

export function ViewToggle() {
  const { view, setView } = useSettings()
  return (
    <div className="flex rounded-lg border p-0.5">
      <Button variant={view === 'grid' ? 'secondary' : 'ghost'} size="icon-xs" aria-label="Grid view" onClick={() => setView('grid')}>
        <LayoutGridIcon />
      </Button>
      <Button variant={view === 'list' ? 'secondary' : 'ghost'} size="icon-xs" aria-label="List view" onClick={() => setView('list')}>
        <ListIcon />
      </Button>
    </div>
  )
}

/** Filterable grid/list of files with kind chips. */
export function FileBrowser({
  files,
  base,
  empty = 'No files yet',
  filters = true,
  highlight = [],
}: {
  files: FileEntry[]
  base?: string
  empty?: string
  filters?: boolean
  highlight?: string[]
}) {
  const { view } = useSettings()
  const visible = useVisible(files)
  const [kind, setKind] = useState<FileKind | 'all'>('all')
  const kinds = useMemo(() => {
    const m = new Map<FileKind, number>()
    for (const f of visible) m.set(f.kind, (m.get(f.kind) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [visible])
  const shown = kind === 'all' ? visible : visible.filter((f) => f.kind === kind)

  if (!visible.length) return <EmptyState text={empty} />

  return (
    <div className="flex flex-col gap-3">
      {filters && kinds.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={kind === 'all'} onClick={() => setKind('all')}>
            All <span className="text-muted-foreground">{visible.length}</span>
          </Chip>
          {kinds.map(([k, n]) => (
            <Chip key={k} active={kind === k} onClick={() => setKind(k)}>
              <KindIcon kind={k} className="size-3.5" /> {KIND_META[k].label} <span className="text-muted-foreground">{n}</span>
            </Chip>
          ))}
        </div>
      )}
      {view === 'grid' ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
          {shown.map((f) => (
            <FileCard key={f.path} file={f} highlight={highlight.includes(f.path)} />
          ))}
        </div>
      ) : (
        <div className="divide-y overflow-hidden rounded-xl border bg-card">
          {shown.map((f) => (
            <FileRow key={f.path} file={f} base={base} />
          ))}
        </div>
      )}
    </div>
  )
}

export function Chip({ active, onClick, children }: { active?: boolean; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors',
        active ? 'border-foreground/20 bg-foreground text-background [&_span]:text-background/70' : 'bg-background hover:bg-muted',
      )}
    >
      {children}
    </button>
  )
}

export function EmptyState({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">{text}</div>
}

export function Section({ title, count, actions, children, id }: { title: React.ReactNode; count?: number; actions?: React.ReactNode; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        {count != null && <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums">{count}</span>}
        <div className="ml-auto flex items-center gap-2">{actions}</div>
      </div>
      {children}
    </section>
  )
}
