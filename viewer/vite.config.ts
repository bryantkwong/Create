import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'

process.env.DESIGN_ROOT ??= path.resolve(import.meta.dirname, '..')

/** Mounts the read-only Hono API at /api on the Vite dev server (one port). */
function apiPlugin(): Plugin {
  return {
    name: 'design-viewer-api',
    async configureServer(server) {
      const { getRequestListener } = await import('@hono/node-server')
      const { createApp } = await import('./server/app.ts')
      const listener = getRequestListener(createApp().fetch)
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/api/')) listener(req, res)
        else next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), apiPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: { host: '127.0.0.1', port: 5173, strictPort: false },
  preview: { host: '127.0.0.1' },
  build: { chunkSizeWarningLimit: 800 },
})
