import { useEffect, useState, type ReactNode } from 'react'
import type { MoreWords } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'
import './waiting-words.css'

/** What waits for the AI in this chat. */
export function useMore(sessionId: string | null | undefined): MoreWords[] {
  const [got, setGot] = useState<{ id: string; words: MoreWords[] } | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!sessionId || !connected || !window.bridge.side) return
    let on = true
    client.ask('more.get', { sessionId }).then((words) => { if (on) setGot({ id: sessionId, words }) }, () => {})
    const off = client.on('more', (p) => { if (p.sessionId === sessionId) setGot({ id: sessionId, words: p.words }) })
    return () => { on = false; off() }
  }, [sessionId, connected])
  return got && got.id === sessionId ? got.words : []
}
/** For the message field while the AI works. Says whether it was taken, so the field is emptied only then. */
export async function sayMore(sessionId: string, text: string): Promise<boolean> { return !!await attempt(() => client.ask('more.add', { sessionId, text })) }

/** Above the message field: what was written meanwhile and has not arrived yet. `onBack` gets the words for the field. Nothing when nothing waits. */
export function MoreWaiting({ sessionId, onBack }: { sessionId: string; onBack: (text: string) => void }): ReactNode {
  const words = useMore(sessionId), held = words.some((w) => w.held)
  if (!words.length) return null
  return (
    <div className="waiting-words" role="status">
      <div className="why">{held ? 'Not sent yet, because the answer ended early' : 'The AI reads this with its next step'}{held && <button type="button" className="link" onClick={() => void attempt(() => client.ask('more.send', { sessionId }))}>Send now</button>}</div>
      {words.map((w) => <div key={w.id}><span>{w.text}</span><button type="button" className="link" onClick={() => void attempt(async () => onBack((await client.ask('more.take', { sessionId, id: w.id })).text))}>Change</button></div>)}
    </div>
  )
}
