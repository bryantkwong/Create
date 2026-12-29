import { useEffect, useRef, useState } from 'react'
import { BoxIcon, GridIcon, RotateCcwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { api, type FileEntry } from '@/lib/api'
import { SHOWCASE } from '@/lib/endpoints'
import { formatBytes } from '@/lib/format'
import { useSettings } from '@/lib/settings'
import { cn } from '@/lib/utils'
import { ToolButtons, ToolOverlay, type Tool } from './inspect-tools'
import { createPartScene, type PartScene } from './part-scene'

const CONFIRM_ABOVE = 30 * 1024 * 1024

interface Props {
  /** The file the page is about: notes and tests belong to it. */
  file: FileEntry
  /** Where the mesh comes from, when that is not the file itself. */
  mesh?: { url: string; size: number }
  compact?: boolean
  embed?: boolean
}

/** Interactive STL viewer (Z-up, millimetres). Loaded in its own chunk. */
export default function StlViewer(props: Props) {
  const size = props.mesh?.size ?? props.file.size
  const [go, setGo] = useState(size <= CONFIRM_ABOVE)
  if (!go)
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center">
        <BoxIcon className="size-10 text-orange-500" strokeWidth={1.5} />
        <div className="font-medium">Large mesh · {formatBytes(size)}</div>
        <p className="max-w-sm text-sm text-muted-foreground">Loading this STL downloads the full file and may take a few seconds and a few hundred MB of memory.</p>
        <Button onClick={() => setGo(true)}>Load 3D preview</Button>
      </div>
    )
  return <Scene {...props} />
}

function Scene({ file, mesh, compact, embed }: Props) {
  const mount = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState(0)
  const [scene, setScene] = useState<PartScene | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [wire, setWire] = useState(false)
  const [grid, setGrid] = useState(true)
  const [tool, setTool] = useState<Tool | null>(null)
  const { theme } = useSettings()
  const url = mesh?.url ?? api.raw(file.path)
  const size = mesh?.size ?? file.size
  const info = scene?.info
  const tools = !embed && !SHOWCASE

  useEffect(() => {
    let live = true
    const view = createPartScene(mount.current!, { url, size, onProgress: setProgress })
    view.load().then(
      (s) => live && setScene(s),
      (e: Error) => live && setError(e.message),
    )
    return () => {
      live = false
      setScene(null)
      view.dispose()
    }
  }, [url, size])

  return (
    <div className={cn('flex flex-col gap-2', embed && 'size-full gap-0', compact && 'min-h-0 flex-1')}>
      <div className={cn('flex flex-wrap items-center gap-1', embed && 'hidden')}>
        <Button size="xs" variant="ghost" onClick={() => scene?.reset()}>
          <RotateCcwIcon /> Reset view
        </Button>
        <Button
          size="xs"
          variant={wire ? 'secondary' : 'ghost'}
          onClick={() => {
            setWire(!wire)
            scene?.setWire(!wire)
          }}
        >
          <BoxIcon /> Wireframe
        </Button>
        <Button
          size="xs"
          variant={grid ? 'secondary' : 'ghost'}
          onClick={() => {
            setGrid(!grid)
            scene?.setGrid(!grid)
          }}
        >
          <GridIcon /> Grid
        </Button>
        {tools && scene && <ToolButtons tool={tool} onTool={setTool} />}
        {info && (
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {info.max.map((v, i) => (v - info.min[i]).toFixed(2)).join(' × ')} mm · {Math.round(info.triangles).toLocaleString()} triangles
          </span>
        )}
      </div>
      <div
        ref={mount}
        className={cn(
          'relative overflow-hidden rounded-lg border',
          theme === 'dark' ? 'bg-gradient-to-b from-neutral-800 to-neutral-950' : 'bg-gradient-to-b from-neutral-50 to-neutral-200',
          embed ? 'size-full rounded-none border-0' : compact ? 'min-h-72 flex-1' : 'h-[calc(100vh-15rem)] min-h-96',
        )}
      >
        {!info && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <div className="h-1.5 w-48 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            {progress < 1 ? `Loading ${Math.round(progress * 100)}% of ${formatBytes(size)}` : 'Building mesh…'}
          </div>
        )}
        {tools && scene && <ToolOverlay tool={tool} scene={scene} file={file.path} onTool={setTool} />}
        {error && <div className="absolute inset-0 flex items-center justify-center text-sm text-destructive">{error}</div>}
      </div>
      <p className={cn('text-xs text-muted-foreground', embed && 'hidden')}>Drag to orbit · right-drag to pan · scroll to zoom. Z up, units as stored (mm).</p>
    </div>
  )
}
