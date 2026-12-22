import { useState } from 'react'
import { AlertTriangleIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { api, useApi, type FileEntry } from '@/lib/api'
import { formatBytes, formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Chip } from '@/components/file-browser'

interface Inspect3mf {
  images: string[]
  slice: {
    predictionSeconds: number | null
    weightG: number | null
    nozzle: string | null
    supportUsed: boolean
    filaments: { type: string; color: string; usedG: number; usedM: number }[]
    warnings: { msg: string; level: number }[]
    objects: string[]
    slicerVersion: string | null
  } | null
  settings: Record<string, string | string[]> | null
  plate: { bbox_all?: number[]; bed_type?: string } | null
  hasGcode: boolean
  entries: { name: string; size: number }[]
}

const IMAGE_LABEL: Record<string, string> = {
  'Metadata/plate_1.png': 'Plate',
  'Metadata/top_1.png': 'Top',
  'Metadata/pick_1.png': 'Objects',
  'Metadata/plate_no_light_1.png': 'Flat',
  'Metadata/plate_1_small.png': 'Small',
}

const SETTING_LABEL: Record<string, string> = {
  printer_settings_id: 'Printer',
  print_settings_id: 'Process',
  filament_settings_id: 'Filament',
  layer_height: 'Layer height (mm)',
  wall_loops: 'Walls',
  sparse_infill_density: 'Infill',
  sparse_infill_pattern: 'Infill pattern',
  top_shell_layers: 'Top layers',
  bottom_shell_layers: 'Bottom layers',
  enable_support: 'Supports',
  support_type: 'Support type',
  brim_type: 'Brim',
  curr_bed_type: 'Plate',
  nozzle_temperature: 'Nozzle °C',
  hot_plate_temp: 'Bed °C (hot plate)',
  textured_plate_temp: 'Bed °C (textured)',
}

function show(v: string | string[] | undefined) {
  if (v == null) return '—'
  const arr = Array.isArray(v) ? [...new Set(v)] : [v]
  return arr.join(', ').replace(/^0$/, 'off').replace(/^1$/, 'on')
}

export function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

export function ThreeMfViewer({ file, compact }: { file: FileEntry; compact?: boolean }) {
  const { data, error } = useApi<Inspect3mf>(api.inspect(file.path))
  const [img, setImg] = useState('Metadata/plate_1.png')
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  if (!data) return <Skeleton className="h-96 w-full" />
  const s = data.slice
  const bbox = data.plate?.bbox_all
  const current = data.images.includes(img) ? img : data.images[0]

  return (
    <div className="flex flex-col gap-4">
      {current && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {data.images.map((n) => (
              <Chip key={n} active={n === current} onClick={() => setImg(n)}>
                {IMAGE_LABEL[n] ?? n}
              </Chip>
            ))}
          </div>
          <div className={cn('checker flex items-center justify-center overflow-hidden rounded-lg border', compact ? 'h-80' : 'h-[28rem]')}>
            <img src={api.thumb(file.path, current)} alt="" className="max-h-full max-w-full object-contain" />
          </div>
        </div>
      )}

      {s && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Estimated time" value={s.predictionSeconds != null ? formatDuration(s.predictionSeconds) : '—'} />
          <Stat label="Filament" value={s.weightG != null ? `${s.weightG.toFixed(2)} g` : '—'} sub={s.filaments[0] && `${s.filaments[0].usedM.toFixed(2)} m`} />
          <Stat
            label="Material"
            value={
              <span className="flex items-center gap-2">
                {s.filaments.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-full border" style={{ background: f.color }} />
                    {f.type}
                  </span>
                ))}
              </span>
            }
            sub={`Nozzle ${s.nozzle ?? '—'} mm`}
          />
          <Stat
            label="Footprint"
            value={bbox ? `${(bbox[2] - bbox[0]).toFixed(0)} × ${(bbox[3] - bbox[1]).toFixed(0)}` : '—'}
            sub={bbox ? 'mm on plate' : undefined}
          />
        </div>
      )}

      {s && s.warnings.length > 0 && (
        <div className="flex flex-col gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          {s.warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangleIcon className="size-4 text-amber-600" />
              <span className="font-mono text-xs">{w.msg}</span>
              <span className="text-xs text-muted-foreground">level {w.level}</span>
            </div>
          ))}
        </div>
      )}

      {data.settings && (
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {Object.entries(data.settings).map(([k, v]) => (
                <tr key={k}>
                  <td className="w-1/3 bg-muted/40 px-3 py-1.5 text-muted-foreground">{SETTING_LABEL[k] ?? k}</td>
                  <td className="px-3 py-1.5">{show(v)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <details className="rounded-lg border p-3 text-sm">
        <summary className="cursor-pointer text-muted-foreground">
          Archive contents · {data.entries.length} entries{s?.slicerVersion && ` · Bambu Studio ${s.slicerVersion}`}
        </summary>
        <ul className="mt-2 space-y-0.5 font-mono text-xs">
          {data.entries.map((e) => (
            <li key={e.name} className="flex justify-between gap-4">
              <span className="truncate">{e.name}</span>
              <span className="text-muted-foreground">{formatBytes(e.size)}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
