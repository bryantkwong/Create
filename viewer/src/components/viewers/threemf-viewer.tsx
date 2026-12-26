import { useState } from 'react'
import { AlertTriangleIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { api, useApi, type FileEntry } from '@/lib/api'
import { formatBytes, formatDuration } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Chip } from '@/components/file-browser'

interface PlateDetail {
  index: number
  name: string
  predictionSeconds: number | null
  weightG: number | null
  filaments: { id?: string | null; type: string; color: string; usedG: number; usedM: number }[]
  warnings: { msg: string; level: number }[]
  objects: string[]
  overrides: Record<string, string>
  extruder: string | null
  plate: { bbox_all?: number[]; bed_type?: string } | null
  images: string[]
  hasGcode: boolean
}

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
  plates?: PlateDetail[]
  settings: Record<string, string | string[]> | null
  plate: { bbox_all?: number[]; bed_type?: string } | null
  hasGcode: boolean
  entries: { name: string; size: number }[]
}

function imageLabel(name: string): string {
  if (/^Metadata\/plate_\d+\.png$/.test(name)) return 'Plate'
  if (/^Metadata\/top_\d+\.png$/.test(name)) return 'Top'
  if (/^Metadata\/pick_\d+\.png$/.test(name)) return 'Objects'
  if (/^Metadata\/plate_no_light_\d+\.png$/.test(name)) return 'Flat'
  if (/^Metadata\/plate_\d+_small\.png$/.test(name)) return 'Small'
  return name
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
  const [plateIdx, setPlateIdx] = useState(1)
  const [img, setImg] = useState('Metadata/plate_1.png')
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  if (!data) return <Skeleton className="h-96 w-full" />
  const s = data.slice
  const plates = data.plates ?? []
  const multi = plates.length > 1
  const activePlate = multi ? (plates.find((p) => p.index === plateIdx) ?? plates[0]) : plates[0]
  const activeImages = activePlate?.images?.length ? activePlate.images : data.images
  const bbox = activePlate?.plate?.bbox_all ?? data.plate?.bbox_all
  const current = activeImages.includes(img) ? img : activeImages[0]
  const activeSec = multi ? activePlate?.predictionSeconds : s?.predictionSeconds
  const activeG = multi ? activePlate?.weightG : s?.weightG
  const activeFilaments = multi && activePlate?.filaments?.length ? activePlate.filaments : (s?.filaments ?? [])
  const activeWarnings = multi ? (activePlate?.warnings ?? []) : (s?.warnings ?? [])
  const effectiveSettings: Record<string, string | string[]> | null = data.settings
    ? { ...data.settings, ...(activePlate?.overrides ?? {}) }
    : activePlate && Object.keys(activePlate.overrides).length > 0
      ? activePlate.overrides
      : null

  return (
    <div className="flex flex-col gap-4">
      {multi && (
        <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{plates.length} plates in project</span>
            {s && (
              <span>
                Total: {s.predictionSeconds != null ? formatDuration(s.predictionSeconds) : '—'} ·{' '}
                {s.weightG != null ? `${s.weightG.toFixed(2)} g` : '—'}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {plates.map((p) => (
              <Chip
                key={p.index}
                active={p.index === activePlate?.index}
                onClick={() => {
                  setPlateIdx(p.index)
                  setImg(`Metadata/plate_${p.index}.png`)
                }}
              >
                {p.index}. {p.name}
                {p.predictionSeconds != null && ` · ${formatDuration(p.predictionSeconds)}`}
              </Chip>
            ))}
          </div>
        </div>
      )}

      {current && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {activeImages.map((n) => (
              <Chip key={n} active={n === current} onClick={() => setImg(n)}>
                {imageLabel(n)}
              </Chip>
            ))}
          </div>
          <div className={cn('checker flex items-center justify-center overflow-hidden rounded-lg border', compact ? 'h-[50vh]' : 'h-[28rem]')}>
            <img src={api.thumb(file.path, current)} alt="" className="max-h-full max-w-full object-contain" />
          </div>
        </div>
      )}

      {s && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat
            label={multi ? `Plate ${activePlate?.index} time` : 'Estimated time'}
            value={activeSec != null ? formatDuration(activeSec) : '—'}
            sub={multi && s.predictionSeconds != null ? `${formatDuration(s.predictionSeconds)} all plates` : undefined}
          />
          <Stat
            label={multi ? `Plate ${activePlate?.index} filament` : 'Filament'}
            value={activeG != null ? `${activeG.toFixed(2)} g` : '—'}
            sub={
              multi && s.weightG != null
                ? `${s.weightG.toFixed(2)} g all plates`
                : activeFilaments[0] && `${activeFilaments[0].usedM.toFixed(2)} m`
            }
          />
          <Stat
            label="Material"
            value={
              <span className="flex flex-wrap items-center gap-2">
                {activeFilaments.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-full border" style={{ background: f.color }} />
                    {f.type}
                  </span>
                ))}
              </span>
            }
            sub={`Nozzle ${s.nozzle ?? '—'} mm${activePlate?.extruder ? ` · Slot #${activePlate.extruder}` : ''}`}
          />
          <Stat
            label="Footprint"
            value={bbox ? `${(bbox[2] - bbox[0]).toFixed(0)} × ${(bbox[3] - bbox[1]).toFixed(0)}` : '—'}
            sub={bbox ? 'mm on plate' : undefined}
          />
        </div>
      )}

      {activeWarnings.length > 0 && (
        <div className="flex flex-col gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          {activeWarnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangleIcon className="size-4 text-amber-600" />
              <span className="font-mono text-xs">{w.msg}</span>
              <span className="text-xs text-muted-foreground">level {w.level}</span>
            </div>
          ))}
        </div>
      )}

      {effectiveSettings && (
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {Object.entries(effectiveSettings).map(([k, v]) => {
                const overridden = multi && activePlate && k in activePlate.overrides && show(data.settings?.[k]) !== show(v)
                return (
                  <tr key={k} className={cn(overridden && 'bg-emerald-500/5')}>
                    <td className="w-1/3 bg-muted/40 px-3 py-1.5 text-muted-foreground">{SETTING_LABEL[k] ?? k}</td>
                    <td className="px-3 py-1.5">
                      <span>{show(v)}</span>
                      {overridden && <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">(plate override)</span>}
                    </td>
                  </tr>
                )
              })}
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
