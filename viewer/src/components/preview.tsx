import { createContext, lazy, Suspense, useCallback, useContext, useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import { Maximize2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { api, useApi, type FileEntry } from '@/lib/api'
import { formatBytes, formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { KindIcon } from './file-bits'
import { FileActions } from './file-actions'
import { Skeleton } from './ui/skeleton'

const FileViewer = lazy(() => import('./viewers/file-viewer'))

interface PreviewCtx {
  open: (path: string) => void
}
const Ctx = createContext<PreviewCtx>({ open: () => {} })

export function usePreview() {
  return useContext(Ctx)
}

export function PreviewProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null)
  const open = useCallback((p: string) => setPath(p), [])
  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Sheet open={!!path} onOpenChange={(o) => !o && setPath(null)}>
        <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-3xl">
          {path && <PreviewBody path={path} onNavigate={() => setPath(null)} />}
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  )
}

function PreviewBody({ path, onNavigate }: { path: string; onNavigate: () => void }) {
  const { data: meta } = useApi<FileEntry>(api.meta(path))
  return (
    <>
      <SheetHeader className="border-b p-4 pr-12">
        <SheetTitle className="flex items-center gap-2 truncate">
          {meta && <KindIcon kind={meta.kind} />}
          <span className="truncate">{path.split('/').pop()}</span>
        </SheetTitle>
        <SheetDescription className="truncate font-mono text-xs">{path.replace(/^projects\//, '')}</SheetDescription>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" nativeButton={false} render={<Link href={routes.file(path)} onClick={onNavigate} />}>
            <Maximize2Icon /> Open full page
          </Button>
          <FileActions path={path} compact />
          {meta && (
            <span className="ml-auto text-xs text-muted-foreground">
              {formatBytes(meta.size)} · {formatDate(meta.mtime)}
            </span>
          )}
        </div>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {meta ? (
          <Suspense fallback={<Skeleton className="h-96 w-full" />}>
            <FileViewer file={meta} compact />
          </Suspense>
        ) : (
          <Skeleton className="h-96 w-full" />
        )}
      </div>
    </>
  )
}
