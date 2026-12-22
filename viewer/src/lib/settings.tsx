import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type ViewMode = 'grid' | 'list'
export type Theme = 'light' | 'dark'

interface Settings {
  showHidden: boolean
  setShowHidden: (v: boolean) => void
  view: ViewMode
  setView: (v: ViewMode) => void
  theme: Theme
  setTheme: (v: Theme) => void
}

const Ctx = createContext<Settings | null>(null)

function usePersisted<T>(key: string, initial: T) {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw == null ? initial : (JSON.parse(raw) as T)
    } catch {
      return initial
    }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(v)), [key, v])
  return [v, setV] as const
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const prefersDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
  const [showHidden, setShowHidden] = usePersisted('dv.showHidden', false)
  const [view, setView] = usePersisted<ViewMode>('dv.view', 'grid')
  const [theme, setTheme] = usePersisted<Theme>('dv.theme', prefersDark ? 'dark' : 'light')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])
  return (
    <Ctx.Provider value={{ showHidden, setShowHidden, view, setView, theme, setTheme }}>{children}</Ctx.Provider>
  )
}

export function useSettings() {
  const v = useContext(Ctx)
  if (!v) throw new Error('SettingsProvider missing')
  return v
}
