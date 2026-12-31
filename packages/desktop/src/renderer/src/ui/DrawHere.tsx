import type { ReactNode } from 'react'
import { upload } from '../lib/files.ts'
import { keepDrawing, useThings } from '../lib/shelf.ts'
import { closePaper, openSide, useSide } from '../lib/side.ts'
import { attempt, beginSession, notify, useApp } from '../lib/store.ts'
import { Sketch } from './Sketch.tsx'

/** A sheet to draw on. What is kept stands beside the chat as a picture, and can be gone on with. */
export function DrawHere(): ReactNode {
  const chat = useApp((s) => s.open), id = useSide((s) => s.sheet), t = useThings(chat).find((x) => x.id === id), start = t?.is.kind === 'drawing' ? t.is.strokes : undefined
  const keep = (png: Blob, strokes: string): void => void attempt(async () => {
    const { open, sessions, start: begun } = useApp.getState()
    if (sessions.find((s) => s.id === open)?.unkept ?? (begun.unkept && begun.kind === 'chat')) return notify('A chat that isn’t kept takes no drawings.')
    const to = open ?? (await beginSession())?.id
    if (!to) return
    keepDrawing(to, id, await upload(to, new File([png], 'Drawing.png', { type: 'image/png' }), () => {}, new AbortController().signal), strokes)
    closePaper(); openSide(null)
  })
  return <div className="draw-here"><Sketch key={`${chat} ${id}`} {...(start ? { start } : {})} onSave={keep} onClose={closePaper} /></div>
}
