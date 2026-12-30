import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'wouter'
import { LinkIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { api, useApi, type FileEntry } from '@/lib/api'
import { formatBytes, formatDate } from '@/lib/format'
import { routes } from '@/lib/routes'
import { KindIcon } from './file-bits'
import { FileActions } from './file-actions'
import { Skeleton } from './ui/skeleton'

const FileViewer = lazy(() => import('./viewers/file-viewer'))

interface PreviewCtx {
  open: (path: string, files?: FileEntry[]) => void
}
const Ctx = createContext<PreviewCtx>({ open: () => {} })

export function usePreview() {
  return useContext(Ctx)
}

/** The open file lives in the history entry, so the browser's Back closes it and Forward or a refresh restores it. */
const fromHistory = (): string | null => (window.history.state as { preview?: string } | null)?.preview ?? null

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || t.matches('textarea, select, input:not([type=range], [type=checkbox], [type=radio], [type=button])'))

/** Full-screen file preview. Closes with the X, Escape, Backspace / Delete, or the browser's Back. */
export function PreviewProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(fromHistory)
  const [files, setFiles] = useState<FileEntry[] | null>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const closing = useRef(false) // Back is asynchronous: a second key press must not leave the page

  const open = useCallback((p: string, list?: FileEntry[]) => {
    const state = { ...window.history.state, preview: p }
    if (fromHistory()) window.history.replaceState(state, '')
    else window.history.pushState(state, '')
    setFiles(list && list.length > 1 ? list : null)
    setPath(p)
  }, [])

  const select = useCallback((p: string) => {
    window.history.replaceState({ ...window.history.state, preview: p }, '')
    setPath(p)
  }, [])

  const close = useCallback(() => {
    if (closing.current) return
    if (!fromHistory()) {
      setFiles(null)
      return setPath(null)
    }
    closing.current = true
    window.history.back()
  }, [])

  useEffect(() => {
    const onPop = () => {
      closing.current = false
      const next = fromHistory()
      if (!next) setFiles(null)
      setPath(next)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!path) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Backspace' && e.key !== 'Delete') return
      if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [path, close])

  return (
    <Ctx.Provider value={{ open }}>
      {children}
      <Sheet open={!!path} onOpenChange={(o) => !o && close()}>
        <SheetContent
          side="right"
          showCloseButton={false}
          // Not the first button: its tooltip would open on focus and swallow the first Escape.
          initialFocus={closeButton}
          className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:border-l-0 data-[side=right]:sm:max-w-none"
        >
          {path && (
            <PreviewBody
              key={path}
              path={path}
              files={files}
              onSelect={select}
              closeButton={closeButton}
              onNavigate={() => {
                setFiles(null)
                setPath(null)
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </Ctx.Provider>
  )
}

/** Kinds that stretch to the full height; the rest scroll in a readable column. */
const FILLS = new Set<FileEntry['kind']>(['image', 'stl', 'gltf', 'pdf', 'video'])

function PreviewBody({
  path,
  files,
  onSelect,
  closeButton,
  onNavigate,
}: {
  path: string
  files: FileEntry[] | null
  onSelect: (p: string) => void
  closeButton: RefObject<HTMLButtonElement | null>
  onNavigate: () => void
}) {
  const { data: meta } = useApi<FileEntry>(api.meta(path))
  const duplicateNames = new Set(
    (files ?? []).filter((f, i, arr) => arr.some((other, j) => i !== j && other.name === f.name)).map((f) => f.name),
  )
  const viewer = meta && (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <FileViewer file={meta} compact />
    </Suspense>
  )
  return (
    <>
      <SheetHeader className="flex-row flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-2.5">
        <div className="min-w-0 flex-1 basis-64">
          <SheetTitle className="flex items-center gap-2">
            {meta && <KindIcon kind={meta.kind} />}
            {files && files.length > 1 ? (
              <select
                aria-label="Select STL file"
                className="h-8 max-w-full min-w-0 truncate rounded-md border bg-background px-2 text-sm font-semibold"
                value={path}
                onChange={(e) => onSelect(e.target.value)}
              >
                {files.map((f) => {
                  const dir = f.path.split('/').slice(-2, -1)[0]
                  const label = duplicateNames.has(f.name) && dir ? `${f.name} (${dir})` : f.name
                  return (
                    <option key={f.path} value={f.path}>
                      {label} · {formatBytes(f.size)}
                    </option>
                  )
                })}
              </select>
            ) : (
              <span className="truncate">{path.split('/').pop()}</span>
            )}
          </SheetTitle>
          <SheetDescription className="truncate font-mono text-xs">{path.replace(/^projects\//, '')}</SheetDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meta && (
            <span className="mr-2 text-xs text-muted-foreground">
              {formatBytes(meta.size)} · {formatDate(meta.mtime)}
            </span>
          )}
          <FileActions path={path} compact />
          {/* replace: the page takes over the preview's history entry, so Back returns to where it was opened */}
          <Button size="sm" variant="outline" nativeButton={false} render={<Link href={routes.file(path)} replace onClick={onNavigate} />}>
            <LinkIcon /> Open as page
          </Button>
          <SheetClose ref={closeButton} render={<Button variant="secondary" size="icon" title="Close (Esc or Delete)" />}>
            <XIcon />
            <span className="sr-only">Close</span>
          </SheetClose>
        </div>
      </SheetHeader>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">
        {!meta ? (
          <Skeleton className="h-96 w-full" />
        ) : FILLS.has(meta.kind) ? (
          viewer
        ) : (
          <div className="mx-auto w-full max-w-6xl shrink-0">{viewer}</div>
        )}
      </div>
    </>
  )
}
