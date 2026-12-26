import { useMemo } from 'react'
import { Link, useLocation } from 'wouter'
import { FolderKanbanIcon, LayersIcon } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from '@/components/ui/sidebar'
import { api, useApi, type ProjectDetail, type ProjectSummary } from '@/lib/api'
import { titleCase } from '@/lib/format'
import { routes } from '@/lib/routes'

const RECENT = 5

/** Newest first, capped at RECENT; keeps the open revision visible when it is older. */
function recentRevisions<T extends { id: string }>(revisions: T[], open?: string): T[] {
  const list = [...revisions].reverse()
  const top = list.slice(0, RECENT)
  const extra = open && !top.some((r) => r.id === open) ? list.find((r) => r.id === open) : undefined
  return extra ? [...top, extra] : top
}

export function AppSidebar() {
  const { data: projects } = useApi<ProjectSummary[]>(api.projects())
  const [loc] = useLocation()
  const m = loc.match(/^\/(?:p|f\/projects)\/([^/]+)\/([^/?]+)(?:\/(?:revisions\/)?(v\d+))?/)
  const active = m ? { product: decodeURIComponent(m[1]), project: decodeURIComponent(m[2]), rev: m[3] } : null
  const { data: detail } = useApi<ProjectDetail>(active ? api.project(active.product, active.project) : null)

  const groups = useMemo(() => {
    const g = new Map<string, ProjectSummary[]>()
    for (const p of projects ?? []) {
      if (!g.has(p.product)) g.set(p.product, [])
      g.get(p.product)!.push(p)
    }
    return [...g.entries()]
  }, [projects])

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/" />} isActive={loc === '/'}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <LayersIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate font-semibold">Design Viewer</span>
                <span className="truncate text-xs text-muted-foreground">{projects ? `${projects.length} projects` : 'Loading…'}</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {groups.map(([product, list]) => (
          <SidebarGroup key={product}>
            <SidebarGroupLabel>{titleCase(product)}</SidebarGroupLabel>
            <SidebarMenu>
              {list.map((p) => {
                const isActive = active?.product === p.product && active.project === p.project
                return (
                  <SidebarMenuItem key={p.path}>
                    <SidebarMenuButton
                      tooltip={p.title}
                      isActive={isActive && !active?.rev}
                      render={<Link href={routes.project(p.product, p.project)} />}
                    >
                      <FolderKanbanIcon />
                      <span>{titleCase(p.project)}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge>{p.revisionCount}</SidebarMenuBadge>
                    {isActive && detail && detail.revisions.length > 0 && (
                      <SidebarMenuSub>
                        {recentRevisions(detail.revisions, active?.rev).map((r) => (
                          <SidebarMenuSubItem key={r.id}>
                            <SidebarMenuSubButton
                              isActive={active?.rev === r.id}
                              render={<Link href={routes.revision(p.product, p.project, r.id)} />}
                            >
                              <span className={r.status === 'superseded' ? 'text-muted-foreground line-through' : ''}>{r.id}</span>
                              {r.status === 'current' && <span className="ml-auto size-1.5 rounded-full bg-emerald-500" />}
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                        {detail.revisions.length > RECENT && (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton render={<Link href={routes.project(p.product, p.project, 'revisions')} />}>
                              <span className="text-xs text-muted-foreground">All {detail.revisions.length} revisions →</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        )}
                      </SidebarMenuSub>
                    )}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  )
}
