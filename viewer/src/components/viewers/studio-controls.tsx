import { useState } from 'react'
import { LampIcon, RotateCcwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { MAX_BOXES, sameRig, type Look, type Softbox } from './studio-light'

/** A labelled range input for the viewer toolbar. Double-click returns to `reset`. */
export function Slider({
  label,
  caption,
  icon,
  text,
  min,
  max,
  step,
  value,
  reset,
  disabled,
  wide,
  onChange,
}: {
  label: string
  /** Visible name; `label` is always the accessible name and tooltip */
  caption?: string
  icon?: React.ReactNode
  text: string
  min: number
  max: number
  step: number
  value: number
  reset: number
  disabled?: boolean
  wide?: boolean
  onChange: (v: number) => void
}) {
  return (
    <label className={cn('ml-1 flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground', disabled && 'opacity-40')}>
      {icon}
      {caption}
      <input
        type="range"
        aria-label={label}
        title={`${label} (double-click to reset)`}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(reset)}
        className={cn('accent-primary', wide ? 'w-28' : 'w-16')}
      />
      <span className="min-w-11 text-left tabular-nums">{text}</span>
    </label>
  )
}

/** Colour swatch that opens the system picker. */
export function ColorWell({ label, caption, value, onChange, onReset }: { label: string; caption?: string; value: string; onChange: (hex: string) => void; onReset?: () => void }) {
  return (
    <span className="flex items-center gap-1 text-xs text-muted-foreground">
      <label className="flex cursor-pointer items-center gap-1.5">
        {caption}
        <input
          type="color"
          aria-label={label}
          title={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-5 w-7 cursor-pointer appearance-none rounded border bg-transparent p-0 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0"
        />
      </label>
      {onReset && (
        <button type="button" onClick={onReset} aria-label={`Reset ${label.toLowerCase()}`} title={`Reset ${label.toLowerCase()}`} className="rounded p-0.5 hover:text-foreground">
          <RotateCcwIcon className="size-3" />
        </button>
      )}
    </span>
  )
}

/** Number of softboxes, then colour, angle, height and power for one of them or for the whole rig. */
export function SoftboxControls({ look, original, onChange }: { look: Look; original: Look; onChange: (look: Look) => void }) {
  const [picked, setPicked] = useState<number | null>(null) // null = all
  const at = picked !== null && picked < look.count ? picked : null
  const box = at === null ? null : look.boxes[at]
  const base = at === null ? null : original.boxes[at]
  const edit = (patch: Partial<Softbox>) =>
    onChange({ ...look, boxes: look.boxes.map((b, i) => (at === null || i === at ? { ...b, ...patch } : b)) })
  const active = look.boxes.slice(0, look.count)
  const level = box ? box.level : look.rigLevel
  const chip = (on: boolean) => cn('flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium', on ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:bg-muted')

  return (
    <div role="group" aria-label="Softbox controls" className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1">
      <Slider
        label="Number of softboxes"
        caption="Softboxes"
        icon={<LampIcon className="size-3.5" />}
        min={1}
        max={MAX_BOXES}
        step={1}
        value={look.count}
        reset={original.count}
        onChange={(count) => onChange({ ...look, count })}
        text={String(look.count)}
      />
      <div className="flex flex-wrap items-center gap-0.5">
        <button type="button" aria-pressed={at === null} onClick={() => setPicked(null)} className={chip(at === null)}>
          All
        </button>
        {active.map((b, i) => (
          <button key={b.name} type="button" aria-pressed={at === i} onClick={() => setPicked(i)} className={chip(at === i)}>
            <span className="size-2.5 rounded-full border border-black/20" style={{ background: b.color }} />
            {b.name}
          </button>
        ))}
      </div>
        {/* Always in the layout, so the scene doesn't jump when it appears. */}
        <Button
          size="xs"
          variant="ghost"
          className={cn('ml-auto', sameRig(look, original) && 'invisible')}
          onClick={() => onChange(look.wall ? { ...original, wall: look.wall } : original)}
        >
          <RotateCcwIcon /> Reset lights
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-1">
      <ColorWell label={box ? `${box.name} color` : 'Color of all softboxes'} caption="Color" value={(box ?? look.boxes[0]).color} onChange={(color) => edit({ color })} />
      <Slider
        label={box ? `${box.name} angle around the subject` : 'Turn the whole rig'}
        caption="Angle"
        wide
        min={-180}
        max={180}
        step={1}
        value={box ? box.angle : look.rig}
        reset={base ? base.angle : 0}
        onChange={(v) => (box ? edit({ angle: v }) : onChange({ ...look, rig: v }))}
        text={`${box ? box.angle : look.rig}°`}
      />
      <Slider
        label={box ? `${box.name} height` : 'Pick one softbox to set its height'}
        caption="Height"
        wide
        min={0}
        max={90}
        step={1}
        value={box ? box.height : 0}
        reset={base ? base.height : 0}
        disabled={!box}
        onChange={(v) => edit({ height: v })}
        text={box ? `${box.height}°` : '–'}
      />
      <Slider
        label={box ? `${box.name} power` : 'Power of all softboxes'}
        caption="Power"
        wide
        min={0}
        max={3}
        step={0.05}
        value={level}
        reset={1}
        onChange={(v) => (box ? edit({ level: v }) : onChange({ ...look, rigLevel: v }))}
        text={`${Math.round(level * 100)}%`}
      />
      </div>
    </div>
  )
}
