import { useState } from 'react'
import { CheckIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, FolderSearchIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { api, osOpen, useApi } from '@/lib/api'
import { SHOWCASE } from '@/lib/endpoints'

function IconAction({ label, onClick, children, href }: { label: string; onClick?: () => void; children: React.ReactNode; href?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          href ? (
            <Button variant="outline" size="icon-sm" aria-label={label} nativeButton={false} render={<a href={href} download />} />
          ) : (
            <Button variant="outline" size="icon-sm" aria-label={label} onClick={onClick} />
          )
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Opens a print file on this computer. macOS hands .3mf files to Bambu Studio. Local site only. */
export function OpenInStudio({ path }: { path: string }) {
  const [state, setState] = useState<'idle' | 'opening' | 'sent'>('idle')
  const [err, setErr] = useState<string | null>(null)
  if (SHOWCASE) return null
  const open = () => {
    setState('opening')
    setErr(null)
    osOpen(path, false).then(
      () => {
        setState('sent')
        setTimeout(() => setState('idle'), 4000)
      },
      (e: Error) => {
        setState('idle')
        setErr(e.message)
      },
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      <Button size="sm" onClick={open} disabled={state === 'opening'} title={path.split('/').pop()}>
        {state === 'sent' ? <CheckIcon /> : <ExternalLinkIcon />} {state === 'sent' ? 'Sent to Bambu Studio' : 'Open in Bambu Studio'}
      </Button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  )
}

/** Reveal in Finder · Open in default app · Copy path · Download. Never writes. */
export function FileActions({ path, compact = false }: { path: string; compact?: boolean }) {
  const { data: health } = useApi<{ root: string }>(SHOWCASE ? null : api.health())
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const abs = health ? `${health.root}/${path}` : path

  const print = /\.3mf$/i.test(path)
  const run = (reveal: boolean) => osOpen(path, reveal).then(() => setErr(null), (e: Error) => setErr(e.message))
  const copy = async () => {
    await navigator.clipboard.writeText(abs)
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  if (SHOWCASE)
    return (
      <Button variant="outline" size="sm" nativeButton={false} render={<a href={api.raw(path, true)} download />}>
        <DownloadIcon /> Download
      </Button>
    )
  if (compact) {
    return (
      <div className="flex items-center gap-1">
        {print && <OpenInStudio path={path} />}
        <IconAction label="Reveal in Finder" onClick={() => run(true)}>
          <FolderSearchIcon />
        </IconAction>
        {!print && (
          <IconAction label="Open in default app" onClick={() => run(false)}>
            <ExternalLinkIcon />
          </IconAction>
        )}
        <IconAction label="Copy absolute path" onClick={copy}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </IconAction>
        <IconAction label="Download" href={api.raw(path, true)}>
          <DownloadIcon />
        </IconAction>
        {err && <span className="text-xs text-destructive">{err}</span>}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {print && <OpenInStudio path={path} />}
      <Button variant="outline" size="sm" onClick={() => run(true)}>
        <FolderSearchIcon /> Reveal in Finder
      </Button>
      {!print && (
        <Button variant="outline" size="sm" onClick={() => run(false)}>
          <ExternalLinkIcon /> Open in app
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={copy}>
        {copied ? <CheckIcon /> : <CopyIcon />} Copy path
      </Button>
      <Button variant="outline" size="sm" nativeButton={false} render={<a href={api.raw(path, true)} />}>
        <DownloadIcon /> Download
      </Button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </div>
  )
}
