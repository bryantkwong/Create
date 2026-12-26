import path from 'node:path'
import type { NextConfig } from 'next'

// Vercel always gets the public site, so the full workspace can never be deployed by accident.
const isPublic = Boolean(process.env.VERCEL || process.env.SHOWCASE)
process.env.DESIGN_ROOT ??= path.resolve(import.meta.dirname, '..')

const config: NextConfig = {
  env: { NEXT_PUBLIC_SHOWCASE: isPublic ? '1' : '' },
  // A local preview of the public site keeps its build apart from the everyday one.
  distDir: isPublic && !process.env.VERCEL ? '.next-public' : '.next',
  poweredByHeader: false,
  devIndicators: false,
  compress: false, // local files are large and already on this computer; Vercel compresses by itself
  turbopack: { root: import.meta.dirname },
  serverExternalPackages: ['yauzl', 'pngjs'],
  async headers() {
    if (!isPublic) return []
    return [
      { source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }, { key: 'Referrer-Policy', value: 'no-referrer' }] },
      // Files keep their names when a scene is exported again, so check back after an hour.
      { source: '/files/(.*)', headers: [{ key: 'Cache-Control', value: 'private, max-age=3600' }] },
    ]
  },
}

export default config
