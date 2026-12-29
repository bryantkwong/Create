import { useEffect, useState } from 'react'
import { FlipHorizontal2Icon, MessageSquarePlusIcon, RulerIcon, ScissorsIcon, WeightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dots, Hint, Notes } from './notes'
import type { PartScene, Section } from './part-scene'
import type { Spot } from './stage'
import { StressPanel } from './stress-panel'

export type Tool = 'measure' | 'section' | 'stress' | 'note'

const TOOLS: { id: Tool; label: string; icon: React.ReactNode }[] = [
  { id: 'measure', label: 'Measure', icon: <RulerIcon /> },
  { id: 'section', label: 'Section', icon: <ScissorsIcon /> },
  { id: 'stress', label: 'Stress test', icon: <WeightIcon /> },
  { id: 'note', label: 'Note', icon: <MessageSquarePlusIcon /> },
]

export function ToolButtons({ tool, onTool }: { tool: Tool | null; onTool: (t: Tool | null) => void }) {
  return TOOLS.map((t) => (
    <Button key={t.id} size="xs" variant={tool === t.id ? 'secondary' : 'ghost'} aria-pressed={tool === t.id} onClick={() => onTool(tool === t.id ? null : t.id)}>
      {t.icon} {t.label}
    </Button>
  ))
}

/** What the chosen tool draws over the part. */
export function ToolOverlay({ tool, scene, file, onTool }: { tool: Tool | null; scene: PartScene; file: string; onTool: (t: Tool | null) => void }) {
  useEffect(() => scene.setAxes(tool !== null && tool !== 'note'), [scene, tool])
  return (
    <>
      <Notes stage={scene.stage} file={file} adding={tool === 'note'} onPlaced={() => onTool(null)} />
      {tool === 'measure' && <Measure scene={scene} />}
      {tool === 'section' && <SectionBar scene={scene} />}
      {tool === 'stress' && <StressPanel scene={scene} file={file} />}
    </>
  )
}

function Measure({ scene }: { scene: PartScene }) {
  const [spots, setSpots] = useState<Spot[]>([])
  useEffect(
    () =>
      scene.stage.onClick((x, y) => {
        const s = scene.stage.pick(x, y, true)
        if (s) setSpots((p) => (p.length === 2 ? [s] : [...p, s]))
      }),
    [scene],
  )
  useEffect(() => scene.setLine(spots.map((s) => s.point)), [scene, spots])
  useEffect(() => () => scene.setLine([]), [scene])
  if (spots.length < 2)
    return (
      <>
        <Dots stage={scene.stage} spots={spots} />
        <Hint>{spots.length ? 'Click the second point.' : 'Click two points. Points jump to a nearby corner.'}</Hint>
      </>
    )
  const d = spots[1].point.map((v, i) => Math.abs(v - spots[0].point[i]))
  return (
    <>
      <Dots stage={scene.stage} spots={spots} />
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-lg border bg-background/95 px-4 py-2 text-center text-sm shadow-lg tabular-nums backdrop-blur" role="status">
        <div className="text-base font-semibold">{Math.hypot(...d).toFixed(2)} mm</div>
        <div className="text-xs text-muted-foreground">
          X {d[0].toFixed(2)} · Y {d[1].toFixed(2)} · Z {d[2].toFixed(2)}
        </div>
        <div className="text-[11px] text-muted-foreground">Measured on the mesh: curves are approximate</div>
      </div>
    </>
  )
}

function SectionBar({ scene }: { scene: PartScene }) {
  const { min, max } = scene.info
  // Keeps the side whose cut face looks at the starting camera (+X, -Y, above).
  const middle = (axis: 0 | 1 | 2): Section => ({ axis, at: (min[axis] + max[axis]) / 2, flip: axis === 1 })
  const [s, setS] = useState(() => middle(2))
  useEffect(() => scene.setSection(s), [scene, s])
  useEffect(() => () => scene.setSection(null), [scene])
  const step = Math.max(0.01, Number(((max[s.axis] - min[s.axis]) / 400).toPrecision(1)))
  return (
    <div className="absolute bottom-3 left-1/2 flex w-[28rem] max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-lg border bg-background/95 px-3 py-2 text-sm shadow-lg backdrop-blur">
      {(['X', 'Y', 'Z'] as const).map((a, i) => (
        <Button key={a} size="xs" variant={s.axis === i ? 'secondary' : 'ghost'} aria-pressed={s.axis === i} onClick={() => setS(middle(i as 0 | 1 | 2))}>
          {a}
        </Button>
      ))}
      <input type="range" aria-label="Cut position" className="min-w-0 flex-1" min={min[s.axis]} max={max[s.axis]} step={step} value={s.at} onChange={(e) => setS({ ...s, at: Number(e.target.value) })} />
      <span className="w-20 text-right text-xs tabular-nums">{(s.at + 0).toFixed(1).replace('-0.0', '0.0')} mm</span>
      <Button size="icon-xs" variant="ghost" aria-label="Show the other side" title="Show the other side" onClick={() => setS({ ...s, flip: !s.flip })}>
        <FlipHorizontal2Icon />
      </Button>
    </div>
  )
}
