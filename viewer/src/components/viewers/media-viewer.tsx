import { api, type FileEntry } from '@/lib/api'
import { cn } from '@/lib/utils'

export function MediaViewer({ file, compact }: { file: FileEntry; compact?: boolean }) {
  const src = api.raw(file.path)
  if (file.kind === 'video')
    return <video src={src} controls preload="metadata" className={cn('w-full rounded-lg border bg-black', compact ? 'min-h-0 flex-1' : 'max-h-[75vh]')} />
  if (file.kind === 'audio')
    return (
      <div className="rounded-lg border p-6">
        <audio src={src} controls preload="metadata" className="w-full" />
      </div>
    )
  return <iframe src={src} title={file.name} className={cn('w-full rounded-lg border', compact ? 'min-h-72 flex-1' : 'h-[80vh]')} />
}
