import { useState, type ReactNode } from 'react'
import { hitsOf, type Hit, type Message } from '@app/shared'
import { client } from '../lib/client.ts'
import { day } from '../lib/memory.ts'
import { showNote } from '../lib/notes.ts'
import { hasSide } from '../lib/side.ts'
import { attempt, go, useApp, ways } from '../lib/store.ts'

export const KIND: Record<Hit['kind'], string> = { chat: 'Chat', note: 'Note', file: 'File', memory: 'Remembered', followed: 'A bot follows it', service: 'Service' }
/** Where something of one's own stands. */
export async function openHit(x: Hit): Promise<void> {
  if (x.go.to === 'chat' && x.go.id) await ways.open(x.go.id)
  else if (x.go.to === 'note' && x.go.id && hasSide()) showNote(x.go.id)
  else if (x.go.to === 'followed') { const bot = x.botId ?? (await client.ask('follow.list', {})).find((y) => y.id === x.go.id)?.botId; go('bots', bot ? `${bot}/f/${x.go.id}` : null) }
  else if (x.go.to === 'page' && x.go.id) window.open(x.go.id, '_blank')
  else go('memory')
}
/** The phone shows chats only. */
const opens = (x: Hit): boolean => !!ways.door || x.go.to === 'chat'

/** A number in the text that means something of one's own. */
export function CiteOwn({ n }: { n: number }): ReactNode {
  const h = useApp((s) => { for (const m of s.open ? s.messages[s.open] ?? [] : []) for (const t of m.steps ?? []) for (const c of t.calls) for (const x of c.hits ?? []) if (x.n === n) return x; return undefined })
  // Not every place opens on a phone. Its number is the same small mark as the others, only nothing to press.
  return h && opens(h) ? <button type="button" className="cite" title={`${h.title}\n${KIND[h.kind]}`} aria-label={`${KIND[h.kind]} ${n}, ${h.title}`} onClick={() => void attempt(() => openHit(h))}>{n}</button> : h ? <span className="cite" title={`${h.title}\n${KIND[h.kind]}`} aria-label={`${KIND[h.kind]} ${n}, ${h.title}`}>{n}</span> : <>{` [${n}]`}</>
}
const FIRST = 4
const NONE: Message[] = []
/** Under an answer: what of one's own it names, each opens its place. */
export function Finds({ sessionId, m }: { sessionId: string; m: Message }): ReactNode {
  const before = useApp((s) => s.messages[sessionId] ?? NONE), [all, setAll] = useState(false), hits = m.role === 'assistant' && m.state !== 'streaming' ? hitsOf(m, before.slice(0, Math.max(0, before.findIndex((x) => x.id === m.id)))) : []
  if (!hits.length) return null
  return (
    <>
      <div className="sources" aria-label="From your own things">{(all ? hits : hits.slice(0, FIRST)).map((h) => {
        const inside = <><i>{h.n}</i><span><b>{h.title}</b><span>{KIND[h.kind]}{h.at ? `, ${day(h.at).replace(/^(Today|Yesterday)/, (x) => x.toLowerCase())}` : ''}</span></span></>
        return opens(h) ? <button key={h.n} type="button" className="source" title={h.piece} onClick={() => void attempt(() => openHit(h))}>{inside}</button> : <div key={h.n} className="source">{inside}</div>
      })}</div>
      {hits.length > FIRST && !all && <button type="button" className="link web-more" onClick={() => setAll(true)}>All {hits.length} places</button>}
    </>
  )
}
