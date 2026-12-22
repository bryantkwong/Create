import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
export type * from '../../server/types'

/** Tiny fetch cache: stale-while-revalidate, refresh on focus or on demand. */

type Entry = { data?: unknown; error?: Error; promise?: Promise<void>; at: number }
const store = new Map<string, Entry>()
const listeners = new Set<() => void>()
let version = 0

function emit() {
  version++
  listeners.forEach((l) => l())
}

async function load(url: string): Promise<void> {
  const prev = store.get(url)
  if (prev?.promise) return prev.promise
  const promise = fetch(url)
    .then(async (r) => {
      if (!r.ok) {
        const msg = await r.json().then((j) => j.error).catch(() => r.statusText)
        throw new Error(`${r.status} ${msg}`)
      }
      return r.json()
    })
    .then(
      (data) => {
        store.set(url, { data, at: Date.now() })
      },
      (error: Error) => {
        store.set(url, { data: prev?.data, error, at: Date.now() })
      },
    )
    .finally(emit)
  store.set(url, { ...(prev ?? { at: 0 }), promise })
  return promise
}

/** Re-fetch everything currently cached (header refresh button, window focus). */
export function refreshAll() {
  for (const url of store.keys()) {
    const e = store.get(url)!
    store.set(url, { ...e, promise: undefined })
    void load(url)
  }
}

if (typeof window !== 'undefined') {
  let last = 0
  window.addEventListener('focus', () => {
    if (Date.now() - last < 3000) return
    last = Date.now()
    refreshAll()
  })
}

export function useApi<T>(url: string | null): { data: T | undefined; error: Error | undefined; loading: boolean; reload: () => void } {
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => version,
  )
  useEffect(() => {
    if (url && !store.get(url)?.data && !store.get(url)?.promise) void load(url)
  }, [url])
  const reload = useCallback(() => {
    if (!url) return
    const e = store.get(url)
    if (e) store.set(url, { ...e, promise: undefined })
    void load(url)
  }, [url])
  const e = url ? store.get(url) : undefined
  return { data: e?.data as T | undefined, error: e?.error, loading: !!url && !e?.data && !e?.error, reload }
}

/** One-shot fetch (no cache) for text/arraybuffer content. */
export function useText(url: string | null, maxBytes = 2 * 1024 * 1024) {
  const [state, setState] = useState<{ text?: string; error?: string; truncated?: boolean }>({})
  useEffect(() => {
    if (!url) return
    let alive = true
    setState({})
    fetch(url, { headers: { Range: `bytes=0-${maxBytes - 1}` } })
      .then(async (r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`)
        const total = Number(r.headers.get('content-range')?.split('/')[1] ?? r.headers.get('content-length') ?? 0)
        const text = await r.text()
        if (alive) setState({ text, truncated: total > maxBytes })
      })
      .catch((e: Error) => alive && setState({ error: e.message }))
    return () => {
      alive = false
    }
  }, [url, maxBytes])
  return state
}

export const api = {
  projects: () => '/api/projects',
  project: (product: string, project: string) => `/api/projects/${enc(product)}/${enc(project)}`,
  revision: (product: string, project: string, rev: string) =>
    `/api/projects/${enc(product)}/${enc(project)}/revisions/${enc(rev)}`,
  index: () => '/api/index',
  meta: (path: string) => `/api/file/meta?path=${enc(path)}`,
  inspect: (path: string) => `/api/file/inspect?path=${enc(path)}`,
  raw: (path: string, download = false) => `/api/file/raw?path=${enc(path)}${download ? '&download=1' : ''}`,
  thumb: (path: string, entry?: string) => `/api/file/thumb?path=${enc(path)}${entry ? `&entry=${enc(entry)}` : ''}`,
  health: () => '/api/health',
}

function enc(s: string) {
  return encodeURIComponent(s)
}

export async function osOpen(path: string, reveal: boolean) {
  const r = await fetch('/api/os/open', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, reveal }),
  })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? r.statusText)
}
