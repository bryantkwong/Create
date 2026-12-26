'use client'

import dynamic from 'next/dynamic'

/** The app itself is in src/. It reads browser settings at start, so it never renders on the server. */
const App = dynamic(() => import('@/App'), { ssr: false })

export function Viewer() {
  return <App />
}
