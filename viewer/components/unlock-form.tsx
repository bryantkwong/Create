'use client'

import { useRef, useState } from 'react'
import { LayersIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function UnlockForm() {
  const [state, setState] = useState<'idle' | 'checking' | 'wrong' | 'offline'>('idle')
  const input = useRef<HTMLInputElement>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState('checking')
    try {
      const r = await fetch('/api/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.current!.value }),
      })
      if (r.ok) {
        if (location.pathname === '/unlock') location.replace('/')
        else location.reload() // same address, so a link to one project opens it
        return
      }
      setState('wrong')
      input.current!.select()
    } catch {
      setState('offline')
    }
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-xs flex-col gap-4 rounded-xl border bg-card p-6">
      <div className="flex items-center gap-3">
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <LayersIcon className="size-4" />
        </span>
        <h1 className="font-semibold tracking-tight">Design Viewer</h1>
      </div>
      <label htmlFor="password" className="text-sm text-muted-foreground">
        Type the password that came with the link.
      </label>
      <div className="flex gap-2">
        <Input
          ref={input}
          id="password"
          name="password"
          type="password"
          inputMode="numeric"
          autoComplete="current-password"
          autoFocus
          required
          className="h-9"
          aria-describedby="unlock-status"
          aria-invalid={state === 'wrong'}
          onChange={() => state === 'wrong' && setState('idle')}
        />
        <Button type="submit" className="h-9 px-4" disabled={state === 'checking'}>
          Open
        </Button>
      </div>
      <p id="unlock-status" role="status" className="text-sm text-destructive empty:hidden">
        {state === 'wrong' && "That's not the password. Try again."}
        {state === 'offline' && "Couldn't connect. Check your internet and try again."}
      </p>
    </form>
  )
}
