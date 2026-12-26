import { CircleHelpIcon } from 'lucide-react'
import type { BriefStructure } from '@/lib/api'

/** Render a markdown table cell inline: links and emphasis stripped, text kept. */
export function plain(s: string) {
  return s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`~]/g, '')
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
