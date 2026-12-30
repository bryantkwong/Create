import { lazy, Suspense, useState } from 'react'
import { AlertTriangleIcon, BoxIcon, ChevronRightIcon, ClockIcon, Maximize2Icon, Rotate3dIcon, RulerIcon, ScaleIcon, StarIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SHOWCASE } from '@/lib/endpoints'
import { formatBytes } from '@/lib/format'
import type { FileEntry } from '@/lib/api'
import { primaryParts, sumDurations, sumGrams, type PlanPart } from '@/lib/tiers'
import { cn } from '@/lib/utils'
import { FileCard, FileRow, useVisible } from './file-browser'
import { Thumb } from './file-bits'
import { OpenInStudio } from './file-actions'
import { PrintBundle } from './print-bundle'
import { usePreview } from './preview'
import type { RevisionDetail } from '@/lib/api'

/** Large thumbnails for the renders that matter. Click opens the preview sheet. */
const StlViewer = lazy(() => import('./viewers/stl-viewer'))
const GltfViewer = lazy(() => import('./viewers/gltf-viewer'))

/** The Blender studio as a live 3D scene: replaces the studio render as the lead tile. */
function SceneTile({ scene, className }: { scene: FileEntry; className?: string }) {
  return (
    <div className={cn('relative aspect-[4/3] w-full overflow-hidden rounded-xl border bg-neutral-900', className)}>
      <Suspense fallback={null}>
        <GltfViewer file={scene} embed />
      </Suspense>
    </div>
  )
}
/** Meshes up to this size are embedded live in the hero; bigger ones wait for a click. */
const EMBED_LIMIT = 8 * 1024 * 1024

/** The main STL as a hero tile: live orbit viewer when small, click-to-load when large. */
function ModelTile({ model, models, className }: { model: FileEntry; models?: FileEntry[]; className?: string }) {
  const { open } = usePreview()
  const [load, setLoad] = useState(model.size <= EMBED_LIMIT)
  return (
    <div className={cn('relative aspect-[4/3] w-full overflow-hidden rounded-xl border bg-gradient-to-b from-neutral-100 to-neutral-300 dark:from-neutral-800 dark:to-neutral-950', className)}>
      {load ? (
        <Suspense fallback={null}>
          <StlViewer file={model} embed />
        </Suspense>
      ) : (
        <button type="button" onClick={() => setLoad(true)} className="flex size-full flex-col items-center justify-center gap-1.5 text-center hover:bg-black/5">
          <BoxIcon className="size-9 text-orange-500" strokeWidth={1.5} />
          <span className="text-sm font-medium">View in 3D</span>
          <span className="text-xs text-muted-foreground">{formatBytes(model.size)} mesh</span>
        </button>
      )}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1.5 p-2 text-xs">
        <Badge variant="secondary" className="pointer-events-auto gap-1"><BoxIcon className="size-3" /> 3D model</Badge>
        <span className="truncate font-mono text-[10px] text-muted-foreground">{model.name}</span>
        <button
          type="button"
          onClick={() => open(model.path, models)}
          className="pointer-events-auto ml-auto rounded-md bg-background/80 p-1 text-muted-foreground backdrop-blur hover:text-foreground"
          aria-label="Open model in preview"
          title="Open in preview"
        >
          <Maximize2Icon className="size-3.5" />
        </button>
      </div>
      {!SHOWCASE && (
        <Button size="sm" className="absolute bottom-2 left-1/2 -translate-x-1/2 shadow-md" onClick={() => open(model.path, models)}>
          <RulerIcon /> Measure, cut or stress test
        </Button>
      )}
    </div>
  )
}

const MARQUEE = 'aspect-square max-h-[78vh] sm:aspect-[4/3]'

/** The project page's lead: one large live 3D view. The studio scene, else the STL, else a picture. */
export function Marquee({ scene, model, models, picture }: { scene: FileEntry | null; model: FileEntry | null; models?: FileEntry[]; picture?: FileEntry }) {
  const { open } = usePreview()
  if (scene) return <SceneTile scene={scene} className={MARQUEE} />
  if (model) return <ModelTile model={model} models={models} className={MARQUEE} />
  if (!picture) return null
  return (
    <button type="button" onClick={() => open(picture.path)} className="overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
      <Thumb path={picture.path} kind={picture.kind} hasThumb={picture.hasThumb} className={cn('w-full !bg-[#f8f8f8]', MARQUEE)} />
    </button>
  )
}

export function HeroStrip({ hero, model, models, scene }: { hero: FileEntry[]; model?: FileEntry | null; models?: FileEntry[]; scene?: FileEntry | null }) {
  const { open } = usePreview()
  if (!hero.length && !model && !scene) return null
  const [first, ...rest] = scene ? [scene, ...hero] : hero
  const btn = 'overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md'
  const side = rest.slice(0, model ? 1 : 2)
  return (
    <div className="grid items-start gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {first === scene && scene ? (
        <SceneTile scene={scene} />
      ) : first ? (
        <button type="button" onClick={() => open(first.path)} className={btn}>
          <Thumb path={first.path} kind={first.kind} hasThumb={first.hasThumb} fit={/studio/i.test(first.name) ? 'cover' : 'contain'} className="aspect-[4/3] w-full !bg-[#f8f8f8]" />
        </button>
      ) : (
        model && <ModelTile model={model} models={models} />
      )}
      {(side.length > 0 || (first && model)) && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
          {side.map((f) => (
            <button key={f.path} type="button" onClick={() => open(f.path)} className={btn}>
              <Thumb path={f.path} kind={f.kind} hasThumb={f.hasThumb} className="aspect-[4/3] w-full !bg-[#f8f8f8]" />
            </button>
          ))}
          {first && model && <ModelTile model={model} models={models} />}
        </div>
      )}
    </div>
  )
}

/** Every other 3D scene of a revision, such as a set of poses, with the render it belongs to as the picture. */
export function ScenesGrid({ r, lead }: { r: Pick<RevisionDetail, 'exports'>; lead: FileEntry | null }) {
  const { open } = usePreview()
  const files = r.exports.flatMap((b) => b.files)
  const scenes = files.filter((f) => f.kind === 'gltf' && !f.hidden)
  if (scenes.length < 2) return null
  const stem = (f: FileEntry) => f.name.replace(/\.[^.]+$/, '').replace(/^studio-scene-/, '')
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
      {scenes.map((f) => {
        const picture = files.find((x) => x.kind === 'image' && stem(x) === stem(f))
        return (
          <button key={f.path} type="button" onClick={() => open(f.path)} className={cn('overflow-hidden rounded-xl border bg-card text-left transition-shadow hover:shadow-md', f === lead && 'border-foreground/40')}>
            <Thumb path={(picture ?? f).path} kind={(picture ?? f).kind} hasThumb={Boolean(picture)} fit="cover" className="aspect-square w-full" />
            <div className="flex items-center gap-1.5 border-t px-3 py-2 text-sm font-medium capitalize">
              <Rotate3dIcon className="size-4 text-amber-600 dark:text-amber-400" /> {stem(f).replace(/-/g, ' ')}
            </div>
          </button>
        )
      })}
    </div>
  )
}

/** One row per printable part: the recommended slice up front, other modes folded away. */
export function PrintPlan({ parts }: { parts: PlanPart[] }) {
  const { open } = usePreview()
  const [expanded, setExpanded] = useState<string | null>(null)
  if (!parts.length) return null
  const single = parts.filter((p) => !p.combined)
  const time = single.length ? sumDurations(single.map((p) => p.pick.time)) : null
  const grams = single.length ? sumGrams(single.map((p) => p.pick.filament)) : null
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
        {parts.map((p) => {
          const f = p.pick.file
          const isOpen = expanded === p.bundle.name
          return (
            <div key={p.bundle.name}>
              <div className="flex flex-wrap items-center gap-3 p-2.5">
                <button type="button" disabled={!f} onClick={() => f && open(f.path)} className="shrink-0 overflow-hidden rounded-lg border">
                  {p.plate ? (
                    <Thumb path={p.plate.path} kind="image" hasThumb className="size-16" />
                  ) : f ? (
                    <Thumb path={f.path} kind={f.kind} hasThumb={f.hasThumb} className="size-16" />
                  ) : (
                    <div className="size-16 bg-muted" />
                  )}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium capitalize">{p.name.replace(/-/g, ' ')}</span>
                    <Badge variant="outline" className={cn('capitalize', p.recommended && 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300')}>
                      {p.recommended && <StarIcon className="size-3" />} {p.pick.label}
                    </Badge>
                    {p.pick.warning && (
                      <span className="inline-flex items-center gap-1 text-xs text-amber-600" title={p.pick.warning}>
                        <AlertTriangleIcon className="size-3.5" /> warning
                      </span>
                    )}
                  </div>
                  {p.pick.summary && <div className="truncate text-xs text-muted-foreground">{p.pick.summary}</div>}
                </div>
                <div className="flex shrink-0 items-center gap-4 text-sm tabular-nums">
                  <span className="inline-flex items-center gap-1"><ClockIcon className="size-3.5 text-muted-foreground" />{p.pick.time ?? '—'}</span>
                  <span className="inline-flex items-center gap-1"><ScaleIcon className="size-3.5 text-muted-foreground" />{p.pick.filament ?? '—'}</span>
                </div>
                {f?.kind === '3mf' && <OpenInStudio path={f.path} />}
                {p.others.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setExpanded(isOpen ? null : p.bundle.name)}
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-expanded={isOpen}
                  >
                    {p.combined ? 'Details' : `${p.others.length} other`}
                    <ChevronRightIcon className={cn('size-3.5 transition-transform', isOpen && 'rotate-90')} />
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="border-t bg-muted/20 p-3">
                  <PrintBundle bundle={p.bundle} recommended={f ? [f.path] : []} />
                </div>
              )}
            </div>
          )
        })}
      </div>
      {(time || grams != null) && single.length > 1 && (
        <div className="text-right text-xs text-muted-foreground">
          Total {time && <span className="font-medium text-foreground tabular-nums">{time}</span>}
          {time && grams != null && ' · '}
          {grams != null && <span className="font-medium text-foreground tabular-nums">{grams.toFixed(1)} g</span>}
          <span> · Bambu Studio estimate, one plate per part</span>
        </div>
      )}
    </div>
  )
}

/** Design source files: the few files someone actually opens to change the design. */
export function PartsGrid({ work }: { work: RevisionDetail['work'] }) {
  const parts = useVisible(primaryParts(work))
  const { open } = usePreview()
  if (!parts.length) return null
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
      {parts.map((f) => (
        <div key={f.path} className="flex flex-col gap-1.5">
          <FileCard file={f} />
          {!SHOWCASE && (f.kind === 'sc' || f.kind === 'stl') && (
            <Button size="sm" variant="outline" onClick={() => open(f.path)}>
              <RulerIcon /> Measure or test
            </Button>
          )}
        </div>
      ))}
    </div>
  )
}

/** Collapsed, compact list for near-duplicate or supporting files. Rows open the preview sheet. */
export function MoreFiles({ files, base, title = 'More files' }: { files: FileEntry[]; base?: string; title?: string }) {
  const visible = useVisible(files)
  const [open, setOpen] = useState(false)
  if (!visible.length) return null
  const groups = new Map<string, FileEntry[]>()
  for (const f of visible) {
    const rel = base && f.path.startsWith(base + '/') ? f.path.slice(base.length + 1) : f.name
    const top = rel.includes('/') ? rel.split('/').slice(0, rel.startsWith('exports/') ? 2 : 1).join('/') : '(top level)'
    groups.set(top, [...(groups.get(top) ?? []), f])
  }
  return (
    <div className="rounded-xl border bg-card">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium" aria-expanded={open}>
        <ChevronRightIcon className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-90')} />
        <span className="shrink-0">{title}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground tabular-nums">{visible.length}</span>
        <span className="ml-auto min-w-0 truncate text-xs font-normal text-muted-foreground">{[...groups.keys()].slice(0, 4).join(' · ')}{groups.size > 4 && ' …'}</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t p-3">
          {[...groups.entries()].map(([g, fs]) => (
            <div key={g}>
              <div className="px-1 pb-1 font-mono text-xs text-muted-foreground">{g}{g !== '(top level)' && '/'}</div>
              <div className="divide-y overflow-hidden rounded-lg border">
                {fs.map((f) => (
                  <FileRow key={f.path} file={f} base={base ? `${base}/${g}` : undefined} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
