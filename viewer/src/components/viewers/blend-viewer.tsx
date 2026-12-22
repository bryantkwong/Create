import { CuboidIcon } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { FileActions } from '@/components/file-actions'
import { api, useApi, type FileEntry } from '@/lib/api'
import { formatBytes } from '@/lib/format'
import { Stat } from './threemf-viewer'

interface InspectBlend {
  version: string | null
  hasPreview: boolean
  previewSize: [number, number] | null
}

export function BlendViewer({ file }: { file: FileEntry }) {
  const { data, error } = useApi<InspectBlend>(api.inspect(file.path))
  if (error) return <p className="text-sm text-destructive">{error.message}</p>
  if (!data) return <Skeleton className="h-72 w-full" />
  return (
    <div className="flex flex-col gap-4">
      <div className="checker flex h-80 items-center justify-center overflow-hidden rounded-lg border">
        {data.hasPreview ? (
          <img src={api.thumb(file.path)} alt="" className="size-72 object-contain" />
        ) : (
          <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
            <CuboidIcon className="size-10 text-amber-500" strokeWidth={1.5} />
            No preview stored in this .blend
          </div>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Saved with" value={data.version ? `Blender ${data.version}` : '—'} />
        <Stat label="File size" value={formatBytes(file.size)} />
        <Stat label="Preview" value={data.previewSize ? `${data.previewSize[0]}²` : 'none'} sub="embedded thumbnail" />
      </div>
      <p className="text-sm text-muted-foreground">
        Blender scenes can't be rendered in the browser. The image above is the low-res preview Blender embeds on save. Open in Blender to inspect the scene.
      </p>
      <FileActions path={file.path} />
    </div>
  )
}
