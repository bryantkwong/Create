import { lazy, Suspense } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

// react-markdown + remark-gfm live in their own chunk.
const Impl = lazy(() => import('./markdown-impl'))

export function Markdown(props: { source: string; docPath: string; className?: string }) {
  return (
    <Suspense
      fallback={
        <div className="flex flex-col gap-3">
          <Skeleton className="h-7 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-40 w-full" />
        </div>
      }
    >
      <Impl {...props} />
    </Suspense>
  )
}
