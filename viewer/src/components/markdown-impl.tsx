import { memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Link } from 'wouter'
import { ExternalLinkIcon } from 'lucide-react'
import { resolveImage, resolveLink } from '@/lib/links'
import { cn } from '@/lib/utils'

/** Renders a markdown doc from the repo, rewriting relative links into app routes. */
const Markdown = memo(function Markdown({ source, docPath, className }: { source: string; docPath: string; className?: string }) {
  const components: Components = {
    a({ href, children }) {
      const r = resolveLink(docPath, href)
      if (r.type === 'internal') return <Link href={r.to}>{children}</Link>
      if (r.type === 'external')
        return (
          <a href={r.href} target="_blank" rel="noreferrer noopener">
            {children}
            <ExternalLinkIcon className="ml-0.5 inline size-3 align-baseline opacity-60" />
          </a>
        )
      if (r.type === 'anchor') return <a href={r.href}>{children}</a>
      return <span className="underline decoration-dotted">{children}</span>
    },
    img({ src, alt }) {
      return <img src={resolveImage(docPath, typeof src === 'string' ? src : undefined)} alt={alt ?? ''} loading="lazy" />
    },
    table({ children }) {
      return (
        <div className="table-wrap">
          <table>{children}</table>
        </div>
      )
    },
  }
  return (
    <div className={cn('md', className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} skipHtml>
        {source}
      </ReactMarkdown>
    </div>
  )
})

export default Markdown
