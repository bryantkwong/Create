import { useState } from 'react'
import {
  BoxIcon,
  BracesIcon,
  ClapperboardIcon,
  FileCodeIcon,
  FileIcon,
  FileTextIcon,
  ImageIcon,
  MusicIcon,
  PrinterIcon,
  ShapesIcon,
  CuboidIcon,
  Rotate3dIcon,
  FileTypeIcon,
  type LucideIcon,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { api, type FileKind, type RevisionStatus } from '@/lib/api'
import { cn } from '@/lib/utils'

export const KIND_META: Record<FileKind, { label: string; icon: LucideIcon; tint: string }> = {
  markdown: { label: 'Markdown', icon: FileTextIcon, tint: 'text-sky-600 dark:text-sky-400' },
  image: { label: 'Image', icon: ImageIcon, tint: 'text-emerald-600 dark:text-emerald-400' },
  stl: { label: 'STL', icon: BoxIcon, tint: 'text-orange-600 dark:text-orange-400' },
  gltf: { label: 'glTF scene', icon: Rotate3dIcon, tint: 'text-amber-600 dark:text-amber-400' },
  '3mf': { label: '3MF', icon: PrinterIcon, tint: 'text-lime-600 dark:text-lime-400' },
  sc: { label: 'SolidCraft', icon: ShapesIcon, tint: 'text-indigo-600 dark:text-indigo-400' },
  blend: { label: 'Blender', icon: CuboidIcon, tint: 'text-amber-600 dark:text-amber-400' },
  code: { label: 'Code', icon: FileCodeIcon, tint: 'text-violet-600 dark:text-violet-400' },
  json: { label: 'JSON', icon: BracesIcon, tint: 'text-yellow-600 dark:text-yellow-400' },
  text: { label: 'Text', icon: FileTypeIcon, tint: 'text-slate-600 dark:text-slate-400' },
  video: { label: 'Video', icon: ClapperboardIcon, tint: 'text-rose-600 dark:text-rose-400' },
  audio: { label: 'Audio', icon: MusicIcon, tint: 'text-pink-600 dark:text-pink-400' },
  pdf: { label: 'PDF', icon: FileTextIcon, tint: 'text-red-600 dark:text-red-400' },
  other: { label: 'File', icon: FileIcon, tint: 'text-muted-foreground' },
}

export function KindIcon({ kind, className }: { kind: FileKind; className?: string }) {
  const M = KIND_META[kind] ?? KIND_META.other
  return <M.icon className={cn('size-4 shrink-0', M.tint, className)} />
}

/** Thumbnail for any file: raw image, embedded preview, or a kind icon. */
export function Thumb({
  path,
  kind,
  hasThumb,
  className,
  fit = 'contain',
  entry,
}: {
  path: string
  kind: FileKind
  hasThumb: boolean
  className?: string
  fit?: 'contain' | 'cover'
  entry?: string
}) {
  const [failed, setFailed] = useState(false)
  const src = kind === 'image' ? api.raw(path) : hasThumb ? api.thumb(path, entry) : null
  if (!src || failed) {
    const M = KIND_META[kind] ?? KIND_META.other
    return (
      <div className={cn('flex items-center justify-center bg-muted/60', className)}>
        <div className="flex flex-col items-center gap-1.5">
          <M.icon className={cn('size-8 opacity-80', M.tint)} strokeWidth={1.5} />
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{M.label}</span>
        </div>
      </div>
    )
  }
  return (
    <div className={cn('overflow-hidden bg-muted/40', className)}>
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn('size-full', fit === 'cover' ? 'object-cover' : 'object-contain')}
      />
    </div>
  )
}

const STATUS: Record<RevisionStatus, { label: string; className: string }> = {
  current: { label: 'Current', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
  superseded: { label: 'Superseded', className: 'bg-muted text-muted-foreground line-through decoration-1' },
  earlier: { label: 'Earlier', className: 'bg-muted text-muted-foreground' },
  working: { label: 'Working', className: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30' },
}

export function StatusBadge({ status, className }: { status: RevisionStatus; className?: string }) {
  const s = STATUS[status]
  return (
    <Badge variant="outline" className={cn('font-medium', s.className, className)}>
      {s.label}
    </Badge>
  )
}

/** Client-side kind guess for paths we only know by name (e.g. cover images). */
export function kindOfPath(path: string): FileKind {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (/^(png|jpe?g|gif|webp|avif|svg|bmp)$/.test(ext)) return 'image'
  if (ext === 'sc' || ext === '3mf' || ext === 'blend' || ext === 'stl') return ext
  return 'other'
}

export function Cover({ path, className, fit = 'contain' }: { path: string | null; className?: string; fit?: 'contain' | 'cover' }) {
  if (!path) return <div className={cn('bg-muted/60', className)} />
  const kind = kindOfPath(path)
  return <Thumb path={path} kind={kind} hasThumb={kind !== 'other' && kind !== 'stl'} className={className} fit={fit} />
}
