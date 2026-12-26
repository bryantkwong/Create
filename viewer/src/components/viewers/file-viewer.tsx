import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import type { FileEntry } from '@/lib/api'
import { MarkdownFileViewer } from './markdown-viewer'
import { ImageViewer } from './image-viewer'
import { ThreeMfViewer } from './threemf-viewer'
import { SolidCraftViewer } from './solidcraft-viewer'
import { BlendViewer } from './blend-viewer'
import { MediaViewer } from './media-viewer'
import { FallbackViewer } from './fallback-viewer'

// Heavy viewers live in their own chunks.
const StlViewer = lazy(() => import('./stl-viewer'))
const CodeViewer = lazy(() => import('./code-viewer'))
const GltfViewer = lazy(() => import('./gltf-viewer'))

export interface ViewerProps {
  file: FileEntry
  compact?: boolean
}

export default function FileViewer({ file, compact }: ViewerProps) {
  const fallback = <Skeleton className="h-96 w-full" />
  switch (file.kind) {
    case 'markdown':
      return <MarkdownFileViewer file={file} />
    case 'image':
      return <ImageViewer file={file} compact={compact} />
    case 'stl':
      return (
        <Suspense fallback={fallback}>
          <StlViewer file={file} compact={compact} />
        </Suspense>
      )
    case 'gltf':
      return (
        <Suspense fallback={fallback}>
          <GltfViewer file={file} compact={compact} />
        </Suspense>
      )
    case '3mf':
      return <ThreeMfViewer file={file} compact={compact} />
    case 'sc':
      return <SolidCraftViewer file={file} compact={compact} />
    case 'blend':
      return <BlendViewer file={file} />
    case 'code':
    case 'json':
    case 'text':
      return (
        <Suspense fallback={fallback}>
          <CodeViewer file={file} />
        </Suspense>
      )
    case 'video':
    case 'audio':
    case 'pdf':
      return <MediaViewer file={file} compact={compact} />
    default:
      return <FallbackViewer file={file} />
  }
}
