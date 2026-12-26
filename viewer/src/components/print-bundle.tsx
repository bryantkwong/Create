import { StarIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { ExportBundle } from '@/lib/api'
import { cn } from '@/lib/utils'
import { FileBrowser, FileCard, useVisible } from './file-browser'
import { usePreview } from './preview'

/** One part from exports/print-files, or an older exports/<name>/ folder. When it has a comparison, show the profile table and 3MF cards. */
export function PrintBundle({ bundle, recommended }: { bundle: ExportBundle; recommended: string[] }) {
  const { open } = usePreview()
  const files = useVisible(bundle.files)
  const cmp = bundle.compare
  if (!cmp) return <FileBrowser files={bundle.files} base={bundle.path} filters={false} />

  const fileFor = (rel: string | null) => (rel ? files.find((f) => f.path === `${bundle.path}/${rel}`) : undefined)
  const rowFiles = new Set(cmp.rows.map((r) => fileFor(r.file)?.path).filter(Boolean))
  const extras = files.filter((f) => !rowFiles.has(f.path))

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-semibold">{cmp.title}</h3>
        {cmp.spec && <span className="text-sm text-muted-foreground">{cmp.spec}</span>}
      </div>
      {cmp.note && <p className="-mt-1 text-xs text-muted-foreground">{cmp.note}</p>}

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {cmp.headers.map((h) => (
                <th key={h} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {cmp.rows.map((r) => {
              const f = fileFor(r.file)
              const rec = f && recommended.includes(f.path)
              return (
                <tr
                  key={r.label}
                  onClick={() => f && open(f.path)}
                  className={cn('cursor-pointer hover:bg-muted/50', rec && 'bg-emerald-500/10 hover:bg-emerald-500/15')}
                >
                  {r.cells.map((c, i) => (
                    <td key={i} className={cn('px-3 py-2 whitespace-nowrap', i === 0 && 'font-medium capitalize')}>
                      {i === 0 ? (
                        <span className="inline-flex items-center gap-1.5">
                          {c}
                          {rec && (
                            <Badge className="bg-emerald-600 text-white">
                              <StarIcon className="size-3" /> Recommended
                            </Badge>
                          )}
                        </span>
                      ) : (
                        <span className={cn(c === '—' && 'text-muted-foreground')}>{c}</span>
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {cmp.rows.map((r) => {
          const f = fileFor(r.file)
          if (!f) return null
          const rec = recommended.includes(f.path)
          return (
            <FileCard
              key={f.path}
              file={f}
              label={r.label}
              highlight={rec}
              badge={rec ? <Badge className="bg-emerald-600 text-white"><StarIcon className="size-3" /></Badge> : undefined}
            />
          )
        })}
        {extras.map((f) => {
          const rec = recommended.includes(f.path)
          return (
            <FileCard
              key={f.path}
              file={f}
              highlight={rec}
              badge={rec ? <Badge className="bg-emerald-600 text-white"><StarIcon className="size-3" /></Badge> : undefined}
            />
          )
        })}
      </div>
    </div>
  )
}
