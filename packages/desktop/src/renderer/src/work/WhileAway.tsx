import { useEffect, useState, type ReactNode } from 'react'
import type { Api } from '@app/shared'
import { client } from '../lib/client.ts'
import { seenAll, useGone } from '../lib/gone.ts'
import { attempt, go, openSession, useApp } from '../lib/store.ts'
import { IconButton } from '../ui/Icons.tsx'
import './day.css'

/** So many lines stand on the start page. The rest is a click away. */
const MOST = 4
/** On the start page after a longer time away: what the assistants did, or `otherwise`. What found nothing stays quiet. */
export function WhileAway({ otherwise }: { otherwise: ReactNode }): ReactNode {
  const since = useGone((s) => s.since), changed = useApp((s) => s.schedules), [did, setDid] = useState<Api['schedules.did']['out'] | null>(null)
  useEffect(() => {
    if (!since) return
    let on = true
    client.ask('schedules.did', { since }).then((d) => { if (on) setDid(d) }, () => {})
    return () => { on = false }
  }, [since, changed])
  if (!since || !did?.did.length) return otherwise
  const today = new Date().toDateString()
  return (
    <section className="while-away" aria-label="While you were away">
      <header><h2>While you were away</h2><button type="button" className="link" onClick={() => go('schedules')}>{did.did.length > MOST ? `All ${did.did.length}` : 'Your bots'}</button><IconButton icon="close" look="small" tip="I have seen it" tipAt="above" onClick={seenAll} /></header>
      {did.did.slice(0, MOST).map((r) => (
        <button key={`${r.id} ${r.at}`} type="button" className="day-row" onClick={() => (r.sessionId ? void attempt(() => openSession(r.sessionId!)) : go('schedules', r.id))}>
          <time>{new Date(r.at).toDateString() === today ? new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date(r.at).toLocaleDateString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</time>
          <span><b>{r.title}</b><small className={r.state === 'done' ? '' : 'needs'}>{r.said ?? (r.state === 'needs-you' ? 'Waits for your answer' : r.state === 'done' ? 'Done' : 'Did not work out')}</small></span>
        </button>
      ))}
    </section>
  )
}
