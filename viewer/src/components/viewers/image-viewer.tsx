import { useRef, useState } from 'react'
import { MinusIcon, PlusIcon, ScanIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type FileEntry } from '@/lib/api'
import { cn } from '@/lib/utils'

/** Fit / zoom / pan image viewer. Drag to pan when zoomed, wheel+⌘/ctrl to zoom. */
export function ImageViewer({ file, compact }: { file: FileEntry; compact?: boolean }) {
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [dims, setDims] = useState<[number, number] | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; sl: number; st: number } | null>(null)
  const z = zoom === 'fit' ? null : zoom
  const step = (d: number) => setZoom((cur) => Math.min(8, Math.max(0.1, (cur === 'fit' ? 1 : cur) * d)))

  return (
    <div className={cn('flex flex-col gap-2', compact && 'min-h-0 flex-1')}>
      <div className="flex items-center gap-1">
        <Button size="xs" variant={zoom === 'fit' ? 'secondary' : 'ghost'} onClick={() => setZoom('fit')}>
          <ScanIcon /> Fit
        </Button>
        <Button size="xs" variant={zoom === 1 ? 'secondary' : 'ghost'} onClick={() => setZoom(1)}>
          100%
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Zoom out" onClick={() => step(1 / 1.25)}>
          <MinusIcon />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Zoom in" onClick={() => step(1.25)}>
          <PlusIcon />
        </Button>
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {dims && `${dims[0]} × ${dims[1]} px`} {z && `· ${Math.round(z * 100)}%`}
        </span>
      </div>
      <div
        ref={box}
        className={cn(
          'checker relative overflow-auto rounded-lg border',
          compact ? 'min-h-72 flex-1' : 'h-[calc(100vh-15rem)] min-h-96',
          z ? 'cursor-grab active:cursor-grabbing' : 'flex items-center justify-center',
        )}
        onWheel={(e) => {
          if (!e.ctrlKey && !e.metaKey) return
          e.preventDefault()
          step(e.deltaY < 0 ? 1.1 : 1 / 1.1)
        }}
        onPointerDown={(e) => {
          if (!z || !box.current) return
          drag.current = { x: e.clientX, y: e.clientY, sl: box.current.scrollLeft, st: box.current.scrollTop }
          ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current || !box.current) return
          box.current.scrollLeft = drag.current.sl - (e.clientX - drag.current.x)
          box.current.scrollTop = drag.current.st - (e.clientY - drag.current.y)
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => setZoom((c) => (c === 'fit' ? 1 : 'fit'))}
      >
        <img
          src={api.raw(file.path)}
          alt={file.name}
          draggable={false}
          onLoad={(e) => setDims([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
          className={cn('select-none', !z && 'max-h-full max-w-full object-contain')}
          style={z && dims ? { width: dims[0] * z, height: dims[1] * z, maxWidth: 'none' } : undefined}
        />
      </div>
    </div>
  )
}
