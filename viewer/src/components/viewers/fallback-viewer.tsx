import { KindIcon } from '@/components/file-bits'
import { FileActions } from '@/components/file-actions'
import type { FileEntry } from '@/lib/api'
import { formatBytes, formatDate } from '@/lib/format'

export function FallbackViewer({ file, note }: { file: FileEntry; note?: string }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed p-10 text-center">
      <KindIcon kind={file.kind} className="size-10" />
      <div>
        <div className="font-medium">{file.name}</div>
        <div className="text-sm text-muted-foreground">
          {formatBytes(file.size)} · modified {formatDate(file.mtime)}
        </div>
      </div>
      <p className="max-w-sm text-sm text-muted-foreground">{note ?? 'No in-browser preview for this file type. Open it in its native app instead.'}</p>
      <FileActions path={file.path} />
    </div>
  )
}
