import { execFile } from 'node:child_process'
import { Hono } from 'hono'
import { inspectFile } from './inspect.ts'
import { designRoot, HttpError, safeResolve } from './paths.ts'
import { serveRaw } from './raw.ts'
import { getIndex, getProject, getProjects, getRevision, statEntry } from './scan.ts'
import { getThumb } from './thumbs.ts'

export function createApp() {
  const root = designRoot()
  const app = new Hono().basePath('/api')

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.message }, err.status as 400)
    console.error('[viewer]', err)
    return c.json({ error: 'Internal error' }, 500)
  })

  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
  })

  app.get('/health', (c) => c.json({ ok: true, root }))

  app.get('/projects', (c) => c.json(getProjects(root)))
  app.get('/projects/:product/:project', (c) => c.json(getProject(c.req.param('product'), c.req.param('project'), root)))
  app.get('/projects/:product/:project/revisions/:rev', (c) =>
    c.json(getRevision(c.req.param('product'), c.req.param('project'), c.req.param('rev'), root)),
  )
  app.get('/index', (c) => c.json(getIndex(root)))

  app.get('/file/meta', (c) => {
    const rel = c.req.query('path')!
    return c.json(statEntry(safeResolve(rel, root), rel))
  })

  app.on(['GET', 'HEAD'], '/file/raw', (c) => {
    const abs = safeResolve(c.req.query('path'), root)
    return serveRaw(abs, c.req.raw, c.req.query('download') === '1')
  })

  app.get('/file/thumb', async (c) => {
    const abs = safeResolve(c.req.query('path'), root)
    const png = await getThumb(abs, c.req.query('entry'))
    if (!png) return c.json({ error: 'No preview' }, 404)
    return new Response(new Uint8Array(png), {
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' },
    })
  })

  app.get('/file/inspect', async (c) => {
    const abs = safeResolve(c.req.query('path'), root)
    return c.json(await inspectFile(abs))
  })

  // The only non-GET route. Runs macOS `open` without a shell, for a path
  // that already passed safeResolve. Same-origin requests only.
  app.post('/os/open', async (c) => {
    const origin = c.req.header('origin')
    const host = c.req.header('host')
    if (!origin || !host || new URL(origin).host !== host) throw new HttpError(403, 'Cross-origin request refused')
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) throw new HttpError(403, 'Local host only')
    if (process.platform !== 'darwin') throw new HttpError(501, 'Only supported on macOS')
    const body = (await c.req.json().catch(() => ({}))) as { path?: string; reveal?: boolean }
    const abs = safeResolve(body.path, root)
    const args = body.reveal ? ['-R', abs] : [abs]
    await new Promise<void>((resolve, reject) =>
      execFile('/usr/bin/open', args, { timeout: 10_000 }, (err) => (err ? reject(new HttpError(500, 'open failed')) : resolve())),
    )
    return c.json({ ok: true })
  })

  return app
}
