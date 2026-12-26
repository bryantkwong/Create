import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Design Viewer',
  robots: { index: false, follow: false },
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    // The viewer sets the dark class itself.
    <html lang="en" suppressHydrationWarning>
      <body>
        <div id="root">{children}</div>
      </body>
    </html>
  )
}
