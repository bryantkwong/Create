import { useState } from 'react'
import { ShapesIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { api, useApi, type FileEntry } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Stat } from './threemf-viewer'

interface InspectSc {
  name: string | null
  format: string | null
  units: string | null
  app: string | null
  hasThumbnail: boolean
  params: { name: string; expr: string; unit: string }[]
  features: { id: number; name: string; type: string; operation: string | null; suppressed: boolean }[]
  bodies: string[]
  entries: { name: string; size: number }[]
}

export function SolidCraftViewer({ file, compact }: { file: FileEntry; compact?: boolean }) {
  const { data, error } = useApi<InspectSc>(api.inspect(file.path))
  const [all, setAll] = useState(false)
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  if (!data) return <Skeleton className="h-96 w-full" />
  const feats = all ? data.features : data.features.slice(0, 12)
  const meshBytes = data.entries.filter((e) => /\.(bin|mesh)$/.test(e.name)).reduce((a, e) => a + e.size, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className={cn('checker flex items-center justify-center overflow-hidden rounded-lg border', compact ? 'h-[50vh]' : 'h-[26rem]')}>
        {data.hasThumbnail ? (
          <img src={api.thumb(file.path)} alt="" className="max-h-full max-w-full object-contain" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
            <ShapesIcon className="size-10 text-indigo-500" strokeWidth={1.5} />
            No thumbnail saved in this SolidCraft file
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Document" value={data.name ?? '—'} sub={data.format} />
        <Stat label="Features" value={data.features.length} sub={`${data.features.filter((f) => f.suppressed).length} suppressed`} />
        <Stat label="Parameters" value={data.params.length} sub={data.units ? `units: ${data.units}` : undefined} />
        <Stat label="Bodies" value={data.bodies.length || '—'} sub={meshBytes ? `${formatBytes(meshBytes)} mesh cache` : data.app && `SolidCraft ${data.app}`} />
      </div>

      {data.params.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <div className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">Parameters</div>
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {data.params.map((p) => (
                <tr key={p.name}>
                  <td className="w-1/3 px-3 py-1.5 font-medium">{p.name}</td>
                  <td className="px-3 py-1.5 font-mono text-xs">{p.expr}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data.features.length > 0 && (
        <div className="overflow-hidden rounded-lg border">
          <div className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">Feature timeline</div>
          <ol className="divide-y text-sm">
            {feats.map((f) => (
              <li key={f.id} className={cn('flex items-center gap-3 px-3 py-1.5', f.suppressed && 'opacity-50 line-through')}>
                <span className="w-6 text-right text-xs text-muted-foreground tabular-nums">{f.id}</span>
                <span className="flex-1 truncate">{f.name}</span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {f.type}
                </Badge>
                {f.operation && <span className="hidden text-xs text-muted-foreground sm:inline">{f.operation.replace(/_/g, ' ')}</span>}
              </li>
            ))}
          </ol>
          {data.features.length > 12 && (
            <button className="w-full border-t py-1.5 text-xs text-muted-foreground hover:bg-muted/50" onClick={() => setAll((a) => !a)}>
              {all ? 'Show fewer' : `Show all ${data.features.length}`}
            </button>
          )}
        </div>
      )}

      {data.bodies.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-muted-foreground">Bodies:</span>
          {data.bodies.map((b) => (
            <Badge key={b} variant="secondary">
              {b}
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}
