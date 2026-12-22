import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { classify, mimeOf } from './classify.ts'

function nodeToWeb(s: fs.ReadStream): ReadableStream {
  return Readable.toWeb(s) as unknown as ReadableStream
}

/**
 * Stream a file with single-range support, ETag and safe headers.
 * Raw files are served under a sandbox CSP so an SVG/HTML in a project can
 * never run script in the app's origin.
 */
export function serveRaw(abs: string, req: Request, download = false): Response {
  const st = fs.statSync(abs)
  const name = path.basename(abs)
  const kind = classify(name)
  const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`
  const headers = new Headers({
    'Content-Type': mimeOf(name, kind),
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Last-Modified': st.mtime.toUTCString(),
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'",
  })
  const disp = download ? 'attachment' : 'inline'
  headers.set('Content-Disposition', `${disp}; filename*=UTF-8''${encodeURIComponent(name)}`)

  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers })

  const range = req.headers.get('range')
  if (range && st.size > 0) {
    const m = range.match(/^bytes=(\d*)-(\d*)$/)
    if (!m || (m[1] === '' && m[2] === '')) {
      headers.set('Content-Range', `bytes */${st.size}`)
      return new Response(null, { status: 416, headers })
    }
    let start: number
    let end: number
    if (m[1] === '') {
      start = Math.max(0, st.size - Number(m[2]))
      end = st.size - 1
    } else {
      start = Number(m[1])
      end = m[2] === '' ? st.size - 1 : Math.min(Number(m[2]), st.size - 1)
    }
    if (start > end || start >= st.size) {
      headers.set('Content-Range', `bytes */${st.size}`)
      return new Response(null, { status: 416, headers })
    }
    headers.set('Content-Range', `bytes ${start}-${end}/${st.size}`)
    headers.set('Content-Length', String(end - start + 1))
    if (req.method === 'HEAD') return new Response(null, { status: 206, headers })
    return new Response(nodeToWeb(fs.createReadStream(abs, { start, end })), { status: 206, headers })
  }
  headers.set('Content-Length', String(st.size))
  if (req.method === 'HEAD') return new Response(null, { status: 200, headers })
  return new Response(nodeToWeb(fs.createReadStream(abs)), { status: 200, headers })
}
