import { Link, useParams, useSearch, useLocation } from 'wouter'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Cover, StatusBadge } from '@/components/file-bits'
import { FileBrowser, EmptyState, Section, ViewToggle, useVisible } from '@/components/file-browser'
import { Markdown } from '@/components/markdown'
import { RevisionTimeline } from '@/components/revision-timeline'
import { KIND_META } from '@/components/file-bits'
import { FileActions } from '@/components/file-actions'
import { HeroStrip, MoreFiles, PartsGrid, PrintPlan } from '@/components/current-state'
import { DecisionLog, Priorities, Questions, Requirements } from '@/components/brief-structure'
import { api, useApi, type FileKind, type ProjectDetail, type RevisionDetail } from '@/lib/api'
import { primaryStl, printPlan, secondaryFiles, splitReview } from '@/lib/tiers'
import { ChevronRightIcon } from 'lucide-react'
import { useState } from 'react'
import { formatRelative } from '@/lib/format'
import { routes } from '@/lib/routes'

const TABS = ['overview', 'revisions', 'references', 'originals', 'delivery', 'files'] as const

export function ProjectPage() {
  const { product, project } = useParams<{ product: string; project: string }>()
  const search = new URLSearchParams(useSearch())
  const [, navigate] = useLocation()
  const tab = (TABS as readonly string[]).includes(search.get('tab') ?? '') ? search.get('tab')! : 'overview'
  const { data: d, error } = useApi<ProjectDetail>(api.project(product, project))
  const visibleAll = useVisible(d?.all ?? [])

  if (error) return <p className="p-6 text-sm text-destructive">{error.message}</p>
  if (!d) return <PageSkeleton />

  const count = (n: number) => <span className="ml-1 text-xs text-muted-foreground tabular-nums">{n}</span>
  const vis = (files: { hidden: boolean }[]) => files.filter((f) => !f.hidden).length

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-6">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">{d.title}</h1>
          {d.status && <Badge variant="secondary">{d.status}</Badge>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="font-mono text-xs">{d.path}</span>
          {d.currentRevision && (
            <span>
              Current:{' '}
              <Link className="font-medium text-foreground underline-offset-2 hover:underline" href={routes.revision(product, project, d.currentRevision)}>
                {d.currentRevision}
              </Link>
            </span>
          )}
          <span>Updated {d.updated ?? formatRelative(d.mtime)}</span>
        </div>
      </header>

      <Tabs value={tab} onValueChange={(v) => navigate(routes.project(product, project, String(v)), { replace: true })}>
        <div className="flex flex-wrap items-center gap-2">
          <TabsList className="flex-wrap">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="revisions">Revisions{count(d.revisions.length)}</TabsTrigger>
            <TabsTrigger value="references">References{count(vis(d.references))}</TabsTrigger>
            <TabsTrigger value="originals">Originals{count(vis(d.originals))}</TabsTrigger>
            <TabsTrigger value="delivery">Delivery{count(vis(d.delivery))}</TabsTrigger>
            <TabsTrigger value="files">All files{count(visibleAll.length)}</TabsTrigger>
          </TabsList>
          {tab !== 'overview' && tab !== 'revisions' && (
            <div className="ml-auto">
              <ViewToggle />
            </div>
          )}
        </div>

        <TabsContent value="overview" className="pt-3">
          <Overview d={d} product={product} project={project} visibleAll={visibleAll} vis={vis} />
        </TabsContent>

        <TabsContent value="revisions" className="pt-3">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
            {[...d.revisions].reverse().map((r) => (
              <Link
                key={r.id}
                href={routes.revision(product, project, r.id)}
                className="flex flex-col overflow-hidden rounded-xl border bg-card transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <Cover path={r.cover} className="aspect-[16/10] w-full border-b" />
                <div className="flex flex-col gap-1.5 p-4">
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-semibold">{r.id}</span>
                    <StatusBadge status={r.status} />
                    <span className="ml-auto text-xs text-muted-foreground">{formatRelative(r.mtime)}</span>
                  </div>
                  {r.subtitle && <div className="text-sm">{r.subtitle}</div>}
                  <div className="text-xs text-muted-foreground">
                    {r.basedOn && <>Based on {r.basedOn}</>}
                    {r.supersededBy && <> · superseded by {r.supersededBy}</>}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {Object.entries(r.counts).map(([k, n]) => (
                      <Badge key={k} variant="outline" className="font-normal">
                        {KIND_META[k as FileKind].label} {n}
                      </Badge>
                    ))}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="references" className="pt-3">
          <FileBrowser files={d.references} base={`${d.path}/references`} empty="No references." />
        </TabsContent>
        <TabsContent value="originals" className="pt-3">
          <FileBrowser files={d.originals} base={`${d.path}/originals`} empty="No originals. Untouched source media goes here." />
        </TabsContent>
        <TabsContent value="delivery" className="pt-3">
          <FileBrowser files={d.delivery} base={`${d.path}/delivery`} empty="Nothing delivered yet." />
        </TabsContent>
        <TabsContent value="files" className="pt-3">
          <FileBrowser files={d.all} base={d.path} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Overview({
  d,
  product,
  project,
  visibleAll,
  vis,
}: {
  d: ProjectDetail
  product: string
  project: string
  visibleAll: { kind: FileKind; size: number }[]
  vis: (files: { hidden: boolean }[]) => number
}) {
  const { data: cur } = useApi<RevisionDetail>(d.currentRevision ? api.revision(product, project, d.currentRevision) : null)
  const st = d.brief?.structure
  const { hero } = cur ? splitReview(cur.review) : { hero: [] }
  const model = cur ? primaryStl(cur) : null
  const plan = cur ? printPlan(cur) : []
  const more = cur ? secondaryFiles(cur, hero, plan) : []
  const feedback = cur?.notes?.sections.find((x) => /feedback|next/i.test(x.heading))

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-6">
        {cur && (
          <Section
            title={
              <>
                Current design <span className="text-muted-foreground">· {cur.id}</span>
                {cur.subtitle && <span className="font-normal text-muted-foreground"> · {cur.subtitle}</span>}
              </>
            }
            actions={
              <Link href={routes.revision(product, project, cur.id)} className="text-xs text-muted-foreground hover:text-foreground hover:underline">
                Open {cur.id} →
              </Link>
            }
          >
            <HeroStrip hero={hero} model={model} />
            {plan.length > 0 && (
              <>
                <h3 className="pt-2 text-sm font-medium">Print plan</h3>
                <PrintPlan parts={plan} />
              </>
            )}
            {cur.work.length > 0 && (
              <>
                <h3 className="pt-2 text-sm font-medium">Editable parts</h3>
                <PartsGrid work={cur.work} />
              </>
            )}
            <MoreFiles files={more} base={cur.path} title={`More from ${cur.id}`} />
            {feedback && feedback.markdown.trim() && (
              <details className="rounded-xl border bg-card px-4 py-3 text-sm">
                <summary className="cursor-pointer font-medium">Next decision</summary>
                <div className="pt-3">
                  <Markdown source={feedback.markdown} docPath={cur.notes!.path} />
                </div>
              </details>
            )}
          </Section>
        )}

        {st?.purpose && (
          <Section title="Purpose">
            <div className="rounded-xl border bg-card p-5">
              <Markdown source={st.purpose} docPath={d.brief!.path} />
            </div>
          </Section>
        )}
        {st && st.matters.length > 0 && (
          <Section title="What matters most">
            <Priorities matters={st.matters} />
          </Section>
        )}
        {st && st.questions.length > 0 && <Section title="Open questions"><Questions items={st.questions} /></Section>}
        {st && st.requirements.length > 0 && (
          <Section title="Requirements" count={st.requirements.length}>
            <Requirements items={st.requirements} />
          </Section>
        )}
        {st && st.decisions.length > 0 && (
          <Section title="Decisions">
            <DecisionLog items={st.decisions} />
          </Section>
        )}
        {d.brief ? <FullBrief brief={d.brief} /> : <EmptyState text="No brief.md for this project yet." />}
      </div>

      <aside className="flex flex-col gap-5">
        <Section title="Revisions" count={d.revisions.length}>
          {d.revisions.length ? <RevisionTimeline product={product} project={project} revisions={d.revisions} /> : <EmptyState text="No revisions yet." />}
        </Section>
        <Section title="Project folders">
          <div className="grid grid-cols-3 gap-2 text-center text-sm">
            {(['references', 'originals', 'delivery'] as const).map((k) => (
              <Link key={k} href={routes.project(product, project, k)} className="rounded-lg border p-3 hover:bg-muted/50">
                <div className="text-lg font-semibold tabular-nums">{vis(d[k])}</div>
                <div className="text-xs text-muted-foreground capitalize">{k}</div>
              </Link>
            ))}
          </div>
        </Section>
        <KindSummary files={visibleAll} />
      </aside>
    </div>
  )
}

/** The unabridged brief, folded away. Sections the parser could not map render here too. */
function FullBrief({ brief }: { brief: NonNullable<ProjectDetail['brief']> }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="rounded-xl border bg-card">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm font-medium" aria-expanded={open}>
        <ChevronRightIcon className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-90' : ''}`} />
        Full brief
        <span className="font-mono text-xs font-normal text-muted-foreground">brief.md</span>
        <span className="ml-auto text-xs font-normal text-muted-foreground">
          {brief.structure.other.map((o) => o.heading).slice(0, 3).join(' · ')}
        </span>
      </button>
      {open && (
        <div className="border-t p-6">
          <Markdown source={brief.markdown} docPath={brief.path} />
          <div className="mt-6 border-t pt-4">
            <FileActions path={brief.path} />
          </div>
        </div>
      )}
    </div>
  )
}

function KindSummary({ files }: { files: { kind: FileKind; size: number }[] }) {
  const m = new Map<FileKind, { n: number; bytes: number }>()
  for (const f of files) {
    const e = m.get(f.kind) ?? { n: 0, bytes: 0 }
    e.n++
    e.bytes += f.size
    m.set(f.kind, e)
  }
  const rows = [...m.entries()].sort((a, b) => b[1].n - a[1].n)
  const max = Math.max(1, ...rows.map((r) => r[1].n))
  return (
    <Section title="File types">
      <div className="flex flex-col gap-1.5">
        {rows.map(([k, v]) => {
          const M = KIND_META[k]
          return (
            <div key={k} className="flex items-center gap-2 text-sm">
              <M.icon className={`size-4 ${M.tint}`} />
              <span className="w-20">{M.label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full bg-foreground/40" style={{ width: `${(v.n / max) * 100}%` }} />
              </div>
              <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">{v.n}</span>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

export function PageSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-6">
      <Skeleton className="h-8 w-80" />
      <Skeleton className="h-4 w-96" />
      <Skeleton className="h-[60vh] w-full" />
    </div>
  )
}
