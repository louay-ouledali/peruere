import { useEffect, useState, type ReactNode } from 'react'
import type { Both, BothSide } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import { Ring } from '../ui/Ring.tsx'
import './both.css'

/** The question this chat has asked two models, as long as no answer was taken. Only at the computer. */
export function useBoth(sessionId: string | null | undefined): Both | null {
  const [got, setGot] = useState<{ id: string; is: Both | null } | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!sessionId || !connected || !window.bridge.side) return
    let on = true
    client.ask('both.get', { sessionId }).then((is) => { if (on) setGot({ id: sessionId, is }) }, () => {})
    const off = client.on('both', (p) => { if (p.sessionId === sessionId) setGot({ id: sessionId, is: p.both }) })
    return () => { on = false; off() }
  }, [sessionId, connected])
  return got && got.id === sessionId ? got.is : null
}
/** Before it is asked: the question and the two models. `text` is what stands in the message field. */
export function BothStart({ sessionId, text, onDone, onClose }: { sessionId: string; text: string; onDone: () => void; onClose: () => void }): ReactNode {
  const own = useApp((s) => s.sessions.find((x) => x.id === sessionId)?.modelId ?? ''), [offer, setOffer] = useState<{ problem: string } | { models: { modelId: string; name: string; away?: true }[] } | null>(null), [words, setWords] = useState(text), [two, setTwo] = useState<[string, string] | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; client.ask('both.offer', { sessionId }).then((o) => { if (on) setOffer(o) }, () => { if (on) setOffer({ problem: 'The app can’t look for models now.' }) }); return () => { on = false } }, [sessionId])
  if (!offer) return null
  if ('problem' in offer) return <p className="soft">{offer.problem}</p>
  const { models } = offer, first = models.find((m) => m.modelId === own) ?? models[0]!, now = two ?? [first.modelId, models.find((m) => m !== first)!.modelId], away = models.filter((m) => m.away && now.includes(m.modelId))
  const start = (): void => { setBusy(true); void attempt(async () => { await client.ask('both.ask', { sessionId, text: words.trim(), models: [now[0]!, now[1]!] }); onDone() }).finally(() => setBusy(false)) }
  // The same model twice would be no choice, so the other one steps aside.
  const choose = (i: 0 | 1, id: string): void => { const other = now[i ? 0 : 1]!, free = other === id ? now[i]! : other; setTwo(i ? [free, id] : [id, free]) }
  const choice = (i: 0 | 1): ReactNode => <label><span>{i ? 'Second' : 'First'}</span><select className="field" value={now[i]} onChange={(e) => choose(i, e.target.value)}>{models.map((m) => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}</select></label>
  return (
    <form className="both-start" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }} onSubmit={(e) => { e.preventDefault(); if (words.trim() && !busy) start() }}>
      <textarea className="field" autoFocus aria-label="Your question" rows={3} value={words} maxLength={100_000} onChange={(e) => setWords(e.target.value)} />
      <div className="both-two">{choice(0)}{choice(1)}</div>
      <p>Both see this chat and answer without tools. Only the answer you take stays.{away.length ? ` ${away.map((m) => m.name).join(' and ')} ${away.length === 1 ? 'runs' : 'run'} on another computer, so the chat goes there.` : ''}</p>
      <div><Button type="submit" look="main" small disabled={busy || !words.trim()}>Ask both</Button></div>
    </form>
  )
}
const STATE: Record<BothSide['state'], string> = { waiting: 'Comes after the first one', working: '', done: '', failed: 'It did not work', stopped: 'It was stopped' }
/** Both answers side by side. The names come with a click, so that they don't decide. Nothing when this chat has none. */
export function BothView({ sessionId }: { sessionId: string }): ReactNode {
  const b = useBoth(sessionId), [names, setNames] = useState(false), [busy, setBusy] = useState(false)
  useEffect(() => setNames(false), [sessionId, b?.text])
  if (!b) return null
  const act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }, runs = b.sides.some((s) => s.state === 'working' || s.state === 'waiting')
  return (
    <section className="both" aria-label="Both answer">
      <p className="both-asked">{b.text}</p>
      <div className="both-two">{b.sides.map((s, i) => (
        <article key={i} aria-busy={s.state === 'working'}>
          <h4>{names ? s.name : i ? 'Second answer' : 'First answer'}{s.state === 'working' && <Ring size={13} />}</h4>
          {STATE[s.state] && <p>{STATE[s.state]}{s.why ? `. ${s.why}` : '.'}</p>}
          {s.text && <Markdown text={s.text} grows={s.state === 'working'} />}
          {s.text && s.state !== 'working' && <Button small disabled={busy} onClick={() => act(() => client.ask('both.take', { sessionId, side: i as 0 | 1 }))}>Take this one</Button>}
        </article>
      ))}</div>
      <div className="both-foot"><Button small look="quiet" onClick={() => setNames(!names)}>{names ? 'Hide the names' : 'Show who wrote them'}</Button>{runs ? <Button small disabled={busy} onClick={() => act(() => client.ask('both.stop', { sessionId }))}>Stop both</Button> : <Button small look="quiet" disabled={busy} onClick={() => act(() => client.ask('both.drop', { sessionId }))}>Take neither</Button>}</div>
    </section>
  )
}
