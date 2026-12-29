import { useEffect, useRef, useState } from 'react'
import { CheckIcon, RotateCcwIcon, Trash2Icon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api, post, putApi, useApi } from '@/lib/api'
import type { Note } from '../../../server/types'
import { cn } from '@/lib/utils'
import type { Spot, Stage } from './stage'

/** Keeps an element on a spot of the model while the view moves. */
function OnSpot({ stage, spot, className, children }: { stage: Stage; spot: Spot; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const place = () => {
      const el = ref.current
      if (!el) return
      const at = stage.project(spot)
      el.style.visibility = at ? 'visible' : 'hidden'
      if (!at) return
      el.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`
      el.style.opacity = at.facing ? '1' : '0.35'
    }
    place()
    return stage.onDraw(place)
  }, [stage, spot])
  return (
    <div ref={ref} className={cn('pointer-events-none absolute top-0 left-0', className)}>
      {children}
    </div>
  )
}

export function Dots({ stage, spots }: { stage: Stage; spots: Spot[] }) {
  return spots.map((s, i) => (
    <OnSpot key={i} stage={stage} spot={s}>
      <span className="block size-2.5 rounded-full border-2 border-white bg-blue-600 shadow" />
    </OnSpot>
  ))
}

/**
 * Notes for Claude Code, pinned on the model. Kept in scratch/viewer/ and read with tools/viewer_notes.py.
 * `adding`: the next click on the model starts a new one.
 */
export function Notes({ stage, file, adding, onPlaced }: { stage: Stage; file: string; adding: boolean; onPlaced: () => void }) {
  const url = api.notes(file)
  const { data, error: failed } = useApi<Note[]>(url)
  const [draft, setDraft] = useState<Spot | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const notes = (data ?? []).filter((n) => n.file === file)
  const note = notes.find((n) => n.id === open)

  useEffect(() => {
    if (!adding) return
    return stage.onClick((x, y) => {
      const spot = stage.pick(x, y)
      if (!spot) return
      setDraft(spot)
      setOpen(null)
      setText('')
      setError(null)
    })
  }, [adding, stage])

  const send = (path: string, body: object) => {
    setBusy(true)
    setError(null)
    post<Note[]>(path, { path: file, ...body })
      .then(
        (list) => {
          putApi(url, list)
          setDraft(null)
          setOpen(null)
          onPlaced()
        },
        (e: Error) => setError(e.message),
      )
      .finally(() => setBusy(false))
  }
  const close = () => {
    setDraft(null)
    setOpen(null)
  }
  const save = () => (draft ? send('/drafts/notes', { ...draft, units: stage.units, text, picture: stage.picture(draft) }) : note && send('/drafts/notes/change', { id: note.id, text }))

  return (
    <>
      {notes.map((n, i) => (
        <OnSpot key={n.id} stage={stage} spot={n} className={cn(n.id === open && 'z-10')}>
          <button
            type="button"
            title={n.text}
            aria-label={`Note ${i + 1}: ${n.text}`}
            onClick={() => (setDraft(null), setOpen(n.id), setText(n.text), setError(null))}
            className={cn(
              'pointer-events-auto flex size-6 items-center justify-center rounded-full border-2 border-white text-xs font-semibold text-white shadow-md',
              n.status === 'done' ? 'bg-emerald-600' : 'bg-red-600',
              n.id === open && 'ring-2 ring-foreground',
            )}
          >
            {n.status === 'done' ? <CheckIcon className="size-3.5" /> : i + 1}
          </button>
        </OnSpot>
      ))}
      {draft && (
        <OnSpot stage={stage} spot={draft}>
          <span className="block size-4 rounded-full border-2 border-white bg-red-600 shadow-md" />
        </OnSpot>
      )}
      {(draft || note) && (
        <div className="absolute bottom-3 left-3 z-20 flex w-80 max-w-[calc(100%-1.5rem)] flex-col gap-2 rounded-lg border bg-background/95 p-3 shadow-lg backdrop-blur">
          <div className="flex items-center gap-2 text-sm font-medium">
            {draft ? 'New note for Claude Code' : `Note ${notes.indexOf(note!) + 1}${note!.status === 'done' ? ' · done' : ''}`}
            {(draft ?? note)!.part && <span className="truncate text-xs font-normal text-muted-foreground">on {(draft ?? note)!.part}</span>}
            <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label="Close note" onClick={close}>
              <XIcon />
            </Button>
          </div>
          <Textarea
            autoFocus
            value={text}
            maxLength={4000}
            placeholder="What should change here?"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation() // keep the preview open
                close()
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && !busy) save()
            }}
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex items-center gap-1.5">
            <Button size="sm" disabled={busy || !text.trim() || text === note?.text} onClick={save}>
              Save
            </Button>
            {note && (
              <>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => send('/drafts/notes/change', { id: note.id, status: note.status === 'done' ? 'open' : 'done' })}>
                  {note.status === 'done' ? <RotateCcwIcon /> : <CheckIcon />} {note.status === 'done' ? 'Reopen' : 'Mark done'}
                </Button>
                <Button size="icon-sm" variant="ghost" className="ml-auto" disabled={busy} aria-label="Delete note" title="Delete note" onClick={() => send('/drafts/notes/change', { id: note.id, remove: true })}>
                  <Trash2Icon />
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      {adding && !draft && !note && <Hint>Click the spot you want changed.</Hint>}
      {failed && <Hint>Notes could not be read: {failed.message}</Hint>}
    </>
  )
}

export function Hint({ children }: { children: React.ReactNode }) {
  return <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-xs whitespace-nowrap text-white">{children}</div>
}
