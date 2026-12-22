import { api, type FileEntry } from '@/lib/api'

export function MediaViewer({ file }: { file: FileEntry }) {
  const src = api.raw(file.path)
  if (file.kind === 'video')
    return <video src={src} controls preload="metadata" className="max-h-[75vh] w-full rounded-lg border bg-black" />
  if (file.kind === 'audio')
    return (
      <div className="rounded-lg border p-6">
        <audio src={src} controls preload="metadata" className="w-full" />
      </div>
    )
  return <iframe src={src} title={file.name} className="h-[80vh] w-full rounded-lg border" />
}
