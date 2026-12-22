import { useState } from 'react'
import { Markdown } from '@/components/markdown'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { api, useText, type FileEntry } from '@/lib/api'

export function MarkdownFileViewer({ file }: { file: FileEntry }) {
  const { text, error } = useText(api.raw(file.path))
  const [source, setSource] = useState(false)
  if (error) return <p className="text-sm text-destructive">{error}</p>
  if (text == null) return <Skeleton className="h-64 w-full" />
  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Button size="xs" variant="ghost" onClick={() => setSource((s) => !s)}>
          {source ? 'Rendered' : 'Source'}
        </Button>
      </div>
      {source ? (
        <pre className="overflow-auto rounded-lg bg-muted p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">{text}</pre>
      ) : (
        <Markdown source={text} docPath={file.path} />
      )}
    </div>
  )
}
