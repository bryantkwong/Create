import { useMemo, useState } from 'react'
import hljs from 'highlight.js/lib/core'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import ini from 'highlight.js/lib/languages/ini'
import xml from 'highlight.js/lib/languages/xml'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import bash from 'highlight.js/lib/languages/bash'
import yaml from 'highlight.js/lib/languages/yaml'
import { WrapTextIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api, useText, type FileEntry } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'

hljs.registerLanguage('python', python)
hljs.registerLanguage('json', json)
hljs.registerLanguage('ini', ini)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('yaml', yaml)

const LANG: Record<string, string> = {
  py: 'python',
  json: 'json',
  toml: 'ini',
  ini: 'ini',
  cfg: 'ini',
  xml: 'xml',
  config: 'xml',
  js: 'javascript',
  ts: 'typescript',
  sh: 'bash',
  yaml: 'yaml',
  yml: 'yaml',
}

const MAX = 1024 * 1024

export default function CodeViewer({ file }: { file: FileEntry }) {
  const { text, error, truncated } = useText(api.raw(file.path), MAX)
  const [wrap, setWrap] = useState(false)
  // Pretty-print compact JSON
  const pretty = useMemo(() => {
    if (file.kind !== 'json' || text == null || truncated) return null
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return null
    }
  }, [file.kind, text, truncated])

  const body = pretty ?? text
  const lang = LANG[file.ext] ?? (body?.trimStart().startsWith('<?xml') ? 'xml' : body?.trimStart().startsWith('{') ? 'json' : null)
  const html = useMemo(() => {
    if (body == null || !lang || body.length > 400_000) return null
    try {
      return hljs.highlight(body, { language: lang, ignoreIllegals: true }).value
    } catch {
      return null
    }
  }, [body, lang])

  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (body == null) return <Skeleton className="h-64 w-full" />
  const lines = body.split('\n').length

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>
          {lang ?? 'plain text'} · {lines.toLocaleString()} lines
        </span>
        {truncated && <span className="text-amber-600">Showing first {formatBytes(MAX)} of {formatBytes(file.size)}</span>}
        <Button className="ml-auto" size="xs" variant={wrap ? 'secondary' : 'ghost'} onClick={() => setWrap((w) => !w)}>
          <WrapTextIcon /> Wrap
        </Button>
      </div>
      <div className="flex overflow-auto rounded-lg border bg-muted/30 font-mono text-[12.5px] leading-5">
        <pre aria-hidden className="sticky left-0 shrink-0 border-r bg-muted/60 px-3 py-3 text-right text-muted-foreground/70 select-none">
          {Array.from({ length: lines }, (_, i) => i + 1).join('\n')}
        </pre>
        <pre className={cn('min-w-0 flex-1 px-4 py-3', wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre')}>
          {html ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{body}</code>}
        </pre>
      </div>
    </div>
  )
}
