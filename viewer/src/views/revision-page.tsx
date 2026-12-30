import { useState } from 'react'
import { Link, useParams } from 'wouter'
import { ChevronDownIcon, ChevronUpIcon, GitCompareArrowsIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/file-bits'
import { EmptyState, Section, ViewToggle, useVisible } from '@/components/file-browser'
import { Markdown } from '@/components/markdown'
import { HeroStrip, MoreFiles, PartsGrid, PrintPlan, ScenesGrid } from '@/components/current-state'
import { primaryParts, printPlan, revisionStls, secondaryFiles, splitReview } from '@/lib/tiers'
import { FileActions } from '@/components/file-actions'
import { api, useApi, type FileEntry, type RevisionDetail } from '@/lib/api'
import { formatRelative, titleCase } from '@/lib/format'
import { SHOWCASE } from '@/lib/endpoints'
import { routes } from '@/lib/routes'
import { cn } from '@/lib/utils'
import { PageSkeleton } from './project-page'

export function RevisionPage() {
  const { product, project, rev } = useParams<{ product: string; project: string; rev: string }>()
  const { data: r, error } = useApi<RevisionDetail>(api.revision(product, project, rev))
  const [notesOpen, setNotesOpen] = useState(false)
  const review = useVisible(r?.review ?? [])

  if (error) return <p className="p-6 text-sm text-destructive">{error.message}</p>
  if (!r) return <PageSkeleton />

  const { hero, scene } = splitReview(r)
  const models = revisionStls(r)
  const model = models[0] ?? null
  const plan = printPlan(r)
  const more = secondaryFiles(r, hero, plan)
  const parts = primaryParts(r.work)
  const sec = (re: RegExp) => r.notes?.sections.find((x) => re.test(x.heading))
  const intent = sec(/intent|changes/i)
  const against = sec(/review against/i)
  const nav = [
    (hero.length || model || scene) && { id: 'design', label: 'Design' },
    plan.length && { id: 'print', label: 'Print plan' },
    parts.length && { id: 'parts', label: 'Parts' },
    r.notes && { id: 'notes', label: 'Notes' },
    more.length && { id: 'more', label: 'More files' },
  ].filter(Boolean) as { id: string; label: string }[]

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 p-6">
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {r.siblings.map((id) => (
            <Link
              key={id}
              href={routes.revision(product, project, id)}
              className={cn(
                'rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums transition-colors',
                id === rev ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted',
              )}
            >
              {id}
            </Link>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {r.id}
            {r.subtitle && <span className="text-muted-foreground"> · {r.subtitle}</span>}
          </h1>
          <StatusBadge status={r.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <Link href={routes.project(product, project)} className="hover:text-foreground hover:underline">
            {titleCase(project)}
          </Link>
          {r.basedOn &&
            (r.basedOn.startsWith('v') ? (
              <span>
                Based on{' '}
                <Link className="text-foreground hover:underline" href={routes.revision(product, project, r.basedOn)}>
                  {r.basedOn}
                </Link>
              </span>
            ) : (
              <span>Based on {r.basedOn}</span>
            ))}
          {r.supersededBy && (
            <span>
              Superseded by{' '}
              <Link className="text-foreground hover:underline" href={routes.revision(product, project, r.supersededBy)}>
                {r.supersededBy}
              </Link>
            </span>
          )}
          <span>
            {r.fileCount} files · updated {formatRelative(r.mtime)}
          </span>
          <span className="ml-auto flex items-center gap-2">
            {nav.map((n) => (
              <a key={n.id} href={`#${n.id}`} className="text-xs hover:text-foreground hover:underline">
                {n.label}
              </a>
            ))}
            <ViewToggle />
          </span>
        </div>
      </header>

      {(hero.length > 0 || model || scene) && (
        <Section id="design" title="Design">
          <HeroStrip hero={hero} model={model} models={models} scene={scene} />
          {SHOWCASE && <ScenesGrid r={r} lead={scene} />}
          <CompareHint product={product} project={project} files={review} revPath={r.path} />
        </Section>
      )}

      {plan.length > 0 && (
        <Section id="print" title="Print plan" count={plan.length}>
          <PrintPlan parts={plan} />
        </Section>
      )}

      {parts.length > 0 && (
        <Section id="parts" title="Editable parts" count={parts.length}>
          <PartsGrid work={r.work} />
        </Section>
      )}

      {r.notes ? (
        <Section id="notes" title="Notes">
          <div className="grid gap-4 lg:grid-cols-2">
            {[intent, against].filter((x): x is NonNullable<typeof x> => Boolean(x?.markdown)).map((x) => (
              <div key={x.heading} className="min-w-0 rounded-xl border bg-card p-5">
                <h3 className="mb-2 text-sm font-medium">{x.heading}</h3>
                <div className="max-h-96 overflow-auto">
                  <Markdown source={x.markdown} docPath={r.notes!.path} />
                </div>
              </div>
            ))}
          </div>
          {!SHOWCASE && <div className="rounded-xl border bg-card">
            <button className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium" onClick={() => setNotesOpen((o) => !o)} aria-expanded={notesOpen}>
              Full notes
              <span className="font-mono text-xs font-normal text-muted-foreground">notes.md</span>
              <span className="ml-auto flex items-center gap-1 text-xs font-normal text-muted-foreground">
                {notesOpen ? 'Collapse' : 'Read all'}
                {notesOpen ? <ChevronUpIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
              </span>
            </button>
            {notesOpen && (
              <div className="border-t px-6 py-5">
                <Markdown source={r.notes.markdown} docPath={r.notes.path} />
                <div className="mt-4 border-t pt-3">
                  <FileActions path={r.notes.path} compact />
                </div>
              </div>
            )}
          </div>}
        </Section>
      ) : (
        <EmptyState text="This revision has no notes.md." />
      )}

      {more.length > 0 && (
        <Section id="more" title="More files">
          <MoreFiles files={more} base={r.path} title={SHOWCASE ? 'Renders and supporting files' : 'Other slices, plate previews, scripts and supporting files'} />
        </Section>
      )}
    </div>
  )
}

function CompareHint({ product, project, files, revPath }: { product: string; project: string; files: FileEntry[]; revPath: string }) {
  const first = files.find((f) => f.kind === 'image')
  if (!first) return null
  return (
    <div>
      <Button variant="ghost" size="sm" nativeButton={false} render={<Link href={routes.compare(product, project, first.path.slice(revPath.length + 1))} />}>
        <GitCompareArrowsIcon /> Compare review images across revisions
      </Button>
    </div>
  )
}
