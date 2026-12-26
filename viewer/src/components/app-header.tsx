import { Fragment, lazy, Suspense, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { EyeIcon, EyeOffIcon, MoonIcon, RefreshCwIcon, SearchIcon, SunIcon } from 'lucide-react'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { SidebarTrigger } from '@/components/ui/sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { refreshAll } from '@/lib/api'
import { titleCase } from '@/lib/format'
import { SHOWCASE } from '@/lib/endpoints'
import { routes } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { useCommandHotkey } from './command-hotkey'

const CommandSearch = lazy(() => import('./command-search'))

function crumbs(loc: string): { label: string; href?: string }[] {
  const out: { label: string; href?: string }[] = [{ label: 'Projects', href: '/' }]
  const parts = loc.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent)
  if (parts[0] === 'p' && parts[1] && parts[2]) {
    out.push({ label: titleCase(parts[1]) })
    out.push({ label: titleCase(parts[2]), href: routes.project(parts[1], parts[2]) })
    if (parts[3]) out.push({ label: parts[3], href: routes.revision(parts[1], parts[2], parts[3]) })
  } else if (parts[0] === 'f' && parts[1] === 'projects' && parts[2] && parts[3]) {
    const [, , product, project, ...rest] = parts
    out.push({ label: titleCase(product) })
    out.push({ label: titleCase(project), href: routes.project(product, project) })
    if (rest[0] === 'revisions' && rest[1]) {
      out.push({ label: rest[1], href: routes.revision(product, project, rest[1]) })
      rest.splice(0, 2)
    }
    for (const r of rest) out.push({ label: r })
  } else if (parts[0] === 'compare') {
    out.push({ label: 'Compare revisions' })
  }
  delete out[out.length - 1].href
  return out
}

export function AppHeader() {
  const [loc] = useLocation()
  const { showHidden, setShowHidden, theme, setTheme } = useSettings()
  const [open, setOpen] = useState(false)
  const [spin, setSpin] = useState(false)
  useCommandHotkey(setOpen)
  const items = crumbs(loc)

  return (
    <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background/85 px-3 backdrop-blur">
      <SidebarTrigger />
      <Separator orientation="vertical" className="mx-1 h-4" />
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap">
          {items.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <BreadcrumbSeparator />}
              <BreadcrumbItem className={i < items.length - 2 ? 'hidden md:inline-flex' : 'min-w-0'}>
                {c.href ? (
                  <BreadcrumbLink render={<Link href={c.href} />}>{c.label}</BreadcrumbLink>
                ) : (
                  <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>

      <Button variant="outline" size="sm" className="w-40 justify-start text-muted-foreground sm:w-56" onClick={() => setOpen(true)}>
        <SearchIcon />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="rounded border bg-muted px-1.5 font-mono text-[10px]">⌘K</kbd>
      </Button>
      {!SHOWCASE && (
        <>
      <Tooltip>
        <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Toggle hidden files" onClick={() => setShowHidden(!showHidden)} />}>
          {showHidden ? <EyeIcon /> : <EyeOffIcon />}
        </TooltipTrigger>
        <TooltipContent>{showHidden ? 'Hide' : 'Show'} .gitkeep, backups & caches</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh"
              onClick={() => {
                refreshAll()
                setSpin(true)
                setTimeout(() => setSpin(false), 600)
              }}
            />
          }
        >
          <RefreshCwIcon className={spin ? 'animate-spin' : ''} />
        </TooltipTrigger>
        <TooltipContent>Rescan files</TooltipContent>
      </Tooltip>
        </>
      )}
      <Button variant="ghost" size="icon-sm" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <CommandSearch open={open} onOpenChange={setOpen} />
        </Suspense>
      )}
    </header>
  )
}
