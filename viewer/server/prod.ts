import fs from 'node:fs'
import path from 'node:path'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { createApp } from './app.ts'

const here = import.meta.dirname
process.env.DESIGN_ROOT ??= path.resolve(here, '..', '..')
const dist = path.resolve(here, '..', 'dist')
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('No build found. Run `npm run build` first.')
  process.exit(1)
}

const app = new Hono()
app.route('/', createApp())
app.use('/*', serveStatic({ root: path.relative(process.cwd(), dist) }))
app.get('*', (c) => c.html(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')))

const port = Number(process.env.PORT ?? 4173)
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`Design viewer → http://127.0.0.1:${info.port}  (root: ${process.env.DESIGN_ROOT})`)
})
