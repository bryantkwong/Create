import { useMemo, useState } from 'react'
import { useLocation } from 'wouter'
import { FolderKanbanIcon, GitBranchIcon } from 'lucide-react'
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { api, useApi, type IndexEntry, type ProjectSummary } from '@/lib/api'
import { routes } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { KindIcon } from './file-bits'

/** ⌘K palette over projects, revisions and every file. Filtering is client-side. */
export default function CommandSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [, navigate] = useLocation()
  const { showHidden } = useSettings()
  const { data: projects } = useApi<ProjectSummary[]>(open ? api.projects() : null)
  const { data: index } = useApi<IndexEntry[]>(open ? api.index() : null)
  const [q, setQ] = useState('')

  const revisions = useMemo(() => {
    const seen = new Map<string, { product: string; project: string; revision: string }>()
    for (const f of index ?? []) if (f.revision) seen.set(`${f.product}/${f.project}/${f.revision}`, f as never)
    return [...seen.entries()]
  }, [index])
  const files = useMemo(() => (index ?? []).filter((f) => showHidden || !f.hidden), [index, showHidden])
  // Keep the DOM light: only render file items once the user types.
  const fileHits = q.trim().length < 1 ? [] : files

  const go = (to: string) => {
    onOpenChange(false)
    setQ('')
    navigate(to)
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Search" description="Search projects, revisions and files" className="sm:max-w-2xl">
      <Command>
      <CommandInput placeholder="Search projects, revisions, files…" value={q} onValueChange={setQ} />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>No matches.</CommandEmpty>
        <CommandGroup heading="Projects">
          {(projects ?? []).map((p) => (
            <CommandItem key={p.path} value={`project ${p.product} ${p.project} ${p.title}`} onSelect={() => go(routes.project(p.product, p.project))}>
              <FolderKanbanIcon />
              <span>{p.title}</span>
              <span className="ml-auto text-xs text-muted-foreground">
                {p.product}/{p.project}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Revisions">
          {revisions.map(([key, r]) => (
            <CommandItem key={key} value={`revision ${key}`} onSelect={() => go(routes.revision(r.product, r.project, r.revision))}>
              <GitBranchIcon />
              <span>{r.revision}</span>
              <span className="ml-auto text-xs text-muted-foreground">
                {r.product}/{r.project}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
        {fileHits.length > 0 && (
          <CommandGroup heading="Files">
            {fileHits.map((f) => (
              <CommandItem key={f.path} value={f.path.replace(/^projects\//, '')} onSelect={() => go(routes.file(f.path))}>
                <KindIcon kind={f.kind} />
                <span className="truncate">{f.name}</span>
                <span className="ml-auto truncate pl-4 text-xs text-muted-foreground">
                  {f.project}
                  {f.revision ? ` · ${f.revision}` : ''} · {f.path.split('/').slice(-2, -1)[0]}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      </Command>
    </CommandDialog>
  )
}
