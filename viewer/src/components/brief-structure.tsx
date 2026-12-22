import { useState } from 'react'
import { ChevronRightIcon, CircleHelpIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { BriefStructure } from '@/lib/api'
import { cn } from '@/lib/utils'

/** Render a markdown table cell inline: links and emphasis stripped, text kept. */
export function plain(s: string) {
  return s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '')
}

const LABEL_TONE: Record<string, string> = {
  'must have': 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  prefer: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  'outside scope': 'border-border bg-muted text-muted-foreground',
  tradeoff: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
}

export function Priorities({ matters }: { matters: BriefStructure['matters'] }) {
  if (!matters.length) return null
  return (
    <dl className="grid gap-2 sm:grid-cols-2">
      {matters.map((m) => (
        <div key={m.label} className="rounded-lg border p-3">
          <dt>
            <Badge variant="outline" className={cn('font-medium', LABEL_TONE[m.label.toLowerCase()])}>{m.label}</Badge>
          </dt>
          <dd className="mt-1.5 text-sm leading-snug">{plain(m.text)}</dd>
        </div>
      ))}
    </dl>
  )
}

const PRIORITY_TONE: Record<string, string> = {
  must: 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
  should: 'border-sky-500/40 text-sky-700 dark:text-sky-300',
  could: 'border-border text-muted-foreground',
}

export function Requirements({ items }: { items: BriefStructure['requirements'] }) {
  const [openId, setOpenId] = useState<string | null>(null)
  if (!items.length) return null
  return (
    <div className="divide-y overflow-hidden rounded-xl border bg-card">
      {items.map((r) => {
        const dropped = /^~~/.test(r.text.trim())
        const open = openId === r.id
        return (
          <div key={r.id} className={cn(dropped && 'opacity-60')}>
            <button type="button" onClick={() => setOpenId(open ? null : r.id)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-muted/40" aria-expanded={open}>
              <span className="mt-0.5 w-9 shrink-0 font-mono text-xs font-semibold text-muted-foreground">{r.id}</span>
              <span className={cn('min-w-0 flex-1 text-sm leading-snug', !open && 'line-clamp-2', dropped && 'line-through')}>{plain(r.text)}</span>
              {r.priority && r.priority !== '—' && (
                <Badge variant="outline" className={cn('shrink-0 font-normal', PRIORITY_TONE[r.priority.toLowerCase()])}>{r.priority}</Badge>
              )}
              <ChevronRightIcon className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
            </button>
            {open && (
              <dl className="grid gap-2 border-t bg-muted/20 px-3 py-2.5 pl-15 text-sm sm:grid-cols-2">
                {r.source && (
                  <div>
                    <dt className="text-xs text-muted-foreground">Source</dt>
                    <dd>{plain(r.source)}</dd>
                  </div>
                )}
                {r.evidence && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Current evidence</dt>
                    <dd>{plain(r.evidence)}</dd>
                  </div>
                )}
                {r.check && (
                  <div>
                    <dt className="text-xs text-muted-foreground">How to check</dt>
                    <dd>{plain(r.check)}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function Questions({ items }: { items: BriefStructure['questions'] }) {
  const real = items.filter((q) => q.question && !/^\[/.test(q.question))
  if (!real.length) return null
  return (
    <ul className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
      {real.map((q, i) => (
        <li key={i} className="flex gap-2 text-sm">
          <CircleHelpIcon className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div>
            <div className="font-medium">{plain(q.question)}</div>
            {q.proposed && <div className="text-xs text-muted-foreground">Default: {plain(q.proposed)}</div>}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function DecisionLog({ items }: { items: BriefStructure['decisions'] }) {
  const [all, setAll] = useState(false)
  const real = items.filter((d) => d.what && !/^\[/.test(d.what))
  if (!real.length) return null
  const shown = all ? real : real.slice(0, 4)
  return (
    <div className="flex flex-col gap-2">
      <ol className="relative flex flex-col gap-3 border-l pl-4">
        {shown.map((d, i) => (
          <li key={i} className="relative text-sm">
            <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-border" />
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{d.when}</span>
              {d.affects && d.affects !== '—' && d.affects.split(/[,\s]+/).filter(Boolean).map((id) => (
                <Badge key={id} variant="outline" className="h-4 px-1.5 font-mono text-[10px] font-normal">{id}</Badge>
              ))}
            </div>
            <div className="leading-snug">{plain(d.what)}</div>
          </li>
        ))}
      </ol>
      {real.length > 4 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="self-start text-xs text-muted-foreground hover:text-foreground">
          {all ? 'Show recent only' : `Show all ${real.length}`}
        </button>
      )}
    </div>
  )
}
