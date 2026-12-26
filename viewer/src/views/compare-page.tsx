import { useMemo, useState } from 'react'
import { Link, useLocation, useSearch } from 'wouter'
import { Skeleton } from '@/components/ui/skeleton'
import { Chip, EmptyState, FileCard, Section } from '@/components/file-browser'
import { api, useApi, type IndexEntry } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { routes } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { cn } from '@/lib/utils'

/** Same file path (relative to the revision folder) across every revision of a project. */
export function ComparePage() {
  const q = new URLSearchParams(useSearch())
  const [, navigate] = useLocation()
  const [product, project] = (q.get('p') ?? '/').split('/')
  const file = q.get('file') ?? ''
  const { showHidden } = useSettings()
  const { data: index } = useApi<IndexEntry[]>(api.index())

  const inProject = useMemo(
    () => (index ?? []).filter((f) => f.product === product && f.project === project && f.inRevision && (showHidden || !f.hidden)),
    [index, product, project, showHidden],
  )
  const versions = useMemo(
    () => inProject.filter((f) => f.inRevision === file).sort((a, b) => a.revision!.localeCompare(b.revision!, undefined, { numeric: true })),
    [inProject, file],
  )
  // Files that exist in 2+ revisions — candidates to compare.
  const comparable = useMemo(() => {
    const m = new Map<string, number>()
    for (const f of inProject) m.set(f.inRevision!, (m.get(f.inRevision!) ?? 0) + 1)
    return [...m.entries()].filter(([, n]) => n > 1).map(([k]) => k).sort()
  }, [inProject])

  const [a, setA] = useState<string | null>(null)
  const [b, setB] = useState<string | null>(null)
  const A = versions.find((v) => v.revision === a) ?? versions[0]
  const B = versions.find((v) => v.revision === b) ?? versions.at(-1)

  if (!index) return <Skeleton className="m-6 h-[70vh]" />

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Compare across revisions</h1>
        <p className="text-sm text-muted-foreground">
          <Link className="hover:underline" href={routes.project(product, project)}>
            {product}/{project}
          </Link>{' '}
          · <span className="font-mono">revisions/*/{file}</span>
        </p>
      </header>

      <div className="flex flex-col gap-2">
        <div className="text-xs font-medium text-muted-foreground">Files present in more than one revision</div>
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-auto">
          {comparable.map((c) => (
            <Chip key={c} active={c === file} onClick={() => navigate(routes.compare(product, project, c), { replace: true })}>
              <span className="font-mono">{c}</span>
            </Chip>
          ))}
        </div>
      </div>

      {versions.length === 0 ? (
        <EmptyState text="This file isn't present in any revision." />
      ) : (
        <>
          {A && B && A.kind === 'image' && versions.length > 1 && (
            <Section
              title="Swipe"
              actions={
                <div className="flex items-center gap-2 text-xs">
                  <RevSelect label="Left" value={A.revision!} options={versions} onChange={setA} />
                  <RevSelect label="Right" value={B.revision!} options={versions} onChange={setB} />
                </div>
              }
            >
              <Swipe left={A} right={B} />
            </Section>
          )}
          <Section title="All versions" count={versions.length}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
              {versions.map((v, i) => {
                const prev = versions[i - 1]
                const delta = prev ? v.size - prev.size : 0
                return (
                  <div key={v.path} className="flex flex-col gap-1.5">
                    <div className="flex items-center gap-2 text-sm">
                      <Link className="font-semibold hover:underline" href={routes.revision(product, project, v.revision!)}>
                        {v.revision}
                      </Link>
                      {prev && delta !== 0 && (
                        <span className={cn('text-xs tabular-nums', delta > 0 ? 'text-amber-600' : 'text-emerald-600')}>
                          {delta > 0 ? '+' : '−'}
                          {formatBytes(Math.abs(delta))}
                        </span>
                      )}
                      {prev && delta === 0 && <span className="text-xs text-muted-foreground">same size</span>}
                    </div>
                    <FileCard file={v} />
                  </div>
                )
              })}
            </div>
          </Section>
        </>
      )}
    </div>
  )
}

function RevSelect({ label, value, options, onChange }: { label: string; value: string; options: IndexEntry[]; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-1.5">
      <span className="text-muted-foreground">{label}</span>
      <select className="h-7 rounded-md border bg-background px-2 text-xs" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.revision} value={o.revision!}>
            {o.revision}
          </option>
        ))}
      </select>
    </label>
  )
}

function Swipe({ left, right }: { left: IndexEntry; right: IndexEntry }) {
  const [pos, setPos] = useState(50)
  return (
    <div className="flex flex-col gap-2">
      <div
        className="checker relative h-[65vh] cursor-ew-resize overflow-hidden rounded-xl border select-none"
        onPointerMove={(e) => {
          if (e.buttons !== 1 && e.pointerType === 'mouse') return
          const r = e.currentTarget.getBoundingClientRect()
          setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
        }}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setPos(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)))
        }}
      >
        <img src={api.raw(right.path)} alt="" draggable={false} className="absolute inset-0 size-full object-contain" />
        <img
          src={api.raw(left.path)}
          alt=""
          draggable={false}
          className="absolute inset-0 size-full object-contain"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        />
        <div className="absolute inset-y-0 w-0.5 bg-primary shadow" style={{ left: `${pos}%` }}>
          <div className="absolute top-1/2 left-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-primary bg-background text-[10px] font-bold">
            ⇆
          </div>
        </div>
        <span className="absolute top-2 left-2 rounded bg-background/80 px-2 py-0.5 text-xs font-medium">{left.revision}</span>
        <span className="absolute top-2 right-2 rounded bg-background/80 px-2 py-0.5 text-xs font-medium">{right.revision}</span>
      </div>
      <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Swipe position" />
    </div>
  )
}
