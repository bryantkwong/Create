import { useEffect, useRef, useState } from 'react'
import { ArrowDownIcon, PlayIcon, SquareIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api, post, putApi, useApi } from '@/lib/api'
import { formatRelative } from '@/lib/format'
import type { Region } from '@/lib/stress/mesh'
import { MODES, PLA_LIMITS, SETTLED, type Field, type Mode, type Setup, type StressResult, type Support } from '@/lib/stress/solve'
import { cn } from '@/lib/utils'
import type { SavedStress } from '../../../server/types'
import { Hint } from './notes'
import { RAMP, type PartScene } from './part-scene'
import type { Vec3 } from './stage'

const HOLD = '#2563eb'
const LOAD = '#dc2626'
const AXES: { label: string; dir: Vec3 }[] = ['X', 'Y', 'Z'].flatMap((a, i) => [1, -1].map((s) => ({ label: `${s > 0 ? '+' : '−'}${a}`, dir: [0, 1, 2].map((k) => (k === i ? s : 0)) as Vec3 })))
const same = (a: Vec3 | null, b: Vec3) => a !== null && a.every((v, i) => v === b[i])
const mpa = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toString())
const place = (p: Vec3) => p.map((v) => Math.round(v)).join(', ')

/** Mark what holds the part and where the load goes, then estimate the stress. Runs in the browser. */
export function StressPanel({ scene, file }: { scene: PartScene; file: string }) {
  const span = Math.max(...scene.info.max.map((v, i) => v - scene.info.min[i]))
  const [supports, setSupports] = useState<Support[]>([])
  const [load, setLoad] = useState<Region | null>(null)
  const [kg, setKg] = useState('1')
  const [down, setDown] = useState<Vec3 | null>(null)
  const [mode, setMode] = useState<Mode>('balanced')
  const [limits, setLimits] = useState({ along: String(PLA_LIMITS.along), across: String(PLA_LIMITS.across) })
  const [marking, setMarking] = useState<'support' | 'load' | null>('support')
  const [run, setRun] = useState<{ share: number; text: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<{ result: StressResult; field: Field; setup: Setup } | null>(null)
  const [bent, setBent] = useState(true)
  const worker = useRef<Worker | null>(null)
  const { data: saved } = useApi<SavedStress[]>(api.stress(file))

  // Any change to the test makes the shown answer out of date.
  const edit = (f: () => void) => {
    f()
    setDone(null)
    setError(null)
  }

  useEffect(() => {
    if (!marking) return
    return scene.stage.onClick((x, y) => {
      const spot = scene.stage.pick(x, y)
      if (!spot) return
      const region: Region = { point: spot.point, normal: spot.normal, radius: Math.max(2, Math.round(span * 0.06)), band: null }
      setDone(null)
      setError(null)
      if (marking === 'support') setSupports((s) => [...s, { ...region, kind: 'fixed' }])
      else setLoad(region)
      setMarking(null)
    })
  }, [marking, scene, span])

  useEffect(() => {
    scene.setRegions(done ? [] : [...supports.map((region) => ({ region, color: HOLD })), ...(load ? [{ region: load, color: LOAD }] : [])])
    scene.setArrow(load && down && !done ? { at: load.point, dir: down } : null)
  }, [scene, supports, load, down, done])

  const peak = done ? Math.max(done.result.fine.along / done.setup.limits.along, done.result.fine.across / done.setup.limits.across) : 0
  const bend = done && bent ? Math.min(1000, (span * 0.06) / Math.max(done.result.fine.movement, 1e-6)) : 0
  useEffect(() => {
    scene.setResult(done ? { field: done.field, top: peak, bend } : null)
  }, [scene, done, peak, bend])
  useEffect(
    () => () => {
      worker.current?.terminate()
      scene.setRegions([])
      scene.setArrow(null)
      scene.setResult(null)
    },
    [scene],
  )

  const stop = () => {
    worker.current?.terminate()
    worker.current = null
    setRun(null)
  }
  const start = () => {
    if (!load || !down) return
    const setup: Setup = {
      v: 1,
      supports,
      load: { ...load, kg: Number(kg), down },
      print: { mode, wall: MODES[mode].wall, core: MODES[mode].core },
      limits: { along: Number(limits.along), across: Number(limits.across) },
    }
    setError(null)
    setDone(null)
    setMarking(null)
    setRun({ share: 0, text: 'Starting' })
    const w = new Worker(new URL('../../lib/stress/worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onerror = (e) => {
      stop()
      setError(e.message || 'The test could not start')
    }
    w.onmessage = ({ data }: MessageEvent<{ share: number; text: string } & { error?: string; result?: StressResult; field?: Field }>) => {
      if (data.error) {
        stop()
        setError(data.error)
      } else if (data.result && data.field) {
        stop()
        setDone({ result: data.result, field: data.field, setup })
        post<SavedStress[]>('/drafts/stress', { path: file, setup, result: data.result }).then(
          (list) => putApi(api.stress(file), list),
          (e: Error) => setError(`Not saved: ${e.message}`),
        )
      } else setRun({ share: data.share, text: data.text })
    }
    w.postMessage({ pos: scene.positions, setup })
  }
  const reuse = ({ setup: s }: SavedStress) =>
    edit(() => {
      const { kg, down, ...region } = s.load
      setSupports(s.supports)
      setLoad(region)
      setKg(String(kg))
      setDown(down)
      setMode(s.print.mode)
      setLimits({ along: String(s.limits.along), across: String(s.limits.across) })
      setMarking(null)
    })

  const missing = !supports.length ? 'Mark what holds the part' : !load ? 'Mark where the load goes' : !(Number(kg) > 0) ? 'Enter the load' : !down ? 'Choose which way is down' : null
  const r = done?.result
  return (
    <>
      <div className="absolute top-3 right-3 z-20 flex max-h-[calc(100%-1.5rem)] w-72 max-w-[calc(100%-1.5rem)] flex-col gap-3 overflow-y-auto rounded-lg border bg-background/95 p-3 text-sm shadow-lg backdrop-blur">
        <fieldset disabled={Boolean(run)} className={cn('flex flex-col gap-3', done && 'hidden')}>
          <Group title="1. What holds it">
            {supports.map((s, i) => (
              <Marked
                key={i}
                color={HOLD}
                region={s}
                span={span}
                onChange={(region) => edit(() => setSupports(supports.map((o, k) => (k === i ? { ...o, ...region } : o))))}
                onRemove={() => edit(() => setSupports(supports.filter((_, k) => k !== i)))}
              >
                <Choice
                  value={s.kind}
                  options={[
                    ['fixed', 'Fixed', 'Held in every direction, like a screw or glue'],
                    ['push', 'Can only push', 'Rests against something, but can lift off'],
                  ]}
                  onChange={(kind) => edit(() => setSupports(supports.map((o, k) => (k === i ? { ...o, kind } : o))))}
                />
              </Marked>
            ))}
            <Button size="sm" variant={marking === 'support' ? 'default' : 'outline'} onClick={() => setMarking(marking === 'support' ? null : 'support')}>
              {marking === 'support' ? 'Click the part…' : supports.length ? 'Add another' : 'Mark a spot'}
            </Button>
          </Group>
          <Group title="2. The load">
            {load && <Marked color={LOAD} region={load} span={span} onChange={(region) => edit(() => setLoad({ ...load, ...region }))} onRemove={() => edit(() => setLoad(null))} />}
            {!load && (
              <Button size="sm" variant={marking === 'load' ? 'default' : 'outline'} onClick={() => setMarking(marking === 'load' ? null : 'load')}>
                {marking === 'load' ? 'Click the part…' : 'Mark a spot'}
              </Button>
            )}
            <label className="flex items-center gap-2">
              Weight <Input type="number" min={0} step="any" value={kg} onChange={(e) => edit(() => setKg(e.target.value))} className="h-7 w-20" /> kg
            </label>
            <div className="flex flex-col gap-1">
              <span>Which way is down when it is in use?</span>
              <div className="flex flex-wrap gap-1">
                <Button size="xs" variant="outline" title="Turn the view the way the part hangs, then press this" onClick={() => edit(() => setDown(scene.downOnScreen()))}>
                  <ArrowDownIcon /> Down on screen
                </Button>
                {AXES.map((a) => (
                  <Button key={a.label} size="xs" variant={same(down, a.dir) ? 'default' : 'outline'} aria-pressed={same(down, a.dir)} onClick={() => edit(() => setDown(a.dir))}>
                    {a.label}
                  </Button>
                ))}
              </div>
            </div>
          </Group>
          <Group title="3. How it is printed">
            <select value={mode} onChange={(e) => edit(() => setMode(e.target.value as Mode))} aria-label="Print settings" className="h-8 rounded-lg border bg-background px-2">
              {(Object.keys(MODES) as Mode[]).map((m) => (
                <option key={m} value={m}>
                  {MODES[m].label}
                </option>
              ))}
            </select>
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">
                Limits for PLA: {limits.along} MPa along the layers, {limits.across} across
              </summary>
              <div className="mt-2 flex flex-col gap-1.5 text-xs">
                {(['along', 'across'] as const).map((k) => (
                  <label key={k} className="flex items-center gap-2">
                    <Input type="number" min={0} step="any" value={limits[k]} onChange={(e) => edit(() => setLimits({ ...limits, [k]: e.target.value }))} className="h-7 w-20" /> MPa {k === 'along' ? 'along the layers' : 'across them (a guess)'}
                  </label>
                ))}
              </div>
            </details>
          </Group>
        </fieldset>

        {run ? (
          <div className="flex flex-col gap-1.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(run.share * 100)}%` }} />
            </div>
            <span className="text-xs text-muted-foreground">{run.text}. Takes up to a minute or two.</span>
            <Button size="sm" variant="outline" onClick={stop}>
              <SquareIcon /> Cancel
            </Button>
          </div>
        ) : (
          !done && (
            <Button size="sm" disabled={Boolean(missing)} onClick={start}>
              <PlayIcon /> {missing ?? 'Run the test'}
            </Button>
          )
        )}
        {error && <p className="text-xs text-destructive">{error}</p>}

        {r && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground">
              {done!.setup.load.kg} kg, {MODES[done!.setup.print.mode].label}
            </p>
            {r.margin === null ? (
              <p className="font-medium text-amber-700 dark:text-amber-400">
                Not settled. A coarser and a finer grid differ by {Math.round(r.disagreement * 100)}%, more than {SETTLED * 100}%, so there is no margin to quote. Try larger spots, or look for a sharp inside corner.
              </p>
            ) : (
              <p className={cn('text-base font-semibold', r.margin < 1 ? 'text-destructive' : r.margin < 2 && 'text-amber-700 dark:text-amber-400')}>
                {r.margin < 1 ? `Estimated over the limit: ${(1 / r.margin).toFixed(1)} times too much` : `Estimated margin: ${r.margin >= 20 ? 'over 20' : r.margin.toFixed(1)} times`}
              </p>
            )}
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs tabular-nums">
              <dt className="text-muted-foreground">Stress along the layers</dt>
              <dd>
                {mpa(r.fine.along)} of {done!.setup.limits.along} MPa
              </dd>
              <dt className="text-muted-foreground">Stress across the layers</dt>
              <dd>
                {mpa(r.fine.across)} of {done!.setup.limits.across} MPa
              </dd>
              <dt className="text-muted-foreground">Worst spot at X, Y, Z</dt>
              <dd>{place(r.governs === 'along' ? r.fine.alongAt : r.fine.acrossAt)} mm</dd>
              <dt className="text-muted-foreground">The load moves down</dt>
              <dd>{r.fine.loadMovement.toFixed(2)} mm</dd>
            </dl>
            <div className="flex flex-col gap-0.5">
              <div className="h-2.5 rounded" style={{ background: `linear-gradient(to right, ${RAMP.join(', ')})` }} />
              <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                <span>0</span>
                <span>share of the limit</span>
                <span>{peak < 0.1 ? (peak * 100).toFixed(1) : Math.round(peak * 100)}%</span>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={bent} onChange={(e) => setBent(e.target.checked)} /> Show the bend{bent && `, ${Math.round(bend)} times larger than real`}
            </label>
            <p className="text-xs text-muted-foreground">
              An estimate, not a test. The marked spots themselves are not counted. It leaves out {r.leftOut.join('; ')}. Try the real thing with a light load first, away from people.
            </p>
            <Button size="sm" variant="outline" onClick={() => setDone(null)}>
              Change the test
            </Button>
          </div>
        )}

        {!done && !run && saved && saved.length > 0 && (
          <Group title="Earlier tests">
            {saved.slice(0, 5).map((s) => (
              <button key={s.created} type="button" onClick={() => reuse(s)} className="rounded-md border px-2 py-1 text-left text-xs hover:bg-muted" title="Load this setup">
                {s.setup.load.kg} kg, {s.setup.print.mode}: {s.result.margin === null ? 'not settled' : `${s.result.margin.toFixed(1)} times`}
                <span className="text-muted-foreground"> · {formatRelative(Date.parse(s.created))}</span>
              </button>
            ))}
          </Group>
        )}
      </div>
      {marking && !run && <Hint>{marking === 'support' ? 'Click where something holds the part.' : 'Click where the load sits.'}</Hint>}
    </>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-medium text-muted-foreground">{title}</h4>
      {children}
    </section>
  )
}

function Choice<T extends string>({ value, options, onChange }: { value: T; options: [T, string, string?][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map(([v, label, title]) => (
        <Button key={v} size="xs" title={title} variant={v === value ? 'secondary' : 'ghost'} aria-pressed={v === value} onClick={() => onChange(v)}>
          {label}
        </Button>
      ))}
    </div>
  )
}

type Shape = 'spot' | '0' | '1' | '2' | 'face'

/** One marked place: a round spot, a band like a strap or rail, or the whole smooth face. */
function Marked({ color, region, span, onChange, onRemove, children }: { color: string; region: Region; span: number; onChange: (r: Pick<Region, 'radius' | 'band'>) => void; onRemove: () => void; children?: React.ReactNode }) {
  const shape: Shape = region.radius === null ? 'face' : region.band == null ? 'spot' : (String(region.band) as Shape)
  const radius = region.radius ?? Math.max(2, Math.round(span * 0.06))
  return (
    <div className="flex flex-col gap-1.5 rounded-md border p-2" style={{ borderLeft: `4px solid ${color}` }}>
      <div className="flex items-center text-xs text-muted-foreground tabular-nums">
        at {place(region.point)} mm
        <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label="Remove this spot" onClick={onRemove}>
          <Trash2Icon />
        </Button>
      </div>
      {children}
      <Choice<Shape>
        value={shape}
        options={[
          ['spot', 'Round'],
          ['0', 'Band X', 'Runs along X, like a strap or rail'],
          ['1', 'Band Y', 'Runs along Y, like a strap or rail'],
          ['2', 'Band Z', 'Runs along Z, like a strap or rail'],
          ['face', 'Whole face'],
        ]}
        onChange={(s) => onChange(s === 'face' ? { radius: null, band: null } : { radius, band: s === 'spot' ? null : (Number(s) as 0 | 1 | 2) })}
      />
      {shape !== 'face' && (
        <label className="flex items-center gap-2 text-xs">
          <input type="range" min={1} max={Math.max(10, Math.round(span / 2))} step={0.5} value={radius} onChange={(e) => onChange({ radius: Number(e.target.value), band: region.band })} className="min-w-0 flex-1" />
          <span className="w-16 text-right tabular-nums">{radius * 2} mm wide</span>
        </label>
      )}
    </div>
  )
}
